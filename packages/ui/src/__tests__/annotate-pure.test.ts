import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
// @ts-expect-error -- plain ESM build helper without type declarations
import { annotatePure } from "../../../../scripts/annotate-pure.mjs";

type AnnotateResult = { code: string; annotated: number; folded: number };
const run = (src: string) => annotatePure(src) as AnnotateResult;

describe("annotatePure (root barrel tree-shaking pass)", () => {
  it("marks top-level React factory calls as pure and folds displayName into the declaration", () => {
    const src = [
      'import * as React from "react";',
      'import { cva } from "class-variance-authority";',
      "var buttonVariants = cva(\"base\");",
      "var Button = React.forwardRef(",
      "  (props, ref) => null",
      ");",
      'Button.displayName = "Button";',
      "var Ctx = React.createContext(null);",
      "export { Button, Ctx, buttonVariants };",
      "",
    ].join("\n");

    const { code, annotated, folded } = run(src);

    expect(annotated).toBe(3);
    expect(folded).toBe(1);
    expect(code).toContain('var buttonVariants = /* @__PURE__ */ cva("base");');
    expect(code).toContain(
      "var Button = /* @__PURE__ */ Object.assign(/* @__PURE__ */ React.forwardRef("
    );
    expect(code).toContain(', { displayName: "Button" });');
    expect(code).toContain("var Ctx = /* @__PURE__ */ React.createContext(null);");
    expect(code).not.toMatch(/^Button\.displayName/m);
    // Line count is preserved so the existing source map stays line-accurate.
    expect(code.split("\n")).toHaveLength(src.split("\n").length);
  });

  it("keeps the displayName at runtime", () => {
    const src = [
      "var forwardRef = (fn) => ({ render: fn });",
      "var Box = forwardRef(() => null);",
      'Box.displayName = "Box";',
      "result = Box;",
    ].join("\n");
    const { code } = run(src);
    const sandbox: { result?: { displayName?: string } } = {};
    // eslint-disable-next-line sonarjs/code-eval -- runs the pass's own output for a fixed test snippet
    runInNewContext(code, sandbox);
    expect(sandbox.result?.displayName).toBe("Box");
  });

  it("folds displayName copied from an imported primitive", () => {
    const src = [
      'import { Command as CommandPrimitive } from "cmdk";',
      'import * as React from "react";',
      "var Command = React.forwardRef(() => null);",
      "Command.displayName = CommandPrimitive.displayName;",
    ].join("\n");
    const { code, folded } = run(src);
    expect(folded).toBe(1);
    expect(code).toContain(", { displayName: CommandPrimitive.displayName })");
  });

  it("leaves unknown calls, function declarations and non-literal names alone", () => {
    const src = [
      'import * as React from "react";',
      "var registry = registerGlobally();",
      "function Widget() { return null; }",
      'Widget.displayName = "Widget";',
      "var Other = React.forwardRef(() => null);",
      "Other.displayName = computeName();",
    ].join("\n");
    const { code, annotated, folded } = run(src);
    expect(annotated).toBe(1);
    expect(folded).toBe(0);
    expect(code).toContain("var registry = registerGlobally();");
    expect(code).toContain('Widget.displayName = "Widget";');
    expect(code).toContain("Other.displayName = computeName();");
  });

  it("does not double-annotate calls that are already pure", () => {
    const src = 'import * as React from "react";\nvar Ctx = /* @__PURE__ */ React.createContext(null);\n';
    const { code, annotated } = run(src);
    expect(annotated).toBe(0);
    expect(code.match(/__PURE__/g)).toHaveLength(1);
  });

  it("preserves inner /* @__PURE__ */ on already-pure factories when folding displayName", () => {
    const src = [
      'import * as React from "react";',
      "var PrePure = /* @__PURE__ */ React.forwardRef(() => null);",
      'PrePure.displayName = "PrePure";',
      "",
    ].join("\n");
    const { code, annotated, folded } = run(src);
    expect(annotated).toBe(0);
    expect(folded).toBe(1);
    expect(code).toContain(
      'var PrePure = /* @__PURE__ */ Object.assign(/* @__PURE__ */ React.forwardRef(() => null), { displayName: "PrePure" });'
    );
    expect(code).not.toContain("/* @__PURE__ */ /* @__PURE__ */");
    expect(code.split("\n")).toHaveLength(src.split("\n").length);
  });

  it("only folds the first displayName assignment and does not blindly mark arbitrary .split() calls pure", () => {
    const src = [
      "var parts = customObj.split(',');",
      "var Box = (() => ({}))();",
      'Box.displayName = "First";',
      'Box.displayName = "Second";',
      "",
    ].join("\n");
    const { code, annotated, folded } = run(src);
    expect(annotated).toBe(0);
    expect(folded).toBe(1);
    expect(code).toContain("var parts = customObj.split(',');");
    expect(code).toContain('{ displayName: "First" })');
    expect(code).toContain('Box.displayName = "Second";');
  });
});
