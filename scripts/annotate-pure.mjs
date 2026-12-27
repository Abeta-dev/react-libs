import { readFileSync, writeFileSync } from "node:fs";
import ts from "typescript";

/**
 * Tree-shaking post-processor for the bundled ESM root barrel.
 *
 * esbuild emits top-level component definitions such as
 *
 *   var Button = React.forwardRef(...);
 *   Button.displayName = "Button";
 *
 * Bundlers must assume that an unannotated call or a property assignment has
 * side effects, so every component in the barrel survived tree-shaking and
 * `import { Button } from "@abeta.dev/ui"` pulled in the whole library.
 *
 * This pass rewrites only the module's top-level statements:
 *   1. Known-pure factory calls (`forwardRef`, `createContext`, `memo`, `cva`, …)
 *      get a `/* @__PURE__ *\/` annotation.
 *   2. `X.displayName = <string literal | import.member>` is folded into X's
 *      declaration as `Object.assign(<init>, { displayName })`, so the name is
 *      kept whenever X is used and dropped together with X when it is not.
 *
 * Line structure is preserved (removed statements are blanked in place), so the
 * existing source map stays line-accurate.
 */

const PURE_CALLEES = new Set([
  "forwardRef",
  "createContext",
  "memo",
  "lazy",
  "cva",
  "getSharedContext",
]);

function calleeName(expr) {
  if (ts.isPropertyAccessExpression(expr)) return expr.name.text;
  if (ts.isIdentifier(expr)) return expr.text.replace(/\d+$/, "");
  return null;
}

function hasPureAnnotation(src, from, to) {
  return /[#@]__PURE__/.test(src.slice(from, to));
}

function isSafeDisplayNameValue(node, importBindings) {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return true;
  if (ts.isPropertyAccessExpression(node)) {
    let root = node;
    while (ts.isPropertyAccessExpression(root)) root = root.expression;
    return ts.isIdentifier(root) && importBindings.has(root.text);
  }
  return false;
}

function collectTopLevelBindings(sf) {
  const importBindings = new Set();
  /** @type {Map<string, { st: ts.VariableStatement, init: ts.Expression }>} */
  const initialisers = new Map();

  for (const st of sf.statements) {
    if (ts.isImportDeclaration(st) && st.importClause) {
      const clause = st.importClause;
      if (clause.name) importBindings.add(clause.name.text);
      const nb = clause.namedBindings;
      if (nb && ts.isNamespaceImport(nb)) importBindings.add(nb.name.text);
      if (nb && ts.isNamedImports(nb)) for (const el of nb.elements) importBindings.add(el.name.text);
    } else if (ts.isVariableStatement(st) && st.declarationList.declarations.length === 1) {
      const decl = st.declarationList.declarations[0];
      if (ts.isIdentifier(decl.name) && decl.initializer) {
        initialisers.set(decl.name.text, { st, init: decl.initializer });
      }
    }
  }
  return { importBindings, initialisers };
}

/**
 * Returns the annotated source and a summary of what was changed.
 * @param {string} src
 */
export function annotatePure(src) {
  const sf = ts.createSourceFile("index.js", src, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const { importBindings, initialisers } = collectTopLevelBindings(sf);

  /** @type {{ pos: number, text: string, order: number }[]} */
  const inserts = [];
  /** @type {{ start: number, end: number }[]} */
  const blanks = [];
  const pureMarked = new Set();
  const alreadyPure = new Set();
  const foldedNames = new Set();
  let annotated = 0;
  let folded = 0;

  const markPure = (init) => {
    if (pureMarked.has(init)) return;
    pureMarked.add(init);
    inserts.push({ pos: init.getStart(sf), text: "/* @__PURE__ */ ", order: 0 });
  };

  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const decl of st.declarationList.declarations) {
      const init = decl.initializer;
      if (!init || (!ts.isCallExpression(init) && !ts.isNewExpression(init))) continue;
      if (hasPureAnnotation(src, st.getFullStart(), init.getStart(sf))) {
        alreadyPure.add(init);
        continue;
      }
      if (!ts.isCallExpression(init)) continue;
      const name = calleeName(init.expression);
      if (name && PURE_CALLEES.has(name)) {
        markPure(init);
        annotated++;
      }
    }
  }

  for (const st of sf.statements) {
    if (!ts.isExpressionStatement(st)) continue;
    const expr = st.expression;
    if (!ts.isBinaryExpression(expr) || expr.operatorToken.kind !== ts.SyntaxKind.EqualsToken) continue;
    const left = expr.left;
    if (!ts.isPropertyAccessExpression(left) || left.name.text !== "displayName") continue;
    if (!ts.isIdentifier(left.expression)) continue;
    const targetName = left.expression.text;
    if (foldedNames.has(targetName)) continue;
    const entry = initialisers.get(targetName);
    if (!entry) continue;
    const { init } = entry;
    if (init.getStart(sf) > st.getStart(sf)) continue;
    if (ts.isBinaryExpression(init) && init.operatorToken.kind === ts.SyntaxKind.CommaToken) continue;
    if (!isSafeDisplayNameValue(expr.right, importBindings)) continue;

    // If the initializer already had a leading /* @__PURE__ */ comment in trivia,
    // keep that comment on the outer Object.assign(...) and re-attach /* @__PURE__ */
    // onto the inner call so bundlers can still drop it when unused.
    if (alreadyPure.has(init)) {
      markPure(init);
      inserts.push({ pos: init.getStart(sf), text: "Object.assign(", order: -1 });
    } else {
      inserts.push({ pos: init.getStart(sf), text: "/* @__PURE__ */ Object.assign(", order: -1 });
    }
    inserts.push({
      pos: init.getEnd(),
      text: `, { displayName: ${expr.right.getText(sf)} })`,
      order: 1,
    });
    blanks.push({ start: st.getStart(sf), end: st.getEnd() });
    foldedNames.add(targetName);
    folded++;
  }

  // Apply edits from the end so earlier offsets stay valid.
  const edits = [
    ...inserts.map((i) => ({ pos: i.pos, end: i.pos, text: i.text, order: i.order })),
    ...blanks.map((b) => ({ pos: b.start, end: b.end, text: null, order: 0 })),
  ].sort((a, b) => b.pos - a.pos || b.order - a.order);

  let out = src;
  for (const e of edits) {
    if (e.text === null) {
      out = out.slice(0, e.pos) + out.slice(e.pos, e.end).replace(/[^\n]/g, "") + out.slice(e.end);
    } else {
      out = out.slice(0, e.pos) + e.text + out.slice(e.end);
    }
  }
  return { code: out, annotated, folded };
}

/** Rewrites the given files in place. */
export function annotatePureInFiles(files) {
  for (const file of files) {
    const { code, annotated, folded } = annotatePure(readFileSync(file, "utf8"));
    writeFileSync(file, code);
    console.log(`🌳 ${file}: ${annotated} pure factory calls annotated, ${folded} displayName assignments folded`);
  }
}
