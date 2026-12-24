import { describe, it, expect } from "vitest";
import {
  DEFAULT_TEMPLATE_MAX_LENGTH,
  escapeTemplateMarkdownValue,
  extractTemplateVariables,
  findNextPillRange,
  findPreviousPillRange,
  findTriggerAtCaret,
  interpolateTemplate,
  resolvePillNavigationKey,
} from "../index";
import {
  extractTemplateVariables as extractFromUtils,
  interpolateTemplate as interpolateFromUtils,
} from "../utils";

describe("template-variables — variable engine, pill nav, and trigger scanners", () => {
  it("is exported consistently from root and ./utils", () => {
    expect(extractFromUtils).toBe(extractTemplateVariables);
    expect(interpolateFromUtils).toBe(interpolateTemplate);
    expect(DEFAULT_TEMPLATE_MAX_LENGTH).toBe(65_536);
  });

  describe("extractTemplateVariables", () => {
    it("extracts {{var}} and {{var | fallback}} tokens while ignoring inline and fenced code", () => {
      const template = [
        "Hi {{first_name | there}}, your code is `{{inline_code}}`, ``{{double `tick`}}``, and ```{{triple}}```.",
        "```ts",
        "const sample = '{{fenced_var | nope}}';",
        "```",
        "Amount: {{order.total | '$0'}} and empty fallback {{note | ''}}.",
      ].join("\n");

      const vars = extractTemplateVariables(template);
      expect(vars.map((v) => ({ key: v.key, fallback: v.fallback }))).toEqual([
        { key: "first_name", fallback: "there" },
        { key: "order.total", fallback: "$0" },
        { key: "note", fallback: undefined },
      ]);
      for (const tok of vars) {
        expect(template.slice(tok.start, tok.end)).toBe(tok.raw);
      }
    });

    it("ignores malformed placeholders and handles empty or capped input", () => {
      expect(extractTemplateVariables("")).toEqual([]);
      expect(extractTemplateVariables("{{123}} {{a\nb}} {{a{b}}} {{unclosed")).toEqual([]);
      expect(extractTemplateVariables("{{ok}}", { maxLength: 0 })).toEqual([]);
      expect(extractTemplateVariables("{{first}} {{second}}", { maxLength: 9 })).toHaveLength(1);
    });

    it("stays linear-time on adversarial unmatched backtick and brace runs", () => {
      const payload = "`".repeat(10_000) + " {{after}} " + "`a``b".repeat(2_000) + "{{".repeat(16_000);
      const started = performance.now();
      const vars = extractTemplateVariables(payload);
      expect(vars.map((v) => v.key)).toEqual(["after"]);
      expect(performance.now() - started).toBeLessThan(150);
    });
  });

  describe("interpolateTemplate", () => {
    it("resolves prose variables, applies fallbacks, and leaves code spans untouched", () => {
      const tpl =
        "Hello {{name | friend}}, count={{count}}, active={{active}}, example: `{{name}}`";
      const res = interpolateTemplate(tpl, { count: 0, active: false });

      expect(res.output).toBe("Hello friend, count=0, active=false, example: `{{name}}`");
      expect(res.missing).toEqual([]);
      expect(res.missingKeys).toEqual([]);
      expect(res.segments).toEqual([
        { type: "text", text: "Hello " },
        { type: "resolved", key: "name", value: "friend", usedFallback: true },
        { type: "text", text: ", count=" },
        { type: "resolved", key: "count", value: "0", usedFallback: false },
        { type: "text", text: ", active=" },
        { type: "resolved", key: "active", value: "false", usedFallback: false },
        { type: "text", text: ", example: `{{name}}`" },
      ]);
    });

    it("enforces protectedKeys so user fallbacks never overwrite missing protected values", () => {
      const tpl = "Pay {{amount | $100}} to {{recipient | partner}} before {{deadline | soon}}.";
      const res = interpolateTemplate(
        tpl,
        { recipient: "Ada_Lovelace" },
        {
          protectedKeys: new Set(["amount", "deadline"]),
          formatMissing: (key) => `[add ${key}]`,
          transformValue: (value) => escapeTemplateMarkdownValue(value),
        }
      );

      expect(res.output).toBe("Pay [add amount] to Ada\\_Lovelace before [add deadline].");
      expect(res.missingKeys).toEqual(["amount", "deadline"]);
      expect(res.missing).toEqual([
        {
          key: "amount",
          raw: "{{amount | $100}}",
          placeholder: "[add amount]",
          start: 4,
          end: 16,
          fallbackBlocked: true,
        },
        {
          key: "deadline",
          raw: "{{deadline | soon}}",
          placeholder: "[add deadline]",
          start: 41,
          end: 55,
          fallbackBlocked: true,
        },
      ]);
      for (const item of res.missing) {
        expect(res.output.slice(item.start, item.end)).toBe(item.placeholder);
      }
    });

    it("guards against prototype-chain lookups, own __proto__/constructor/prototype keys, expansion DoS, whitespace-only values, and NaN", () => {
      const tpl = "{{toString}} {{constructor}} {{blank | fb}} {{badNum}} {{dup}} {{dup}}";
      const res = interpolateTemplate(
        tpl,
        { blank: "   ", badNum: Number.NaN },
        { protectedKeys: ["blank"] }
      );
      expect(res.missingKeys).toEqual(["toString", "constructor", "blank", "badNum", "dup"]);
      expect(res.missing).toHaveLength(6);
      expect(res.output).toBe(tpl);

      // Own __proto__ / constructor / prototype properties from JSON.parse must never resolve or use fallbacks
      const hostileValues = JSON.parse(
        '{"__proto__":"pwned","constructor":"evil","prototype":"evil","user.__proto__":"bad"}'
      ) as Record<string, string>;
      const protoRes = interpolateTemplate(
        "{{__proto__ | safe}} {{constructor | safe}} {{prototype | safe}} {{user.__proto__ | safe}}",
        hostileValues
      );
      expect(protoRes.missingKeys).toEqual(["__proto__", "constructor", "prototype", "user.__proto__"]);
      expect(protoRes.missing.every((m) => m.fallbackBlocked)).toBe(true);

      // Nullish values at runtime must not throw
      expect(interpolateTemplate("Hi {{name | guest}}", null as unknown as Record<string, string>).output).toBe(
        "Hi guest"
      );

      // Billion-laughs output amplification is strictly bounded by maxOutputLength
      const amp = interpolateTemplate("{{x}}".repeat(2_000), { x: "A".repeat(1_000) }, { maxOutputLength: 500 });
      expect(amp.output.length).toBe(500);
    });

    it("handles empty templates and zero maxLength", () => {
      expect(interpolateTemplate("", {})).toEqual({
        output: "",
        missing: [],
        missingKeys: [],
        segments: [],
      });
      expect(interpolateTemplate("{{a}}", { a: "1" }, { maxLength: 0 })).toEqual({
        output: "",
        missing: [],
        missingKeys: [],
        segments: [],
      });
    });
  });

  describe("WCAG 2.1.2 Tab/Escape pill navigation", () => {
    const pills = [
      { id: "p1", start: 4, end: 16 },
      { id: "p2", start: 30, end: 44 },
    ];

    it("navigates forward and backward without wrapping at boundaries", () => {
      expect(findNextPillRange(pills, 0, 0)).toEqual(pills[0]);
      expect(findNextPillRange(pills, 4, 16)).toEqual(pills[1]);
      expect(findNextPillRange(pills, 30, 44)).toBeNull();
      expect(findNextPillRange(pills, 50)).toBeNull();

      expect(findPreviousPillRange(pills, 50)).toEqual(pills[1]);
      expect(findPreviousPillRange(pills, 30, 44)).toEqual(pills[0]);
      expect(findPreviousPillRange(pills, 4, 16)).toBeNull();
      expect(findPreviousPillRange(pills, 0)).toBeNull();
    });

    it("handles unsorted pill arrays, reversed selections, and non-finite positions", () => {
      const unsorted = [pills[1]!, pills[0]!];
      expect(findNextPillRange(unsorted, 16, 4)).toEqual(pills[1]);
      expect(findPreviousPillRange(unsorted, 44, 30)).toEqual(pills[0]);
      expect(findNextPillRange([], 0)).toBeNull();
      expect(findNextPillRange(pills, Number.NaN)).toBeNull();
      expect(findPreviousPillRange(pills, Number.POSITIVE_INFINITY)).toBeNull();
    });

    it("resolves Tab, Shift+Tab, Escape, and dismissed state per WCAG 2.1.2", () => {
      expect(resolvePillNavigationKey("Tab", pills, 0, 0)).toEqual({
        action: "select",
        range: pills[0],
      });
      expect(resolvePillNavigationKey("Tab", pills, 30, 44)).toEqual({ action: "pass" });
      expect(resolvePillNavigationKey("Tab", pills, 30, 44, { shiftKey: true })).toEqual({
        action: "select",
        range: pills[0],
      });
      expect(resolvePillNavigationKey("Escape", pills, 4, 16)).toEqual({
        action: "escape",
        caret: 16,
      });
      expect(resolvePillNavigationKey("Tab", pills, 0, 0, { dismissed: true })).toEqual({
        action: "pass",
      });
      expect(resolvePillNavigationKey("Enter", pills, 0, 0)).toEqual({ action: "pass" });
      expect(resolvePillNavigationKey("Tab", pills, Number.NaN)).toEqual({ action: "pass" });
    });
  });

  describe("findTriggerAtCaret (/slash & @mention)", () => {
    it("detects /slash and @mention triggers at start of input or after whitespace", () => {
      expect(findTriggerAtCaret("/greet", 6)).toEqual({
        trigger: "/",
        query: "greet",
        start: 0,
        end: 6,
      });
      expect(findTriggerAtCaret("Hello /", 7)).toEqual({
        trigger: "/",
        query: "",
        start: 6,
        end: 7,
      });
      expect(findTriggerAtCaret("Ping @alex.k-1 now", 14)).toEqual({
        trigger: "@",
        query: "alex.k-1",
        start: 5,
        end: 14,
      });
      expect(findTriggerAtCaret("Line 1\n@ops", 11)).toEqual({
        trigger: "@",
        query: "ops",
        start: 7,
        end: 11,
      });
    });

    it("ignores URLs, email addresses, invalid query characters, and code spans", () => {
      expect(findTriggerAtCaret("https://abeta.dev/docs", 22)).toBeNull();
      expect(findTriggerAtCaret("mail user@example.com", 21)).toBeNull();
      expect(findTriggerAtCaret("/has.dot", 8)).toBeNull();
      expect(findTriggerAtCaret("run `/slash`", 11)).toBeNull();
      expect(findTriggerAtCaret("run ` /slash`", 12)).toBeNull();
      expect(findTriggerAtCaret("```\n@inside\n```", 11)).toBeNull();
      expect(findTriggerAtCaret("run ` /slash`", 12, { ignoreCodeSpans: false })).toEqual({
        trigger: "/",
        query: "slash",
        start: 6,
        end: 12,
      });
    });

    it("supports custom triggers, maxQueryLength, and boundary/caret options", () => {
      expect(findTriggerAtCaret("Tag #release", 12, { triggers: ["#"] })).toEqual({
        trigger: "#",
        query: "release",
        start: 4,
        end: 12,
      });
      expect(findTriggerAtCaret("/abcdef", 7, { maxQueryLength: 3 })).toBeNull();
      expect(findTriggerAtCaret("foo@bar", 7, { requireLeadingBoundary: false })).toEqual({
        trigger: "@",
        query: "bar",
        start: 3,
        end: 7,
      });
      expect(findTriggerAtCaret("/hi", 0)).toBeNull();
      expect(findTriggerAtCaret("/hi", Number.NaN)).toBeNull();
      expect(findTriggerAtCaret("/hi", 99)).toEqual({
        trigger: "/",
        query: "hi",
        start: 0,
        end: 3,
      });
    });

    it("recognizes Unicode whitespace boundaries (NBSP, EM space, ideographic space) while rejecting URLs and emails", () => {
      expect(findTriggerAtCaret("Hello\u00A0/brands", 13)).toEqual({
        trigger: "/",
        query: "brands",
        start: 6,
        end: 13,
      });
      expect(findTriggerAtCaret("Ping\u2003@alice", 11)).toEqual({
        trigger: "@",
        query: "alice",
        start: 5,
        end: 11,
      });
      expect(findTriggerAtCaret("検索\u3000/deal", 8)).toEqual({
        trigger: "/",
        query: "deal",
        start: 3,
        end: 8,
      });
      expect(findTriggerAtCaret("narrow\u202F@ops", 11)).toEqual({
        trigger: "@",
        query: "ops",
        start: 7,
        end: 11,
      });
      // Unicode whitespace inside the query halts backward scanning
      expect(findTriggerAtCaret("/cmd\u00A0more", 9)).toBeNull();
      // Bare host/path URLs and email addresses remain rejected
      expect(findTriggerAtCaret("example.co/brands", 17)).toBeNull();
      expect(findTriggerAtCaret("a@b.com", 7)).toBeNull();
    });
  });
});
