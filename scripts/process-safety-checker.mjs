/**
 * scripts/process-safety-checker.mjs
 *
 * TypeScript AST-based browser-runtime safety analyzer for compiled JS/CJS bundles.
 *
 * Detects ANY unguarded browser-unsafe `process` access:
 *   1. Bare `process` identifiers (excluding property names, declarations/parameters/imports,
 *      type-only positions, locally shadowed `process` bindings, and direct operands of `typeof process`):
 *      catches `process.env`, `process?.env`, `process?.['env']`, `process[\`env\`]`,
 *      `const { env } = process`, `const p = process`, `typeof process.env`, etc.
 *   2. Non-optional `globalThis.process.<prop>` / `window.process.<prop>` / `self.process.<prop>`
 *      member chains (including element access like `globalThis.process['env']`) where the
 *      dereference on `.process` is NOT optional-chained (`?.`).
 *
 * An occurrence is considered guarded iff:
 *   1. Enclosed in the RHS of `&&` where the LHS guarantees existence (or RHS of `||` where
 *      the LHS guarantees existence when falsy), handling parenthesized, negated (`!`), and
 *      chained boolean expressions cleanly; OR
 *   2. Enclosed in `whenTrue` of `cond ? whenTrue : whenFalse` where `cond` guarantees existence
 *      when truthy, OR `whenFalse` where `cond` guarantees existence when falsy; OR
 *   3. Enclosed in `thenStatement` of `if (cond)` where `cond` guarantees existence when truthy,
 *      OR `elseStatement` where `cond` guarantees existence when falsy; OR
 *   4. Preceded in the same `Block` / `SourceFile` / `CaseClause` / `DefaultClause` by an
 *      UNCONDITIONAL early-exit `if (cond) { return/throw/continue/break; }` whose fallthrough
 *      guarantees existence (rejecting compound conditional exits such as
 *      `if (typeof process === "undefined" && flag) return;`).
 */

import ts from 'typescript';

const GLOBAL_OBJECT_NAMES = new Set(['globalThis', 'window', 'self']);

function unwrapParens(node) {
  let cur = node;
  while (cur && ts.isParenthesizedExpression(cur)) {
    cur = cur.expression;
  }
  return cur;
}

function getStringLiteralValue(node) {
  const n = unwrapParens(node);
  if (!n) return null;
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
    return n.text;
  }
  return null;
}

function isBareProcessIdentifier(node) {
  const n = unwrapParens(node);
  return Boolean(n && ts.isIdentifier(n) && n.text === 'process');
}

function getGlobalProcessRoot(node) {
  const n = unwrapParens(node);
  if (!n) return null;
  if (ts.isPropertyAccessExpression(n)) {
    const obj = unwrapParens(n.expression);
    if (obj && ts.isIdentifier(obj) && GLOBAL_OBJECT_NAMES.has(obj.text) && n.name.text === 'process') {
      return obj.text;
    }
    return null;
  }
  if (ts.isElementAccessExpression(n)) {
    const obj = unwrapParens(n.expression);
    if (
      obj &&
      ts.isIdentifier(obj) &&
      GLOBAL_OBJECT_NAMES.has(obj.text) &&
      getStringLiteralValue(n.argumentExpression) === 'process'
    ) {
      return obj.text;
    }
    return null;
  }
  return null;
}

function isTypeofTarget(node, targetRoot) {
  const n = unwrapParens(node);
  if (!n || !ts.isTypeOfExpression(n)) return false;
  if (targetRoot === null) {
    return isBareProcessIdentifier(n.expression);
  }
  return getGlobalProcessRoot(n.expression) === targetRoot;
}

function isUndefinedLikeLiteral(node) {
  const n = unwrapParens(node);
  if (!n) return false;
  if (ts.isIdentifier(n) && n.text === 'undefined') return true;
  if (ts.isVoidExpression(n)) return true;
  return false;
}

function isNullLiteral(node) {
  const n = unwrapParens(node);
  return Boolean(n && n.kind === ts.SyntaxKind.NullKeyword);
}

/**
 * Evaluates a `typeof <target> <op> <string>` comparison (supporting both standard and Yoda forms).
 * Returns `{ whenTruthy: boolean, whenFalsy: boolean }` indicating whether the target is guaranteed
 * defined when the comparison evaluates to truthy vs falsy.
 */
function evalTypeofComparison(left, op, right, targetRoot) {
  let str = null;
  let effectiveOp = op;

  if (isTypeofTarget(left, targetRoot)) {
    str = getStringLiteralValue(right);
  } else if (isTypeofTarget(right, targetRoot)) {
    str = getStringLiteralValue(left);
    // Flip relational operators for Yoda comparisons (e.g. `"u" > typeof process` -> `typeof process < "u"`)
    if (op === ts.SyntaxKind.LessThanToken) effectiveOp = ts.SyntaxKind.GreaterThanToken;
    else if (op === ts.SyntaxKind.LessThanEqualsToken) effectiveOp = ts.SyntaxKind.GreaterThanEqualsToken;
    else if (op === ts.SyntaxKind.GreaterThanToken) effectiveOp = ts.SyntaxKind.LessThanToken;
    else if (op === ts.SyntaxKind.GreaterThanEqualsToken) effectiveOp = ts.SyntaxKind.LessThanEqualsToken;
  }

  if (str === null) {
    return { whenTruthy: false, whenFalsy: false };
  }

  switch (effectiveOp) {
    case ts.SyntaxKind.ExclamationEqualsEqualsToken:
    case ts.SyntaxKind.ExclamationEqualsToken:
      if (str === 'undefined') return { whenTruthy: true, whenFalsy: false };
      if (str === 'object') return { whenTruthy: false, whenFalsy: true };
      return { whenTruthy: false, whenFalsy: false };

    case ts.SyntaxKind.EqualsEqualsEqualsToken:
    case ts.SyntaxKind.EqualsEqualsToken:
      if (str === 'undefined') return { whenTruthy: false, whenFalsy: true };
      if (str === 'object') return { whenTruthy: true, whenFalsy: false };
      return { whenTruthy: false, whenFalsy: false };

    case ts.SyntaxKind.LessThanToken:
      // All JS `typeof` results other than "undefined" sort strictly before "u" and "undefined".
      if (str === 'u' || str === 'undefined') {
        return { whenTruthy: true, whenFalsy: false };
      }
      return { whenTruthy: false, whenFalsy: false };

    case ts.SyntaxKind.LessThanEqualsToken:
      // `"undefined" <= "undefined"` is true, so only `<= "u"` proves definedness.
      if (str === 'u') {
        return { whenTruthy: true, whenFalsy: false };
      }
      return { whenTruthy: false, whenFalsy: false };

    case ts.SyntaxKind.GreaterThanToken:
      // `"undefined" > "u"` is true; every other typeof result is `< "u"`.
      if (str === 'u') {
        return { whenTruthy: false, whenFalsy: true };
      }
      return { whenTruthy: false, whenFalsy: false };

    case ts.SyntaxKind.GreaterThanEqualsToken:
      if (str === 'u' || str === 'undefined') {
        return { whenTruthy: false, whenFalsy: true };
      }
      return { whenTruthy: false, whenFalsy: false };

    default:
      return { whenTruthy: false, whenFalsy: false };
  }
}

/**
 * Evaluates a nullish comparison on `<root>.process` (e.g. `globalThis.process != null`,
 * `globalThis.process !== undefined`, `globalThis.process === undefined`).
 */
function evalGlobalProcessNullishComparison(left, op, right, targetRoot) {
  let other = null;
  if (getGlobalProcessRoot(left) === targetRoot) {
    other = right;
  } else if (getGlobalProcessRoot(right) === targetRoot) {
    other = left;
  } else {
    return { whenTruthy: false, whenFalsy: false };
  }

  const isNull = isNullLiteral(other);
  const isUndef = isUndefinedLikeLiteral(other);
  if (!isNull && !isUndef) {
    return { whenTruthy: false, whenFalsy: false };
  }

  // `x != null` / `x != undefined` rejects both null and undefined.
  if (op === ts.SyntaxKind.ExclamationEqualsToken) {
    return { whenTruthy: true, whenFalsy: false };
  }
  if (op === ts.SyntaxKind.EqualsEqualsToken) {
    return { whenTruthy: false, whenFalsy: true };
  }
  // Strict comparison against undefined (`!== undefined` / `=== undefined`) matches `typeof !== "undefined"`.
  if (isUndef && op === ts.SyntaxKind.ExclamationEqualsEqualsToken) {
    return { whenTruthy: true, whenFalsy: false };
  }
  if (isUndef && op === ts.SyntaxKind.EqualsEqualsEqualsToken) {
    return { whenTruthy: false, whenFalsy: true };
  }

  return { whenTruthy: false, whenFalsy: false };
}

/**
 * Computes `{ whenTruthy, whenFalsy }` for whether `expr` guarantees `targetRoot`
 * (`null` for bare `process`, or `'globalThis' | 'window' | 'self'` for `<root>.process`)
 * is safe to access when `expr` evaluates to truthy vs falsy.
 */
function evalConditionForTarget(expr, targetRoot) {
  const n = unwrapParens(expr);
  if (!n) return { whenTruthy: false, whenFalsy: false };

  // Logical NOT: `!E` swaps truthy/falsy guarantees
  if (ts.isPrefixUnaryExpression(n) && n.operator === ts.SyntaxKind.ExclamationToken) {
    const inner = evalConditionForTarget(n.operand, targetRoot);
    return { whenTruthy: inner.whenFalsy, whenFalsy: inner.whenTruthy };
  }

  // Truthiness check on `<root>.process` (e.g. `globalThis.process && globalThis.process.env`)
  if (targetRoot !== null) {
    if (getGlobalProcessRoot(n) === targetRoot) {
      return { whenTruthy: true, whenFalsy: false };
    }
    if (
      ts.isCallExpression(n) &&
      ts.isIdentifier(n.expression) &&
      n.expression.text === 'Boolean' &&
      n.arguments.length === 1 &&
      getGlobalProcessRoot(n.arguments[0]) === targetRoot
    ) {
      return { whenTruthy: true, whenFalsy: false };
    }
  }

  if (ts.isBinaryExpression(n)) {
    const op = n.operatorToken.kind;

    // Sequence/comma expression `(a = 1, typeof process < "u")`: truthiness equals rightmost operand
    if (op === ts.SyntaxKind.CommaToken) {
      return evalConditionForTarget(n.right, targetRoot);
    }

    // Logical AND: truthy requires BOTH; falsy requires EITHER
    if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
      const l = evalConditionForTarget(n.left, targetRoot);
      const r = evalConditionForTarget(n.right, targetRoot);
      return {
        whenTruthy: l.whenTruthy || r.whenTruthy,
        whenFalsy: l.whenFalsy && r.whenFalsy,
      };
    }

    // Logical OR: truthy requires EITHER; falsy requires BOTH
    if (op === ts.SyntaxKind.BarBarToken) {
      const l = evalConditionForTarget(n.left, targetRoot);
      const r = evalConditionForTarget(n.right, targetRoot);
      return {
        whenTruthy: l.whenTruthy && r.whenTruthy,
        whenFalsy: l.whenFalsy || r.whenFalsy,
      };
    }

    const typeofResult = evalTypeofComparison(n.left, op, n.right, targetRoot);
    if (typeofResult.whenTruthy || typeofResult.whenFalsy) {
      return typeofResult;
    }

    if (targetRoot !== null) {
      return evalGlobalProcessNullishComparison(n.left, op, n.right, targetRoot);
    }
  }

  return { whenTruthy: false, whenFalsy: false };
}

function createEmptyGuardState() {
  return {
    bare: false,
    globalThis: false,
    window: false,
    self: false,
  };
}

function applyConditionToGuardState(state, condExpr, branch, shadowed) {
  const check = (targetRoot) => {
    const res = evalConditionForTarget(condExpr, targetRoot);
    return branch === 'truthy' ? res.whenTruthy : res.whenFalsy;
  };

  const nextBare = shadowed ? state.bare : state.bare || check(null);
  const nextGlobalThis = state.globalThis || (!shadowed && nextBare) || check('globalThis');
  const nextWindow = state.window || check('window');
  const nextSelf = state.self || check('self');

  if (
    nextBare === state.bare &&
    nextGlobalThis === state.globalThis &&
    nextWindow === state.window &&
    nextSelf === state.self
  ) {
    return state;
  }

  return {
    bare: nextBare,
    globalThis: nextGlobalThis,
    window: nextWindow,
    self: nextSelf,
  };
}

/**
 * Returns `true` iff executing `stmt` is guaranteed to exit the enclosing control-flow path
 * via `return`, `throw`, `break`, or `continue` unconditionally.
 */
function statementAlwaysExits(stmt) {
  if (!stmt) return false;
  if (
    ts.isReturnStatement(stmt) ||
    ts.isThrowStatement(stmt) ||
    ts.isContinueStatement(stmt) ||
    (ts.isBreakStatement(stmt) && !stmt.label)
  ) {
    return true;
  }
  if (ts.isBlock(stmt)) {
    return stmt.statements.some((inner) => statementAlwaysExits(inner));
  }
  if (ts.isIfStatement(stmt)) {
    return Boolean(
      stmt.elseStatement &&
        statementAlwaysExits(stmt.thenStatement) &&
        statementAlwaysExits(stmt.elseStatement)
    );
  }
  return false;
}

function bindingPatternBindsName(pattern, name) {
  if (!pattern) return false;
  if (ts.isIdentifier(pattern)) {
    return pattern.text === name;
  }
  if (ts.isObjectBindingPattern(pattern) || ts.isArrayBindingPattern(pattern)) {
    for (const el of pattern.elements) {
      if (ts.isBindingElement(el) && bindingPatternBindsName(el.name, name)) {
        return true;
      }
    }
  }
  return false;
}

function statementsBindProcess(statements, includeHoistedVars) {
  for (const stmt of statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name?.text === 'process') return true;
    if (ts.isClassDeclaration(stmt) && stmt.name?.text === 'process') return true;
    if (ts.isVariableStatement(stmt)) {
      const isVar = (stmt.declarationList.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) === 0;
      if (!isVar || includeHoistedVars) {
        for (const decl of stmt.declarationList.declarations) {
          if (bindingPatternBindsName(decl.name, 'process')) return true;
        }
      }
    }
    if (ts.isImportDeclaration(stmt) && stmt.importClause) {
      if (stmt.importClause.name?.text === 'process') return true;
      const nb = stmt.importClause.namedBindings;
      if (nb && ts.isNamespaceImport(nb) && nb.name.text === 'process') return true;
      if (nb && ts.isNamedImports(nb)) {
        for (const spec of nb.elements) {
          if (spec.name.text === 'process') return true;
        }
      }
    }
  }
  return false;
}

function subtreeDeclaresHoistedVarProcess(node) {
  let found = false;
  function scan(cur) {
    if (found || !cur) return;
    if (
      ts.isFunctionDeclaration(cur) ||
      ts.isFunctionExpression(cur) ||
      ts.isArrowFunction(cur) ||
      ts.isMethodDeclaration(cur) ||
      ts.isGetAccessorDeclaration(cur) ||
      ts.isSetAccessorDeclaration(cur) ||
      ts.isConstructorDeclaration(cur)
    ) {
      return;
    }
    if (ts.isVariableDeclarationList(cur)) {
      const isVar = (cur.flags & (ts.NodeFlags.Let | ts.NodeFlags.Const)) === 0;
      if (isVar) {
        for (const decl of cur.declarations) {
          if (bindingPatternBindsName(decl.name, 'process')) {
            found = true;
            return;
          }
        }
      }
    }
    ts.forEachChild(cur, scan);
  }
  ts.forEachChild(node, scan);
  return found;
}

function isDirectTypeofOperand(ident) {
  let cur = ident;
  let parent = cur.parent;
  while (parent && ts.isParenthesizedExpression(parent)) {
    cur = parent;
    parent = parent.parent;
  }
  return Boolean(parent && ts.isTypeOfExpression(parent) && parent.expression === cur);
}

function isInTypePosition(node) {
  let cur = node.parent;
  while (cur) {
    if (ts.isTypeNode(cur) || ts.isTypeParameterDeclaration(cur) || ts.isInterfaceDeclaration(cur) || ts.isTypeAliasDeclaration(cur)) {
      return true;
    }
    cur = cur.parent;
  }
  return false;
}

function isNonReferenceIdentifierPosition(node) {
  const parent = node.parent;
  if (!parent) return false;

  if (isInTypePosition(node)) return true;
  if (isDirectTypeofOperand(node)) return true;

  // Property names (`obj.process`, `{ process: 1 }`, class members, enum members)
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return true;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return true;
  if (
    (ts.isMethodDeclaration(parent) ||
      ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent) ||
      ts.isPropertyDeclaration(parent) ||
      ts.isPropertySignature(parent) ||
      ts.isMethodSignature(parent) ||
      ts.isEnumMember(parent)) &&
    parent.name === node
  ) {
    return true;
  }

  // Declarations & bindings
  if (ts.isVariableDeclaration(parent) && parent.name === node) return true;
  if (ts.isParameter(parent) && parent.name === node) return true;
  if (ts.isBindingElement(parent) && (parent.name === node || parent.propertyName === node)) return true;
  if (
    (ts.isFunctionDeclaration(parent) ||
      ts.isFunctionExpression(parent) ||
      ts.isClassDeclaration(parent) ||
      ts.isClassExpression(parent) ||
      ts.isEnumDeclaration(parent) ||
      ts.isModuleDeclaration(parent)) &&
    parent.name === node
  ) {
    return true;
  }

  // Imports & exports
  if (ts.isImportClause(parent) && parent.name === node) return true;
  if (ts.isNamespaceImport(parent) && parent.name === node) return true;
  if (ts.isImportSpecifier(parent)) return true;
  if (ts.isExportSpecifier(parent)) {
    const exportDecl = parent.parent?.parent;
    if (exportDecl && ts.isExportDeclaration(exportDecl) && exportDecl.moduleSpecifier) {
      return true;
    }
    if (parent.propertyName && parent.name === node) {
      return true;
    }
  }
  if (ts.isImportAttribute && ts.isImportAttribute(parent) && parent.name === node) return true;

  // Labels
  if (
    (ts.isLabeledStatement(parent) ||
      ts.isBreakStatement(parent) ||
      ts.isContinueStatement(parent)) &&
    parent.label === node
  ) {
    return true;
  }

  return false;
}

function getOuterMemberSnippet(node, sourceFile) {
  let cur = node;
  while (
    cur.parent &&
    ((ts.isPropertyAccessExpression(cur.parent) && cur.parent.expression === cur) ||
      (ts.isElementAccessExpression(cur.parent) && cur.parent.expression === cur))
  ) {
    cur = cur.parent;
  }
  return cur.getText(sourceFile);
}

function getScriptKindForFile(fileName) {
  if (fileName.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (fileName.endsWith('.ts') || fileName.endsWith('.mts') || fileName.endsWith('.cts')) {
    return ts.ScriptKind.TS;
  }
  if (fileName.endsWith('.jsx')) return ts.ScriptKind.JSX;
  return ts.ScriptKind.JS;
}

/**
 * Parses `sourceText` using the TypeScript compiler AST and returns all unguarded
 * browser-unsafe `process` accesses.
 *
 * @param {string} sourceText
 * @param {string} [fileName='bundle.js']
 * @returns {Array<{ line: number, column: number, text: string, kind: 'bare-process' | 'global-process-chain', lineText: string }>}
 */
export function findUnguardedProcessAccesses(sourceText, fileName = 'bundle.js') {
  const sourceFile = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    getScriptKindForFile(fileName)
  );
  const lines = sourceText.split(/\r?\n/);
  const violations = [];

  function reportViolation(node, kind) {
    const start = node.getStart(sourceFile);
    const { line, character } = sourceFile.getLineAndCharacterOfPosition(start);
    const lineText = (lines[line] ?? '').trim().slice(0, 140);
    violations.push({
      line: line + 1,
      column: character + 1,
      text: getOuterMemberSnippet(node, sourceFile),
      kind,
      lineText,
    });
  }

  function visitStatementList(statements, guardState, shadowed) {
    let activeGuards = guardState;
    for (const stmt of statements) {
      visit(stmt, activeGuards, shadowed);

      // Update active guards for subsequent statements when `stmt` is an unconditional early-exit `if`
      if (ts.isIfStatement(stmt)) {
        if (statementAlwaysExits(stmt.thenStatement)) {
          activeGuards = applyConditionToGuardState(activeGuards, stmt.expression, 'falsy', shadowed);
        } else if (stmt.elseStatement && statementAlwaysExits(stmt.elseStatement)) {
          activeGuards = applyConditionToGuardState(activeGuards, stmt.expression, 'truthy', shadowed);
        }
      }
    }
  }

  function visitFunctionLike(fnNode, guardState, shadowed) {
    let fnShadowed = shadowed;
    if (
      (ts.isFunctionDeclaration(fnNode) || ts.isFunctionExpression(fnNode)) &&
      fnNode.name?.text === 'process'
    ) {
      fnShadowed = true;
    }
    for (const param of fnNode.parameters) {
      if (bindingPatternBindsName(param.name, 'process')) {
        fnShadowed = true;
      }
    }
    if (!fnShadowed && fnNode.body && subtreeDeclaresHoistedVarProcess(fnNode.body)) {
      fnShadowed = true;
    }

    for (const param of fnNode.parameters) {
      if (param.initializer) {
        visit(param.initializer, guardState, fnShadowed);
      }
    }
    if (fnNode.body) {
      visit(fnNode.body, guardState, fnShadowed);
    }
  }

  function visit(node, guardState, shadowed) {
    if (!node) return;

    // 1. Function-like scopes (parameters + hoisted `var process`)
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isSetAccessorDeclaration(node) ||
      ts.isConstructorDeclaration(node)
    ) {
      visitFunctionLike(node, guardState, shadowed);
      return;
    }

    // 2. Catch clause binding (`catch (process) { ... }`)
    if (ts.isCatchClause(node)) {
      const catchShadowed =
        shadowed ||
        Boolean(node.variableDeclaration && bindingPatternBindsName(node.variableDeclaration.name, 'process'));
      visit(node.block, guardState, catchShadowed);
      return;
    }

    // 3. Statement containers (`SourceFile`, `Block`, `CaseClause`, `DefaultClause`)
    if (ts.isSourceFile(node)) {
      const fileShadowed =
        shadowed ||
        statementsBindProcess(node.statements, true) ||
        subtreeDeclaresHoistedVarProcess(node);
      visitStatementList(node.statements, guardState, fileShadowed);
      return;
    }
    if (ts.isBlock(node)) {
      const blockShadowed = shadowed || statementsBindProcess(node.statements, false);
      visitStatementList(node.statements, guardState, blockShadowed);
      return;
    }
    if (ts.isCaseClause(node)) {
      visit(node.expression, guardState, shadowed);
      const caseShadowed = shadowed || statementsBindProcess(node.statements, false);
      visitStatementList(node.statements, guardState, caseShadowed);
      return;
    }
    if (ts.isDefaultClause(node)) {
      const defaultShadowed = shadowed || statementsBindProcess(node.statements, false);
      visitStatementList(node.statements, guardState, defaultShadowed);
      return;
    }

    // 4. `for` loop lexical declarations (`for (const process of items)`)
    if (ts.isForStatement(node) || ts.isForInStatement(node) || ts.isForOfStatement(node)) {
      let loopShadowed = shadowed;
      if (node.initializer && ts.isVariableDeclarationList(node.initializer)) {
        for (const decl of node.initializer.declarations) {
          if (bindingPatternBindsName(decl.name, 'process')) {
            loopShadowed = true;
          }
        }
      }
      ts.forEachChild(node, (child) => visit(child, guardState, loopShadowed));
      return;
    }

    // 5. `if (cond) thenStmt else elseStmt`
    if (ts.isIfStatement(node)) {
      visit(node.expression, guardState, shadowed);
      const thenGuards = applyConditionToGuardState(guardState, node.expression, 'truthy', shadowed);
      visit(node.thenStatement, thenGuards, shadowed);
      if (node.elseStatement) {
        const elseGuards = applyConditionToGuardState(guardState, node.expression, 'falsy', shadowed);
        visit(node.elseStatement, elseGuards, shadowed);
      }
      return;
    }

    // 6. Ternary `cond ? whenTrue : whenFalse`
    if (ts.isConditionalExpression(node)) {
      visit(node.condition, guardState, shadowed);
      const trueGuards = applyConditionToGuardState(guardState, node.condition, 'truthy', shadowed);
      const falseGuards = applyConditionToGuardState(guardState, node.condition, 'falsy', shadowed);
      visit(node.whenTrue, trueGuards, shadowed);
      visit(node.whenFalse, falseGuards, shadowed);
      return;
    }

    // 7. Short-circuit logical binary expressions (`&&`, `||`) and destructuring of `<root>.process`
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind;
      if (op === ts.SyntaxKind.AmpersandAmpersandToken) {
        visit(node.left, guardState, shadowed);
        const rhsGuards = applyConditionToGuardState(guardState, node.left, 'truthy', shadowed);
        visit(node.right, rhsGuards, shadowed);
        return;
      }
      if (op === ts.SyntaxKind.BarBarToken) {
        visit(node.left, guardState, shadowed);
        const rhsGuards = applyConditionToGuardState(guardState, node.left, 'falsy', shadowed);
        visit(node.right, rhsGuards, shadowed);
        return;
      }
      if (op === ts.SyntaxKind.EqualsToken) {
        const lhs = unwrapParens(node.left);
        if (lhs && (ts.isObjectLiteralExpression(lhs) || ts.isArrayLiteralExpression(lhs))) {
          const globalRoot = getGlobalProcessRoot(node.right);
          if (globalRoot !== null && !guardState[globalRoot]) {
            reportViolation(node.right, 'global-process-chain');
          }
        }
      }
    }

    // 7b. Variable / binding destructuring of unguarded `<root>.process` (`const { env } = globalThis.process`)
    if (
      (ts.isVariableDeclaration(node) || ts.isBindingElement(node)) &&
      node.initializer &&
      (ts.isObjectBindingPattern(node.name) || ts.isArrayBindingPattern(node.name))
    ) {
      const globalRoot = getGlobalProcessRoot(node.initializer);
      if (globalRoot !== null && !guardState[globalRoot]) {
        reportViolation(node.initializer, 'global-process-chain');
      }
    }

    // 8. Non-optional `globalThis.process.<prop>` / `window.process.<prop>` / `self.process.<prop>`
    if (
      (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) &&
      !node.questionDotToken
    ) {
      const globalRoot = getGlobalProcessRoot(node.expression);
      if (globalRoot !== null) {
        const isGuarded = Boolean(guardState[globalRoot]);
        if (!isGuarded) {
          reportViolation(node, 'global-process-chain');
        }
        // Still visit element access argument expression (e.g. `globalThis.process[process.env.KEY]`)
        if (ts.isElementAccessExpression(node)) {
          visit(node.argumentExpression, guardState, shadowed);
        }
        return;
      }
    }

    // 9. Bare `process` identifier reference
    if (ts.isIdentifier(node) && node.text === 'process') {
      if (!shadowed && !isNonReferenceIdentifierPosition(node) && !guardState.bare) {
        reportViolation(node, 'bare-process');
      }
      return;
    }

    ts.forEachChild(node, (child) => visit(child, guardState, shadowed));
  }

  visit(sourceFile, createEmptyGuardState(), false);
  return violations;
}
