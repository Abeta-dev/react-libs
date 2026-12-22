import * as React from "react";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import axe from "axe-core";
import { MarkdownInline, parseMarkdownInline } from "../markdown-inline";

describe("MarkdownInline", () => {
  it("renders bold, italic, strikethrough, inline code, line breaks, and safe external links cleanly", async () => {
    const ref = React.createRef<HTMLSpanElement>();
    const { container } = render(
      <MarkdownInline
        ref={ref}
        content={
          "Hello **world** and __team__, *italic* and _emphasis_, ~~removed~~, `npm test`.\n" +
          "See [Docs](https://example.com/docs?q=1) and https://example.com/path(1)."
        }
      />
    );

    expect(ref.current).toBeInstanceOf(HTMLSpanElement);
    expect(container.querySelectorAll("strong").length).toBe(2);
    expect(container.querySelectorAll("em").length).toBe(2);
    expect(container.querySelector("del")).toHaveTextContent("removed");
    expect(container.querySelector("code")).toHaveTextContent("npm test");
    expect(container.querySelector("br")).toBeInTheDocument();

    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveTextContent("Docs");
    expect(links[0]).toHaveAttribute("href", "https://example.com/docs?q=1");
    expect(links[0]).toHaveAttribute("target", "_blank");
    expect(links[0]).toHaveAttribute("rel", "noopener noreferrer");

    expect(links[1]).toHaveTextContent("https://example.com/path(1)");
    expect(links[1]).toHaveAttribute("href", "https://example.com/path(1)");
    expect(links[1]).toHaveAttribute("target", "_blank");
    expect(links[1]).toHaveAttribute("rel", "noopener noreferrer");

    const axeRes = await axe.run(container);
    expect(axeRes.violations).toEqual([]);
  });

  it("blocks javascript:, data:, vbscript:, file:, protocol-relative, and userinfo URLs", () => {
    const payload = [
      "[Click js](javascript:alert(1))",
      "[Click data](data:text/html,<script>alert(1)</script>)",
      "[Click vbs](vbscript:msgbox(1))",
      "[Click file](file:///etc/passwd)",
      "[Click proto](//evil.example/x)",
      "[Click creds](https://user:pass@evil.example/x)",
      "<img src=x onerror=alert(1)>",
    ].join(" ");

    const { container } = render(<MarkdownInline content={payload} />);
    expect(container.querySelectorAll("a")).toHaveLength(0);
    expect(container.querySelectorAll("img")).toHaveLength(0);
    expect(container.querySelectorAll("script")).toHaveLength(0);
    expect(container.textContent).toContain("Click js");
    expect(container.textContent).toContain("<img src=x onerror=alert(1)>");
  });

  it("preserves snake_case identifiers, respects backslash escapes, autoLink=false, and maxLength", () => {
    const tokens = parseMarkdownInline("Keep foo_bar_baz and \\*literal\\* and https://example.com", {
      autoLink: false,
    });
    expect(tokens).toEqual([
      { type: "text", text: "Keep foo_bar_baz and *literal* and https://example.com" },
    ]);

    const truncated = parseMarkdownInline("**abcdef**", { maxLength: 6 });
    expect(truncated).toEqual([{ type: "text", text: "**abcd" }]);
  });

  it("parses adversarial unclosed delimiter payloads in linear time without ReDoS stalls", () => {
    const payloads = [
      "[a](".repeat(3000),
      "[a]((".repeat(3000) + ")",
      "https://example.com/" + ")".repeat(4000),
      "*".repeat(12000),
      "~~".repeat(6000),
      "`".repeat(12000),
      "[label](https://example.com/".repeat(400),
    ];

    const start = performance.now();
    for (const p of payloads) {
      const tokens = parseMarkdownInline(p);
      expect(tokens.length).toBeGreaterThan(0);
    }
    const elapsedMs = performance.now() - start;
    expect(elapsedMs).toBeLessThan(250);
  });

  it("does not swallow prose across brackets, does not poison later valid links, handles backslashes in code spans, links parenthesized URLs, and enforces noopener noreferrer on _blank", () => {
    const { container } = render(
      <MarkdownInline
        linkRel="nofollow"
        linkTarget="_blank"
        content={
          "[note] see [docs](https://example.com/docs) and [broken]((oops and [valid](https://example.com/ok) " +
          "plus (https://example.com/bare) and `C:\\`"
        }
      />
    );

    const links = screen.getAllByRole("link");
    expect(links).toHaveLength(3);
    expect(links[0]).toHaveTextContent("docs");
    expect(links[0]).toHaveAttribute("href", "https://example.com/docs");
    expect(links[0]).toHaveAttribute("rel", "nofollow noopener noreferrer");
    expect(links[1]).toHaveTextContent("valid");
    expect(links[1]).toHaveAttribute("href", "https://example.com/ok");
    expect(links[2]).toHaveTextContent("https://example.com/bare");
    expect(links[2]).toHaveAttribute("href", "https://example.com/bare");
    expect(container.querySelector("code")).toHaveTextContent("C:\\");
  });
});
