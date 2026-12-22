import { describe, it, expect } from "vitest";
import {
  DEFAULT_SAFE_MARKDOWN_MAX_LENGTH,
  parseSafeMarkdown,
  type MarkdownToken,
} from "../index";
import { parseSafeMarkdown as parseSafeMarkdownFromUtils } from "../utils";

describe("parseSafeMarkdown", () => {
  it("is exported identically from root and ./utils", () => {
    expect(parseSafeMarkdownFromUtils).toBe(parseSafeMarkdown);
    expect(DEFAULT_SAFE_MARKDOWN_MAX_LENGTH).toBe(65_536);
  });

  it("handles empty strings and plain text", () => {
    expect(parseSafeMarkdown("")).toEqual([]);
    expect(parseSafeMarkdown("Hello world")).toEqual([{ type: "text", text: "Hello world" }]);
  });

  it("parses bold, italic, strike, inline code, links, and line breaks", () => {
    const input =
      "Hello **bold** *italic* ~~strike~~ `code` [Abeta](https://abeta.dev/docs)\nNext line\r\nThird";
    const tokens = parseSafeMarkdown(input);
    expect(tokens).toEqual<MarkdownToken[]>([
      { type: "text", text: "Hello " },
      { type: "bold", text: "bold" },
      { type: "text", text: " " },
      { type: "italic", text: "italic" },
      { type: "text", text: " " },
      { type: "strike", text: "strike" },
      { type: "text", text: " " },
      { type: "code", text: "code" },
      { type: "text", text: " " },
      { type: "link", label: "Abeta", href: "https://abeta.dev/docs" },
      { type: "break" },
      { type: "text", text: "Next line" },
      { type: "break" },
      { type: "text", text: "Third" },
    ]);
  });

  it("supports backslash escapes outside code spans and keeps backslashes literal inside code", () => {
    expect(parseSafeMarkdown("\\*not italic\\* and \\~\\~not strike\\~\\~")).toEqual([
      { type: "text", text: "*not italic* and ~~not strike~~" },
    ]);
    expect(parseSafeMarkdown("**bold \\*star\\*** and `C:\\path\\`")).toEqual([
      { type: "bold", text: "bold *star*" },
      { type: "text", text: " and " },
      { type: "code", text: "C:\\path\\" },
    ]);
    expect(parseSafeMarkdown("*\\\\*")).toEqual([{ type: "italic", text: "\\" }]);
  });

  it("validates Markdown link URLs strictly via safeHttpUrl and degrades unsafe schemes to literal text", () => {
    const dangerous = [
      "[a](javascript:alert(1))",
      "[a](JAVASCRIPT:alert(1))",
      "[a](data:text/html,<script>alert(1)</script>)",
      "[a](vbscript:msgbox(1))",
      "[a](file:///etc/passwd)",
      "[a](//evil.example.com/phish)",
      "[a](https://user:pass@example.com/)",
      "[a](https://example.com/\tbad)",
      "[a](\thttps://example.com)",
      "[a](https://example.com\t)",
      "[a](&#106;avascript:alert(1))",
      "[a](java&#x09;script:alert(1))",
      "[a](javascript&#58;alert(1))",
      "[a](\u0000javascript:alert(1))",
      "[a](mailto:ops@abeta.dev)",
      "[1](section-note)",
    ];

    for (const sample of dangerous) {
      const tokens = parseSafeMarkdown(sample);
      expect(tokens.some((t) => t.type === "link")).toBe(false);
      expect(tokens).toEqual([{ type: "text", text: sample }]);
    }

    // Opt-in strict mailto allows plain addresses and rejects query/entity injections
    expect(parseSafeMarkdown("[Email](mailto:ops@abeta.dev)", { allowMailto: true })).toEqual([
      { type: "link", label: "Email", href: "mailto:ops@abeta.dev" },
    ]);
    expect(parseSafeMarkdown("[Email](mailto:ops@abeta.dev?body=hi)", { allowMailto: true })).toEqual([
      { type: "text", text: "[Email](mailto:ops@abeta.dev?body=hi)" },
    ]);

    // Raw HTML tags stay literal text tokens (zero HTML passthrough)
    expect(parseSafeMarkdown("<script>alert(1)</script><img src=x onerror=alert(1)>")).toEqual([
      { type: "text", text: "<script>alert(1)</script><img src=x onerror=alert(1)>" },
    ]);

    // Unclosed brackets before a real link must not corrupt the link label
    expect(parseSafeMarkdown("[badge] click [here](https://example.com)")).toEqual([
      { type: "text", text: "[badge] click " },
      { type: "link", label: "here", href: "https://example.com/" },
    ]);
    expect(parseSafeMarkdown("[outer [inner](https://example.com)")).toEqual([
      { type: "text", text: "[outer " },
      { type: "link", label: "inner", href: "https://example.com/" },
    ]);
    expect(parseSafeMarkdown("a\rb")).toEqual([
      { type: "text", text: "a" },
      { type: "break" },
      { type: "text", text: "b" },
    ]);
  });

  it("supports balanced parentheses in Markdown link URLs and merges adjacent literal text", () => {
    const tokens = parseSafeMarkdown(
      "See [Spec](https://en.wikipedia.org/wiki/Markdown_(format)) and [x](javascript:void(0)) ok"
    );
    expect(tokens).toEqual([
      { type: "text", text: "See " },
      {
        type: "link",
        label: "Spec",
        href: "https://en.wikipedia.org/wiki/Markdown_(format)",
      },
      { type: "text", text: " and [x](javascript:void(0)) ok" },
    ]);
  });

  it("auto-links bare http(s) URLs, trims trailing punctuation/parens, and respects autoLink: false", () => {
    const tokens = parseSafeMarkdown(
      "Visit (https://abeta.dev/docs), https://en.wikipedia.org/wiki/Foo_(bar)), and http://example.com/a!"
    );
    expect(tokens).toEqual([
      { type: "text", text: "Visit (" },
      { type: "link", label: "https://abeta.dev/docs", href: "https://abeta.dev/docs" },
      { type: "text", text: "), " },
      {
        type: "link",
        label: "https://en.wikipedia.org/wiki/Foo_(bar)",
        href: "https://en.wikipedia.org/wiki/Foo_(bar)",
      },
      { type: "text", text: "), and " },
      { type: "link", label: "http://example.com/a", href: "http://example.com/a" },
      { type: "text", text: "!" },
    ]);

    expect(parseSafeMarkdown("See https://abeta.dev/docs", { autoLink: false })).toEqual([
      { type: "text", text: "See https://abeta.dev/docs" },
    ]);
    expect(parseSafeMarkdown("prefixhttps://abeta.dev/docs")).toEqual([
      { type: "text", text: "prefixhttps://abeta.dev/docs" },
    ]);
    expect(parseSafeMarkdown("`https://abeta.dev/docs`")).toEqual([
      { type: "code", text: "https://abeta.dev/docs" },
    ]);
    expect(parseSafeMarkdown("https://user:pass@example.com/secret")).toEqual([
      { type: "text", text: "https://user:pass@example.com/secret" },
    ]);
  });

  it("enforces maxLength cap and handles zero or non-finite caps safely", () => {
    expect(parseSafeMarkdown("**hello** world", { maxLength: 9 })).toEqual([
      { type: "bold", text: "hello" },
    ]);
    expect(parseSafeMarkdown("**hello**", { maxLength: 0 })).toEqual([]);
    expect(parseSafeMarkdown("**hello**", { maxLength: Number.NaN })).toEqual([
      { type: "bold", text: "hello" },
    ]);
    const oversized = "a".repeat(DEFAULT_SAFE_MARKDOWN_MAX_LENGTH + 500);
    const out = parseSafeMarkdown(oversized);
    expect(out).toEqual([{ type: "text", text: "a".repeat(DEFAULT_SAFE_MARKDOWN_MAX_LENGTH) }]);
  });

  it("stays strictly linear-time O(N) on pathological ReDoS-style inputs", () => {
    const cases = [
      "*".repeat(10_000),
      "**".repeat(5_000),
      "~".repeat(10_000),
      "`".repeat(10_000),
      "[".repeat(10_000) + "](https://example.com)",
      "[a]((".repeat(3_000) + ")",
      "https://example.com/" + ")".repeat(10_000),
      "*unclosed ".repeat(3_000),
      "~~unclosed ".repeat(3_000),
      "(http://".repeat(5_000),
      "[a] ".repeat(3_000) + "[real](https://example.com)",
    ];

    const started = performance.now();
    for (const payload of cases) {
      const result = parseSafeMarkdown(payload);
      expect(Array.isArray(result)).toBe(true);
    }
    const elapsedMs = performance.now() - started;
    expect(elapsedMs).toBeLessThan(250);
  });
});
