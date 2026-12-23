// @vitest-environment node
import { describe, it, expect } from "vitest";

interface ProcessSafetyViolation {
  line: number;
  column: number;
  text: string;
  kind: "bare-process" | "global-process-chain";
  lineText: string;
}

type FindUnguardedProcessAccesses = (
  sourceText: string,
  fileName?: string,
) => ProcessSafetyViolation[];

const checkerUrl = new URL("../../scripts/process-safety-checker.mjs", import.meta.url).href;
const { findUnguardedProcessAccesses } = (await import(
  /* @vite-ignore */ checkerUrl
)) as { findUnguardedProcessAccesses: FindUnguardedProcessAccesses };

describe("process-safety-checker (TypeScript AST browser-runtime safety gate)", () => {
  describe("safe / guarded patterns (0 violations)", () => {
    it("accepts standard typeof process !== 'undefined' short-circuit && chains", () => {
      const code = `
        const isDev =
          typeof process !== "undefined" &&
          process !== null &&
          typeof process.env === "object" &&
          process.env !== null &&
          process.env.NODE_ENV !== "production";
      `;
      expect(findUnguardedProcessAccesses(code)).toEqual([]);
    });

    it("accepts loose != 'undefined', === 'object', == 'object', and Yoda forms", () => {
      const code = `
        const a = typeof process != "undefined" && process.env?.NODE_ENV;
        const b = typeof process === "object" && process.env?.NODE_ENV;
        const c = typeof process == "object" && process.env?.NODE_ENV;
        const d = "undefined" !== typeof process && process.env?.NODE_ENV;
        const e = "object" === typeof process && process.env?.NODE_ENV;
      `;
      expect(findUnguardedProcessAccesses(code)).toEqual([]);
    });

    it("accepts esbuild minified typeof process < 'u' and Yoda 'u' > typeof process", () => {
      const code = `
        const a = typeof process < "u" && process.env?.NODE_ENV !== "production";
        const b = "u" > typeof process && process.env?.NODE_ENV !== "production";
        const c = (typeof process < "u") && process.env.NODE_ENV;
      `;
      expect(findUnguardedProcessAccesses(code)).toEqual([]);
    });

    it("accepts esbuild minified typeof process > 'u' early-exit and ternary false-branch guards", () => {
      const code = `
        function readEnv() {
          if (typeof process > "u") return undefined;
          return process.env?.NODE_ENV;
        }
        function readEnvYoda() {
          if ("u" < typeof process) throw new Error("missing");
          return process.env?.NODE_ENV;
        }
        const envTernary = typeof process > "u" ? "browser" : process.env?.NODE_ENV;
      `;
      expect(findUnguardedProcessAccesses(code)).toEqual([]);
    });

    it("accepts multiline early-exit if block with return / throw / break / continue", () => {
      const code = `
        function readNodeEnv() {
          if (typeof process === "undefined") {
            return;
          }
          return process.env.NODE_ENV;
        }
        function loopCheck(items) {
          for (const item of items) {
            if (typeof process === "undefined") {
              continue;
            }
            console.log(item, process.env.NODE_ENV);
          }
        }
        function switchCheck(mode) {
          switch (mode) {
            case "dev":
              if (typeof process === "undefined") {
                break;
              }
              return process.env.NODE_ENV;
            default:
              return null;
          }
        }
      `;
      expect(findUnguardedProcessAccesses(code)).toEqual([]);
    });

    it("accepts if (positiveGuard) then-branch, if (negativeGuard) else-branch, and ternary true/false branches", () => {
      const code = `
        if (typeof process !== "undefined") {
          console.log(process.env.NODE_ENV);
        }
        if (typeof process === "undefined") {
          console.log("browser");
        } else {
          console.log(process.env.NODE_ENV);
        }
        const a = typeof process !== "undefined" ? process.env.NODE_ENV : "browser";
        const b = typeof process === "undefined" ? "browser" : process.env.NODE_ENV;
      `;
      expect(findUnguardedProcessAccesses(code)).toEqual([]);
    });

    it("accepts parenthesized and chained && expressions including negated negative guards", () => {
      const code = `
        const a = (flag && (typeof process !== "undefined")) && process.env.NODE_ENV;
        const b = !(typeof process === "undefined") && process.env.NODE_ENV;
        const c = globalThis.process && globalThis.process.env;
        const d = window.process && window.process.env;
        const e = self.process && self.process.env;
      `;
      expect(findUnguardedProcessAccesses(code)).toEqual([]);
    });

    it("accepts optional-chained globalThis.process?.env, window.process?.env, and self.process?.env", () => {
      const code = `
        const a = globalThis.process?.env;
        const b = globalThis.process?.env?.NODE_ENV;
        const c = globalThis.process?.["env"];
        const d = window.process?.env?.NODE_ENV;
        const e = self.process?.env?.NODE_ENV;
        const f = globalThis?.process?.env;
        const g = globalThis.process;
      `;
      expect(findUnguardedProcessAccesses(code)).toEqual([]);
    });

    it("ignores non-global process occurrences (property names, declarations, parameters, strings, comments, typeof process)", () => {
      const code = `
        // process.env.NODE_ENV in comment
        /* process.env.NODE_ENV in block comment */
        const str = "process.env.NODE_ENV";
        const obj = { process: { env: {} } };
        const prop = obj.process.env;
        const check = typeof process;
        function run(process) {
          return process.env;
        }
        function runLocal() {
          const process = { env: { NODE_ENV: "test" } };
          return process.env.NODE_ENV;
        }
        const { process: renamed } = obj;
      `;
      expect(findUnguardedProcessAccesses(code)).toEqual([]);
    });
  });

  describe("unsafe / unguarded patterns (must report violations)", () => {
    it("rejects bare process.env and optional-chained bare process?.env", () => {
      const v1 = findUnguardedProcessAccesses("const x = process.env.NODE_ENV;");
      expect(v1).toHaveLength(1);
      expect(v1[0]?.kind).toBe("bare-process");

      const v2 = findUnguardedProcessAccesses("const x = process?.env?.NODE_ENV;");
      expect(v2).toHaveLength(1);
      expect(v2[0]?.kind).toBe("bare-process");
    });

    it("rejects bracket/template property accesses and destructuring/aliasing of bare process", () => {
      expect(findUnguardedProcessAccesses("const x = process?.['env'];")).toHaveLength(1);
      expect(findUnguardedProcessAccesses("const x = process[`env`];")).toHaveLength(1);
      expect(findUnguardedProcessAccesses("const { env } = process;")).toHaveLength(1);
      expect(findUnguardedProcessAccesses("const p = process;")).toHaveLength(1);
      expect(findUnguardedProcessAccesses("const t = typeof process.env;")).toHaveLength(1);
    });

    it("rejects inverted esbuild guard typeof process > 'u' && process.env", () => {
      const violations = findUnguardedProcessAccesses(
        'const x = typeof process > "u" && process.env.NODE_ENV;',
      );
      expect(violations).toHaveLength(1);
      expect(violations[0]?.kind).toBe("bare-process");
    });

    it("rejects negated positive guards with ! in && chains and if statements", () => {
      expect(
        findUnguardedProcessAccesses(
          'const x = !(typeof process !== "undefined") && process.env.NODE_ENV;',
        ),
      ).toHaveLength(1);
      expect(
        findUnguardedProcessAccesses(
          'if (!(typeof process !== "undefined")) { console.log(process.env.NODE_ENV); }',
        ),
      ).toHaveLength(1);
      expect(
        findUnguardedProcessAccesses(
          "const x = !globalThis.process && globalThis.process.env;",
        ),
      ).toHaveLength(1);
    });

    it("rejects logical OR || with positive guard on LHS", () => {
      expect(
        findUnguardedProcessAccesses(
          'const x = typeof process !== "undefined" || process.env.NODE_ENV;',
        ),
      ).toHaveLength(1);
      expect(
        findUnguardedProcessAccesses(
          'if (typeof process !== "undefined" || flag) { console.log(process.env.NODE_ENV); }',
        ),
      ).toHaveLength(1);
    });

    it("rejects ternary false branch when condition is a positive guard (and true branch when negative)", () => {
      expect(
        findUnguardedProcessAccesses(
          'const x = typeof process !== "undefined" ? "ok" : process.env.NODE_ENV;',
        ),
      ).toHaveLength(1);
      expect(
        findUnguardedProcessAccesses(
          'const x = typeof process < "u" ? "ok" : process.env.NODE_ENV;',
        ),
      ).toHaveLength(1);
      expect(
        findUnguardedProcessAccesses(
          'const x = typeof process === "undefined" ? process.env.NODE_ENV : "ok";',
        ),
      ).toHaveLength(1);
    });

    it("rejects ASI newline separation after a positive guard statement", () => {
      const code = `
        typeof process !== "undefined"
        process.env.NODE_ENV
      `;
      expect(findUnguardedProcessAccesses(code)).toHaveLength(1);
    });

    it("rejects process access after a closed positive guard block", () => {
      const code = `
        if (typeof process !== "undefined") {
          console.log(process.env.NODE_ENV);
        }
        const leaked = process.env.NODE_ENV;
      `;
      const violations = findUnguardedProcessAccesses(code);
      expect(violations).toHaveLength(1);
      expect(violations[0]?.line).toBe(5);
    });

    it("rejects compound conditional early-exit if (neg && flag) return", () => {
      const code = `
        function unsafeEarlyExit(flag) {
          if (typeof process === "undefined" && flag) return;
          return process.env.NODE_ENV;
        }
      `;
      expect(findUnguardedProcessAccesses(code)).toHaveLength(1);
    });

    it("rejects non-exiting if (negativeGuard) block before process access", () => {
      const code = `
        function nonExitingGuard(flag) {
          if (typeof process === "undefined") {
            if (flag) return;
          }
          return process.env.NODE_ENV;
        }
      `;
      expect(findUnguardedProcessAccesses(code)).toHaveLength(1);
    });

    it("rejects non-optional globalThis.process.env, window.process.env, self.process.env, and globalThis?.process.env", () => {
      const cases = [
        "const a = globalThis.process.env;",
        "const b = window.process.env;",
        "const c = self.process.env;",
        "const d = globalThis.process['env'];",
        "const e = globalThis?.process.env;",
      ];
      for (const snippet of cases) {
        const violations = findUnguardedProcessAccesses(snippet);
        expect(violations, snippet).toHaveLength(1);
        expect(violations[0]?.kind).toBe("global-process-chain");
      }
    });

    it("rejects bare process.env when only globalThis.process was checked (no typeof process guard)", () => {
      const violations = findUnguardedProcessAccesses("const x = window.process && process.env;");
      expect(violations).toHaveLength(1);
      expect(violations[0]?.kind).toBe("bare-process");
    });

    it("rejects typeof process <= 'undefined' and Yoda 'undefined' >= typeof process", () => {
      expect(
        findUnguardedProcessAccesses('const x = typeof process <= "undefined" && process.env.NODE_ENV;'),
      ).toHaveLength(1);
      expect(
        findUnguardedProcessAccesses('const x = "undefined" >= typeof process && process.env.NODE_ENV;'),
      ).toHaveLength(1);
      expect(
        findUnguardedProcessAccesses('const x = typeof globalThis.process <= "undefined" && globalThis.process.env;'),
      ).toHaveLength(1);
      // But <= "u" is still valid
      expect(
        findUnguardedProcessAccesses('const x = typeof process <= "u" && process.env.NODE_ENV;'),
      ).toEqual([]);
    });

    it("rejects unguarded destructuring of globalThis/window.process and unshadowed shorthand assignment", () => {
      expect(findUnguardedProcessAccesses("const { env } = globalThis.process;")).toHaveLength(1);
      expect(findUnguardedProcessAccesses("let env; ({ env } = window.process);")).toHaveLength(1);
      expect(findUnguardedProcessAccesses("const obj = { process: 1 }; ({ process } = obj);")).toHaveLength(1);
      // Guarded destructuring & shadowed shorthand assignment remain safe
      expect(
        findUnguardedProcessAccesses("if (globalThis.process) { const { env } = globalThis.process; void env; }"),
      ).toEqual([]);
      expect(
        findUnguardedProcessAccesses("function f() { let process; ({ process } = { process: 1 }); return process; }"),
      ).toEqual([]);
    });

    it("handles minified comma expressions in conditions without false positives or left-operand bypasses", () => {
      expect(
        findUnguardedProcessAccesses(
          'let a; if (a = 1, typeof process !== "undefined") { console.log(process.env.NODE_ENV); }',
        ),
      ).toEqual([]);
      expect(
        findUnguardedProcessAccesses('let a; const x = (a = 1, typeof process < "u") && process.env.NODE_ENV;'),
      ).toEqual([]);
      expect(
        findUnguardedProcessAccesses('if (typeof process !== "undefined", flag) { console.log(process.env.NODE_ENV); }'),
      ).toHaveLength(1);
    });

    it("rejects inner labeled break masquerading as an unconditional early exit", () => {
      const code = `
        function f() {
          if (typeof process === "undefined") {
            lbl: { break lbl; }
          }
          return process.env.NODE_ENV;
        }
      `;
      expect(findUnguardedProcessAccesses(code)).toHaveLength(1);
    });

    it("does not leak shadowed local process guard into globalThis.process", () => {
      const code = `
        function f(process) {
          if (typeof process !== "undefined") {
            return globalThis.process.env.NODE_ENV;
          }
        }
      `;
      const violations = findUnguardedProcessAccesses(code);
      expect(violations).toHaveLength(1);
      expect(violations[0]?.kind).toBe("global-process-chain");
    });
  });
});
