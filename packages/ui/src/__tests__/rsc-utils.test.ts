import { describe, it, expect, vi } from "vitest";
import {
  safeHttpUrl,
  escapeHtml,
  sanitizeSpreadsheetValue,
  csvSafeCell,
  buildCsv,
  normalizeCsvHeader,
  parseCsv,
  normalizeRagTone,
  evaluateExpiryItem,
  buildXlsxBlob,
  buildXlsxBytes,
  XLSX_MIME_TYPE,
  extractErrorMessage,
  buildQueryString,
  parseContentDispositionFilename,
  createOfflineRetryQueue,
  classifyHttpRetryStatus,
  type StorageLike,
} from "../utils";

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

describe("@abeta.dev/ui/utils — safeHttpUrl & escapeHtml", () => {
  it("accepts valid http and https URLs and normalizes them", () => {
    expect(safeHttpUrl("https://example.com/path?a=1#top")).toBe("https://example.com/path?a=1#top");
    expect(safeHttpUrl("  HTTP://EXAMPLE.COM/docs  ")).toBe("http://example.com/docs");
  });

  it("rejects dangerous schemes, protocol-relative URLs, control chars, and invalid inputs", () => {
    const blocked = [
      null,
      undefined,
      "",
      "   ",
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "java\tscript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "blob:https://example.com/123",
      "//evil.example.com/phish",
      "\\\\evil.example.com",
      "/\\evil.example.com",
      "/relative/path",
      "https://example.com/\nheader-inject",
      "\nhttps://example.com/leading-lf",
      "https://example.com/trailing-cr\r",
      "\thttps://example.com/leading-tab",
      "https://example.com/\x85c1-control",
      "https:///evil.com",
      "https://\\evil.com",
      "not a url",
    ];
    for (const raw of blocked) {
      expect(safeHttpUrl(raw)).toBeNull();
    }
  });

  it("escapes HTML special characters via pure escapeHtml", () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
      "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;"
    );
  });
});

describe("@abeta.dev/ui/utils — CWE-1236 spreadsheet sanitization, CSV & XLSX", () => {
  it("blocks formula triggers and CWE-1236 numeric bypass vectors while preserving clean numbers", () => {
    expect(sanitizeSpreadsheetValue(null)).toBe("");
    expect(sanitizeSpreadsheetValue(undefined)).toBe("");
    expect(sanitizeSpreadsheetValue(42)).toBe(42);
    expect(sanitizeSpreadsheetValue(-3.14)).toBeCloseTo(-3.14, 5);
    expect(sanitizeSpreadsheetValue(Number.NaN)).toBe("");
    expect(sanitizeSpreadsheetValue(Number.POSITIVE_INFINITY)).toBe("");
    expect(sanitizeSpreadsheetValue(true)).toBe(true);
    expect(sanitizeSpreadsheetValue("123")).toBe("123");
    expect(sanitizeSpreadsheetValue("-42.5")).toBe("-42.5");
    expect(sanitizeSpreadsheetValue("Normal label")).toBe("Normal label");

    // Critical CWE-1236 numeric bypass: Number("\t123") === 123
    expect(sanitizeSpreadsheetValue("\t123")).toBe("'\t123");
    expect(sanitizeSpreadsheetValue("\r123")).toBe("'\r123");
    expect(sanitizeSpreadsheetValue("\n123")).toBe("'\n123");
    expect(sanitizeSpreadsheetValue("\x00123")).toBe("'\x00123");
    expect(sanitizeSpreadsheetValue("\x1f123")).toBe("'\x1f123");
    expect(sanitizeSpreadsheetValue("\u200b=1+1")).toBe("'\u200b=1+1");
    expect(sanitizeSpreadsheetValue("\ufeff=1+1")).toBe("'\ufeff=1+1");
    expect(sanitizeSpreadsheetValue("+123")).toBe("'+123");
    expect(sanitizeSpreadsheetValue("-1+1")).toBe("'-1+1");
    expect(sanitizeSpreadsheetValue("=HYPERLINK(\"https://evil.test\")")).toBe(
      "'=HYPERLINK(\"https://evil.test\")"
    );
    expect(sanitizeSpreadsheetValue("@SUM(A1:A5)")).toBe("'@SUM(A1:A5)");
    expect(sanitizeSpreadsheetValue("|calc")).toBe("'|calc");
    expect(sanitizeSpreadsheetValue("%TEMP%")).toBe("'%TEMP%");
    expect(sanitizeSpreadsheetValue("   =1+1")).toBe("'   =1+1");

    // Unicode whitespace, DEL, C1 control, and bidi/zero-width CWE-1236 bypasses
    expect(sanitizeSpreadsheetValue("\u3000=CMD()")).toBe("'\u3000=CMD()");
    expect(sanitizeSpreadsheetValue("\u2003=1+1")).toBe("'\u2003=1+1");
    expect(sanitizeSpreadsheetValue("\u200d=1+1")).toBe("'\u200d=1+1");
    expect(sanitizeSpreadsheetValue("\u2060=1+1")).toBe("'\u2060=1+1");
    expect(sanitizeSpreadsheetValue("\x7f=1+1")).toBe("'\x7f=1+1");
    expect(sanitizeSpreadsheetValue("\x85=1+1")).toBe("'\x85=1+1");
    expect(sanitizeSpreadsheetValue("\u202e=1+1")).toBe("'\u202e=1+1");

    // Safe conversion of null-prototype objects without throwing
    const nullProto = Object.create(null) as Record<string, unknown>;
    expect(sanitizeSpreadsheetValue(nullProto)).toBe("[object Object]");
  });

  it("builds RFC 4180 CSV with csvSafeCell, BOM, and custom line endings", () => {
    expect(csvSafeCell('Quote "here"')).toBe('"Quote ""here"""');
    expect(csvSafeCell("\t123")).toBe(`"'\t123"`);

    const csv = buildCsv(
      ["ID", "Label", "Formula"],
      [
        [1, 'Alpha, "One"', "=SUM(A1:A2)"],
        [2, "Beta", "-99.5"],
      ],
      { bom: true, lineEnding: "\r\n" }
    );
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toBe(
      '\uFEFF"ID","Label","Formula"\r\n"1","Alpha, ""One""","\'=SUM(A1:A2)"\r\n"2","Beta","-99.5"'
    );
  });

  it("generates a valid multi-sheet store-ZIP OOXML .xlsx Blob with sanitized sheet names and cells", async () => {
    const wideHeaders = Array.from({ length: 28 }, (_, i) => `Col${i + 1}`);
    const wideRow = Array.from({ length: 28 }, (_, i) => i + 1);

    const bytes = buildXlsxBytes([
      {
        name: "Summary:2026/Q1*VeryLongSheetNameExceeding31Chars",
        headers: ["Metric", "Value", "Active", "Payload"],
        rows: [
          ["Revenue & <Tax>", 1500.25, true, "\t123"],
          ["Loss\x00Control", -42, false, "=cmd|' /C calc'!A0"],
          ["Empty", null, undefined, ""],
        ],
      },
      {
        name: "Summary:2026/Q1*VeryLongSheetNameExceeding31Chars",
        headers: wideHeaders,
        rows: [wideRow],
      },
    ]);

    // Local file header signature PK\x03\x04
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);

    // End of central directory signature PK\x05\x06 at tail - 22
    const eocdOffset = bytes.length - 22;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    expect(view.getUint32(eocdOffset, true)).toBe(0x06054b50);
    // 5 package metadata files + 2 worksheets = 7 ZIP entries
    expect(view.getUint16(eocdOffset + 8, true)).toBe(7);

    const decoded = new TextDecoder().decode(bytes);
    expect(decoded).toContain("[Content_Types].xml");
    expect(decoded).toContain("xl/worksheets/sheet1.xml");
    expect(decoded).toContain("xl/worksheets/sheet2.xml");
    expect(decoded).toContain("Revenue &amp; &lt;Tax&gt;");
    expect(decoded).toContain("<v>1500.25</v>");
    expect(decoded).toContain('t="b"><v>1</v>');
    expect(decoded).toContain('t="b"><v>0</v>');
    expect(decoded).toContain("&apos;\t123");
    expect(decoded).toContain("&apos;=cmd|&apos; /C calc&apos;!A0");
    // Illegal XML 1.0 null control char stripped
    expect(decoded).toContain(">LossControl<");
    // Column 27 -> AA, Column 28 -> AB
    expect(decoded).toContain('r="AA1"');
    expect(decoded).toContain('r="AB2"');
    // Deduplicated second sheet name
    expect(decoded).toContain("(2)");

    const blob = buildXlsxBlob([]);
    expect(blob.type).toBe(XLSX_MIME_TYPE);
    expect(blob.size).toBeGreaterThan(100);
  });

  it("hardens XLSX sheet names (quotes, controls, surrogate pairs), XML 1.0 non-chars, NaN/Infinity, DOS date, and multibyte ZIP lengths", () => {
    const emojiEdgeName = `${"A".repeat(30)}📊extra`;
    const quoteEdgeName = `${"B".repeat(30)}'extra`;
    const loneHighSurrogate = `Bad${String.fromCharCode(0xd800)}Text`;

    const bytes = buildXlsxBytes([
      {
        name: "  'Quoted\x00Tab'  ",
        headers: ["Emoji 🚀", "NonChar", "NaNCol", "InfCol"],
        rows: [
          ["日本語テスト 🎉", `Clean\ufffe\uffff${loneHighSurrogate}`, Number.NaN, Number.POSITIVE_INFINITY],
        ],
      },
      { name: emojiEdgeName, rows: [["ok"]] },
      { name: quoteEdgeName, rows: [["ok"]] },
    ]);

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // Valid PKWARE DOS date 0x0021 (1980-01-01) in first local header
    expect(view.getUint16(12, true)).toBe(0x0021);

    // Walk every local file header and verify UTF-8 byte lengths match ZIP structure cleanly
    let offset = 0;
    let localEntryCount = 0;
    while (offset < bytes.length && view.getUint32(offset, true) === 0x04034b50) {
      expect(view.getUint16(offset + 12, true)).toBe(0x0021);
      const compLen = view.getUint32(offset + 18, true);
      const uncompLen = view.getUint32(offset + 22, true);
      const nameLen = view.getUint16(offset + 26, true);
      const extraLen = view.getUint16(offset + 28, true);
      expect(compLen).toBe(uncompLen);
      offset += 30 + nameLen + extraLen + compLen;
      localEntryCount += 1;
    }
    // 5 metadata files + 3 sheets = 8 local entries; central directory begins right after
    expect(localEntryCount).toBe(8);
    expect(view.getUint32(offset, true)).toBe(0x02014b50);
    // Valid DOS date in central directory header too
    expect(view.getUint16(offset + 14, true)).toBe(0x0021);

    const decoded = new TextDecoder().decode(bytes);
    // Leading/trailing quotes & NUL stripped from sheet name
    expect(decoded).toContain('name="QuotedTab"');
    // Surrogate pair not split at 31-char boundary (30 'A's only)
    expect(decoded).toContain(`name="${"A".repeat(30)}"`);
    // Trailing single quote trimmed after 31-char slice
    expect(decoded).toContain(`name="${"B".repeat(30)}"`);
    // Valid astral emoji preserved, XML 1.0 0xFFFE/0xFFFF & lone surrogate stripped
    expect(decoded).toContain("日本語テスト 🎉");
    expect(decoded).toContain(">CleanBadText<");
    expect(decoded).not.toContain("\ufffe");
    expect(decoded).not.toContain("\uffff");
    // NaN / Infinity cells omitted rather than emitting empty inlineStr tags
    expect(decoded).not.toContain('r="C2"');
    expect(decoded).not.toContain('r="D2"');
  });
});

describe("@abeta.dev/ui/utils — HTTP helpers", () => {
  it("extracts messages from Error, strings, and nested API payloads", () => {
    expect(extractErrorMessage(new Error("Request timed out"))).toBe("Request timed out");
    expect(extractErrorMessage(new Error("   "), "Fallback")).toBe("Fallback");
    expect(extractErrorMessage("Plain failure")).toBe("Plain failure");
    expect(extractErrorMessage({ message: "Conflict detected" })).toBe("Conflict detected");
    expect(extractErrorMessage({ error: { message: "Token expired" } })).toBe("Token expired");
    expect(extractErrorMessage({ detail: [{ msg: "Field required" }] })).toBe("Field required");
    expect(extractErrorMessage({ errors: [{ message: "Invalid format" }] })).toBe("Invalid format");
    expect(extractErrorMessage(null, "Default")).toBe("Default");
  });

  it("builds clean query strings skipping nullish, NaN, and empty strings by default", () => {
    expect(buildQueryString(null)).toBe("");
    expect(
      buildQueryString({
        q: "widgets",
        page: 2,
        active: true,
        empty: "   ",
        missing: undefined,
        nil: null,
        badNum: Number.NaN,
        tags: ["alpha", "", "beta", null],
      })
    ).toBe("q=widgets&page=2&active=true&tags=alpha&tags=beta");

    expect(
      buildQueryString({ q: "" }, { skipEmptyStrings: false, leadingQuestionMark: true })
    ).toBe("?q=");
    expect(buildQueryString({ empty: "" }, { leadingQuestionMark: true })).toBe("");
  });

  it("parses RFC 5987 and quoted Content-Disposition headers and strips traversal segments", () => {
    expect(
      parseContentDispositionFilename(
        `attachment; filename="fallback.xlsx"; filename*=UTF-8''quarterly%20report%202026.xlsx`
      )
    ).toBe("quarterly report 2026.xlsx");
    expect(
      parseContentDispositionFilename(`attachment; filename="summary \\"Q1\\".csv"`)
    ).toBe('summary "Q1".csv');
    expect(parseContentDispositionFilename("inline; filename=metrics.pdf")).toBe("metrics.pdf");
    expect(parseContentDispositionFilename('attachment; filename="../../etc/passwd"')).toBe("passwd");
    expect(parseContentDispositionFilename('attachment; filename="C:\\reports\\export.xlsx"')).toBe(
      "export.xlsx"
    );
    expect(parseContentDispositionFilename('attachment; filename=".."', "default.csv")).toBe(
      "default.csv"
    );
    expect(parseContentDispositionFilename(undefined)).toBeNull();

    // Reject xfilename*= spoofing and strip Unicode RLO bidi extension spoofing
    expect(
      parseContentDispositionFilename(
        `attachment; xfilename*=UTF-8''evil.exe; filename="invoice.pdf"`
      )
    ).toBe("invoice.pdf");
    expect(
      parseContentDispositionFilename(
        `attachment; filename="invoice_\u202Efdp.exe"`
      )
    ).toBe("invoice_fdp.exe");
    // Single-pass escaped backslash + quote handling
    expect(
      parseContentDispositionFilename(`attachment; filename="dir\\\\\\"quoted\\".csv"`)
    ).toBe('"quoted".csv');
  });
});

describe("@abeta.dev/ui/utils — createOfflineRetryQueue", () => {
  it("deduplicates by dedupeKey, enforces bounded FIFO maxItems, and separates 4xx drop vs 5xx retry", async () => {
    let clock = 1000;
    let seq = 0;
    const storage = createMemoryStorage();
    const queue = createOfflineRetryQueue<{ kind: string; id: string }>({
      storageKey: "test_retry_q",
      storage,
      maxItems: 3,
      maxAttempts: 2,
      now: () => (clock += 10),
      generateId: () => `entry-${++seq}`,
      getDedupeKey: (payload) => `${payload.kind}:${payload.id}`,
    });

    queue.enqueue({ kind: "patch", id: "1" });
    queue.enqueue({ kind: "patch", id: "1" }); // deduplicated
    expect(queue.list()).toHaveLength(1);

    queue.enqueue({ kind: "patch", id: "2" });
    queue.enqueue({ kind: "patch", id: "3" });
    queue.enqueue({ kind: "patch", id: "4" }); // evicts oldest ("1") due to maxItems: 3
    expect(queue.list().map((e) => e.payload.id)).toEqual(["2", "3", "4"]);

    const flush1 = await queue.flush(async (entry) => {
      if (entry.payload.id === "2") return "ok";
      if (entry.payload.id === "3") return { status: "drop", reason: "HTTP 422" };
      // Simulate thrown 503 error -> retry
      throw Object.assign(new Error("Service Unavailable"), { status: 503 });
    });

    expect(flush1.succeeded).toBe(1);
    expect(flush1.dropped).toBe(1);
    expect(flush1.retried).toBe(1);
    expect(flush1.persisted).toBe(true);
    expect(flush1.remaining).toHaveLength(1);
    expect(flush1.remaining[0]?.payload.id).toBe("4");
    expect(flush1.remaining[0]?.attempts).toBe(1);

    // 2nd failure reaches maxAttempts (2) -> dropped
    const flush2 = await queue.flush(async () => "retry");
    expect(flush2.dropped).toBe(1);
    expect(flush2.remaining).toHaveLength(0);

    // Thrown 4xx error drops immediately without retrying
    queue.enqueue({ kind: "delete", id: "9" });
    const flush4xx = await queue.flush(async () => {
      throw Object.assign(new Error("Bad Request"), { status: 400 });
    });
    expect(flush4xx.dropped).toBe(1);
    expect(flush4xx.retried).toBe(0);
    expect(queue.list()).toHaveLength(0);

    expect(classifyHttpRetryStatus(200)).toBe("ok");
    expect(classifyHttpRetryStatus(400)).toBe("drop");
    expect(classifyHttpRetryStatus(404)).toBe("drop");
    expect(classifyHttpRetryStatus(408)).toBe("retry");
    expect(classifyHttpRetryStatus(429)).toBe("retry");
    expect(classifyHttpRetryStatus(502)).toBe("retry");
  });

  it("handles QuotaExceededError gracefully returning { entries, persisted: false, error }", () => {
    const onStorageError = vi.fn();
    const quotaStorage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException("Quota exceeded", "QuotaExceededError");
      },
    };

    const queue = createOfflineRetryQueue<{ n: number }>({
      storageKey: "quota_q",
      storage: quotaStorage,
      onStorageError,
    });

    const result = queue.enqueue({ n: 1 });
    expect(result.persisted).toBe(false);
    expect(result.error).toBeInstanceOf(Error);
    expect(result.entries).toHaveLength(1);
    expect(onStorageError).toHaveBeenCalledTimes(1);
    // In-memory entries remain accessible even when storage is full
    expect(queue.list()).toHaveLength(1);

    const cleared = queue.clear();
    expect(cleared.entries).toHaveLength(0);
  });

  it("preserves concurrent enqueues during async flush, serializes overlapping flushes, and sanitizes tampered storage", async () => {
    let clock = 1000;
    let seq = 0;
    const storage = createMemoryStorage({
      race_q: JSON.stringify([
        { id: "", createdAt: 100, attempts: 0, payload: { n: 0 } },
        { id: "bad-nan", createdAt: Number.NaN, attempts: 0, payload: { n: -1 } },
        { id: "bad-neg", createdAt: 100, attempts: -2, payload: { n: -2 } },
      ]),
    });

    const queue = createOfflineRetryQueue<{ n: number }>({
      storageKey: "race_q",
      storage,
      maxItems: Number.NaN,
      maxAttempts: Number.NaN,
      now: () => (clock += 10),
      generateId: () => `e-${++seq}`,
    });

    // Tampered invalid entries filtered out cleanly
    expect(queue.list()).toHaveLength(0);

    queue.enqueue({ n: 1 });

    let releaseFirst!: () => void;
    let markFirstStarted!: () => void;
    const firstStarted = new Promise<void>((res) => {
      markFirstStarted = res;
    });
    const firstGate = new Promise<void>((res) => {
      releaseFirst = res;
    });
    const processed: number[] = [];

    const flush1Promise = queue.flush(async (entry) => {
      processed.push(entry.payload.n);
      if (entry.payload.n === 1) {
        markFirstStarted();
        await firstGate;
      }
      return "ok";
    });

    await firstStarted;
    // While flush1 is awaiting item 1, concurrently enqueue item 2 AND call flush again
    queue.enqueue({ n: 2 });
    const flush2Promise = queue.flush(async (entry) => {
      processed.push(entry.payload.n);
      return "ok";
    });

    releaseFirst();
    const [r1, r2] = await Promise.all([flush1Promise, flush2Promise]);

    // Item 1 processed once by flush1, item 2 preserved during flush1 and processed once by flush2
    expect(processed).toEqual([1, 2]);
    expect(r1.succeeded).toBe(1);
    expect(r1.remaining.map((e) => e.payload.n)).toEqual([2]);
    expect(r2.succeeded).toBe(1);
    expect(r2.remaining).toHaveLength(0);
  });
});

describe("@abeta.dev/ui/utils — parseCsv & normalizeCsvHeader", () => {
  it("normalizes headers by stripping UTF-8 BOM, lowercasing, and collapsing separators", () => {
    expect(normalizeCsvHeader("\uFEFF  Invoice-ID  ")).toBe("invoice_id");
    expect(normalizeCsvHeader("Unit Price (USD)")).toBe("unit_price_usd");
    expect(normalizeCsvHeader("  first_name\t")).toBe("first_name");
    expect(normalizeCsvHeader("___")).toBe("");
  });

  it("parses RFC 4180 CSV with BOM, quoted commas, escaped quotes, embedded newlines, and CRLF", () => {
    const raw =
      '\uFEFF"ID","Name","Notes"\r\n' +
      '"1","Alpha, ""One""","Line 1\r\nLine 2"\r\n' +
      "\r\n" +
      '2,Beta,"Plain, value"\n';

    const result = parseCsv(raw);
    expect(result.errors).toEqual([]);
    expect(result.truncated).toBe(false);
    expect(result.headers).toEqual(["ID", "Name", "Notes"]);
    expect(result.rows).toEqual([
      ["1", 'Alpha, "One"', "Line 1\r\nLine 2"],
      ["2", "Beta", "Plain, value"],
    ]);
    expect(result.records).toEqual([
      { ID: "1", Name: 'Alpha, "One"', Notes: "Line 1\r\nLine 2" },
      { ID: "2", Name: "Beta", Notes: "Plain, value" },
    ]);

    // Round-trips buildCsv output cleanly
    const built = buildCsv(
      ["Code", "Label", "Note"],
      [["A-1", 'Widget "Pro", v2', "Row 1\nRow 2"]],
      { bom: true, lineEnding: "\r\n" }
    );
    const roundTripped = parseCsv(built);
    expect(roundTripped.errors).toEqual([]);
    expect(roundTripped.records).toEqual([
      { Code: "A-1", Label: 'Widget "Pro", v2', Note: "Row 1\nRow 2" },
    ]);
  });

  it("maps column aliases, detects missing required columns, and blocks prototype pollution keys", () => {
    const csv = "SKU Code,Item Title,__proto__\nK-10,Sensor Module,polluted\n";
    const mapped = parseCsv(csv, {
      columns: [
        { key: "sku", aliases: ["SKU Code", "product_id"], required: true },
        { key: "title", aliases: ["Item Title"], required: true },
        { key: "warehouse", aliases: ["location"], required: true },
      ],
    });
    expect(mapped.missingColumns).toEqual(["warehouse"]);
    expect(mapped.errors.some((e) => e.code === "MISSING_COLUMN")).toBe(true);
    expect(mapped.records).toEqual([{ sku: "K-10", title: "Sensor Module" }]);

    // Unmapped mode also ignores __proto__ / constructor / prototype keys safely
    const unmapped = parseCsv(csv);
    expect(Object.keys(unmapped.records[0] ?? {})).toEqual(["SKU Code", "Item Title"]);
  });

  it("enforces maxBytes and maxRows DoS caps and reports unterminated quotes cleanly", () => {
    const overBytes = parseCsv("a,b\n1234567890,abcdefghij", { maxBytes: 10 });
    expect(overBytes.truncated).toBe(true);
    expect(overBytes.rows).toEqual([]);
    expect(overBytes.errors[0]?.code).toBe("MAX_BYTES_EXCEEDED");

    const overRows = parseCsv("k,v\na,1\nb,2\nc,3\n", { maxRows: 2 });
    expect(overRows.truncated).toBe(true);
    expect(overRows.rows).toEqual([
      ["a", "1"],
      ["b", "2"],
    ]);
    expect(overRows.errors[0]?.code).toBe("MAX_ROWS_EXCEEDED");

    const unterminated = parseCsv('a,b\n1,"missing end quote');
    expect(unterminated.errors[0]?.code).toBe("UNTERMINATED_QUOTE");
    expect(unterminated.rows).toEqual([["1", "missing end quote"]]);

    const withBlanks = parseCsv("a,b\n\n1,2\n", { skipBlankRows: false });
    expect(withBlanks.rows).toEqual([[""], ["1", "2"]]);

    // Multibyte UTF-8 (2-byte accented & 4-byte emoji) exact maxBytes DoS cap
    const overUtf8 = parseCsv("éééééé", { maxBytes: 10 });
    expect(overUtf8.truncated).toBe(true);
    expect(overUtf8.errors[0]?.code).toBe("MAX_BYTES_EXCEEDED");

    const overEmoji = parseCsv("🚀🚀🚀", { maxBytes: 10 });
    expect(overEmoji.truncated).toBe(true);
    expect(overEmoji.errors[0]?.code).toBe("MAX_BYTES_EXCEEDED");

    // maxColumns DoS cap blocks wide-column comma bombs immediately
    const overCols = parseCsv("a,b,c\n1,2,3\n", { maxColumns: 2 });
    expect(overCols.truncated).toBe(true);
    expect(overCols.errors[0]?.code).toBe("MAX_COLUMNS_EXCEEDED");

    const exactCols = parseCsv("a,b\n1,2\n", { maxColumns: 2 });
    expect(exactCols.truncated).toBe(false);
    expect(exactCols.errors).toEqual([]);
  });

  it("handles RFC 4180 edge cases, NFC headers, CWE-1236 opt-in sanitization, and prototype-pollution specs", () => {
    expect(parseCsv("")).toEqual({
      headers: [],
      rows: [],
      records: [],
      missingColumns: [],
      truncated: false,
      errors: [],
    });
    expect(parseCsv("   \r\n  \n")).toEqual({
      headers: [],
      rows: [],
      records: [],
      missingColumns: [],
      truncated: false,
      errors: [],
    });
    expect(parseCsv(null as unknown as string).rows).toEqual([]);

    // Trailing empty field, classic CR line endings, boundary escaped quotes, single empty quoted row at EOF
    const crRes = parseCsv('k,v\r1,""""\r2,', { skipBlankRows: false });
    expect(crRes.errors).toEqual([]);
    expect(crRes.rows).toEqual([
      ["1", '"'],
      ["2", ""],
    ]);

    const quotedEmptyEof = parseCsv('a\n""', { skipBlankRows: false });
    expect(quotedEmptyEof.rows).toEqual([[""]]);

    // NFC normalization aligns decomposed macOS NFD headers with NFC aliases
    expect(normalizeCsvHeader("Cafe\u0301 Name")).toBe(normalizeCsvHeader("Café Name"));

    // Composing parseCsv with sanitizeSpreadsheetValue neutralizes CWE-1236 payloads cleanly
    const imported = parseCsv("Item,Formula,Amount\nWidget,=CMD(),42\n");
    expect(sanitizeSpreadsheetValue(imported.records[0]?.Formula)).toBe("'=CMD()");
    expect(sanitizeSpreadsheetValue(imported.records[0]?.Amount)).toBe("42");

    // Blocks constructor / prototype / padded __proto__ in both unmapped and column-spec modes
    const evil = parseCsv(" __proto__ ,constructor,prototype,safe\n1,2,3,ok\n");
    expect(Object.keys(evil.records[0] ?? {})).toEqual(["safe"]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    const evilSpec = parseCsv("x,safe\n1,ok\n", {
      columns: [
        { key: "__proto__", aliases: ["x"] },
        { key: "safe" },
      ],
    });
    expect(Object.keys(evilSpec.records[0] ?? {})).toEqual(["safe"]);
  });
});

describe("@abeta.dev/ui/utils — normalizeRagTone & evaluateExpiryItem", () => {
  it("normalizes known status tokens into 5 WCAG RAG tones with override precedence", () => {
    expect(normalizeRagTone("VERIFIED")).toBe("green");
    expect(normalizeRagTone("healthy")).toBe("green");
    expect(normalizeRagTone("expiring-soon")).toBe("amber");
    expect(normalizeRagTone("On Hold")).toBe("amber");
    expect(normalizeRagTone("EXPIRED")).toBe("red");
    expect(normalizeRagTone("canceled")).toBe("red");
    expect(normalizeRagTone("cancelled")).toBe("red");
    expect(normalizeRagTone("critical")).toBe("red");
    expect(normalizeRagTone("in_progress")).toBe("info");
    expect(normalizeRagTone("draft")).toBe("neutral");
    expect(normalizeRagTone("unrecognized_token")).toBe("neutral");
    expect(normalizeRagTone(null)).toBe("neutral");

    expect(normalizeRagTone("canary", { canary: "info" })).toBe("info");
    expect(normalizeRagTone("active", new Map([["active", "amber"]]))).toBe("amber");
  });

  it("evaluates expiry items deterministically against now mirroring go-app-kit/expirywatch", () => {
    const now = new Date("2026-06-15T00:00:00Z");

    const expired = evaluateExpiryItem(
      { id: "cert-1", label: "TLS Cert", expiresAt: "2026-06-13T12:00:00Z" },
      { now }
    );
    expect(expired.status).toBe("EXPIRED");
    expect(expired.urgency).toBe("expired");
    expect(expired.tone).toBe("red");
    expect(expired.daysLeft).toBe(-2);
    expect(expired.progressPct).toBe(0);

    const critical = evaluateExpiryItem(
      { id: "key-1", label: "API Key", expiresAt: "2026-06-18T00:00:00Z" },
      { now, warnDays: 30, criticalDays: 7 }
    );
    expect(critical.status).toBe("EXPIRING");
    expect(critical.urgency).toBe("critical");
    expect(critical.tone).toBe("red");
    expect(critical.daysLeft).toBe(3);
    expect(critical.progressPct).toBe(10);

    const warning = evaluateExpiryItem(
      {
        id: "audit-1",
        label: "SOC 2 Report",
        startedAt: "2026-03-07T00:00:00Z",
        expiresAt: "2026-06-30T00:00:00Z",
      },
      { now }
    );
    expect(warning.status).toBe("EXPIRING");
    expect(warning.urgency).toBe("warning");
    expect(warning.tone).toBe("amber");
    expect(warning.daysLeft).toBe(15);
    expect(warning.progressPct).toBe(13);

    const verified = evaluateExpiryItem(
      { id: "lic-1", label: "Region Quota", expiresAt: "2026-09-15T00:00:00Z" },
      { now }
    );
    expect(verified.status).toBe("VERIFIED");
    expect(verified.urgency).toBe("ok");
    expect(verified.tone).toBe("green");
    expect(verified.daysLeft).toBe(92);
    expect(verified.progressPct).toBe(100);

    const pending = evaluateExpiryItem(
      { id: "doc-1", label: "Unscheduled Check", expiresAt: null },
      { now }
    );
    expect(pending.status).toBe("PENDING");
    expect(pending.urgency).toBe("pending");
    expect(pending.tone).toBe("neutral");
    expect(pending.daysLeft).toBeNull();
    expect(pending.progressPct).toBe(0);
    expect(pending.expiresAt).toBeNull();

    // Adversarial edge cases: invalid dates, inverted thresholds, NaN item thresholds falling back to options, progress clamping
    const invalidDate = evaluateExpiryItem(
      { id: "bad-1", label: "Bad Date", expiresAt: "not-a-date", progressPct: Number.NaN },
      { now }
    );
    expect(invalidDate.status).toBe("PENDING");
    expect(invalidDate.daysLeft).toBeNull();
    expect(invalidDate.progressPct).toBe(0);

    const invertedThresholds = evaluateExpiryItem(
      { id: "inv-1", label: "Inverted", expiresAt: "2026-06-25T00:00:00Z", warnDays: 14, criticalDays: 40 },
      { now }
    );
    expect(invertedThresholds.urgency).toBe("critical");

    const nanFallback = evaluateExpiryItem(
      { id: "nan-1", label: "NaN Threshold", expiresAt: "2026-07-25T00:00:00Z", warnDays: Number.NaN },
      { now, warnDays: 45, criticalDays: 5 }
    );
    expect(nanFallback.urgency).toBe("warning");

    const exactNow = evaluateExpiryItem(
      { id: "exact-1", label: "Exact Now", expiresAt: now, progressPct: 150 },
      { now }
    );
    expect(exactNow.status).toBe("EXPIRED");
    expect(exactNow.daysLeft).toBe(0);
    expect(exactNow.progressPct).toBe(100);

    const dueToday = evaluateExpiryItem(
      { id: "today-1", label: "Due Today", expiresAt: "2026-06-15T12:00:00Z", progressPct: -25 },
      { now }
    );
    expect(dueToday.status).toBe("EXPIRING");
    expect(dueToday.urgency).toBe("critical");
    expect(dueToday.daysLeft).toBe(0);
    expect(dueToday.progressPct).toBe(0);
  });
});
