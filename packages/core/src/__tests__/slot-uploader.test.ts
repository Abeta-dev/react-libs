import { describe, it, expect, vi } from "vitest";
import {
  isUploadSlotError,
  parseS3XmlError,
  uploadBlobToSlot,
  UploadSlotError,
  type UploadXhrLike,
  type UploadXhrProgressEventLike,
} from "../utils";

class MockUploadXhr implements UploadXhrLike {
  method = "";
  url = "";
  headers = new Map<string, string>();
  sentBody: Document | XMLHttpRequestBodyInit | null | undefined = undefined;
  aborted = false;
  status = 200;
  statusText = "OK";
  responseText = "";
  responseHeaders = new Map<string, string>();
  upload = {
    onprogress: null as ((event: UploadXhrProgressEventLike) => void) | null,
  };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  ontimeout: (() => void) | null = null;
  onSend?: (xhr: MockUploadXhr) => void;

  open(method: string, url: string): void {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name: string, value: string): void {
    this.headers.set(name, value);
  }

  getResponseHeader(name: string): string | null {
    return this.responseHeaders.get(name.toLowerCase()) ?? null;
  }

  send(body?: Document | XMLHttpRequestBodyInit | null): void {
    this.sentBody = body;
    this.onSend?.(this);
  }

  abort(): void {
    this.aborted = true;
    this.onabort?.();
  }
}

describe("uploadBlobToSlot, UploadSlotError & parseS3XmlError", () => {
  it("uploads directly via presigned R2/S3 PUT with signed headers and returns ETag/Location", async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const progress: Array<[number, number]> = [];
    const fetchImpl: typeof fetch = vi.fn(async (input, init) => {
      calls.push({ url: String(input), init });
      return new Response(null, {
        status: 200,
        headers: { ETag: '"abc123"', Location: "https://cdn.example.com/obj/1" },
      });
    });

    const blob = new Blob(["hello-r2"], { type: "image/png" });
    const result = await uploadBlobToSlot(
      {
        method: "PUT",
        url: "https://storage.example.com/bucket/avatar.png?sig=ok",
        headers: { "Content-Type": "image/png", "x-amz-acl": "private" },
      },
      blob,
      {
        fetchImpl,
        onProgress: (loaded, total) => progress.push([loaded, total]),
      }
    );

    expect(result.status).toBe(200);
    expect(result.etag).toBe('"abc123"');
    expect(result.location).toBe("https://cdn.example.com/obj/1");
    expect(result.response).toBeInstanceOf(Response);
    expect(calls[0]?.init?.method).toBe("PUT");
    expect(calls[0]?.init?.body).toBe(blob);
    expect(calls[0]?.init?.headers).toEqual({
      "Content-Type": "image/png",
      "x-amz-acl": "private",
    });
    expect(progress).toEqual([
      [0, blob.size],
      [blob.size, blob.size],
    ]);
  });

  it("uploads via S3/MinIO POST multipart appending ALL policy fields strictly BEFORE the file field", async () => {
    let capturedForm: FormData | null = null;
    const fetchImpl: typeof fetch = vi.fn(async (_input, init) => {
      capturedForm = init?.body as FormData;
      return new Response(null, { status: 204, headers: { ETag: '"post-etag"' } });
    });

    const blob = new Blob(["binary-content"], { type: "image/webp" });
    const result = await uploadBlobToSlot(
      {
        method: "POST",
        url: "http://localhost:9000/uploads",
        fields: {
          key: "uploads/u1/photo.webp",
          "Content-Type": "image/webp",
          policy: "eyJleHBpcmF0aW9uIjoiMjAyNi0xMi0zMVQwMDowMDowMFoifQ==",
          "x-amz-signature": "sig-value",
        },
      },
      blob,
      { fetchImpl, filename: "photo.webp" }
    );

    expect(result.status).toBe(204);
    expect(result.etag).toBe('"post-etag"');
    expect(capturedForm).toBeInstanceOf(FormData);

    const entries = Array.from(capturedForm!.entries());
    const keys = entries.map(([k]) => k);
    expect(keys).toEqual(["key", "Content-Type", "policy", "x-amz-signature", "file"]);
    expect(keys.at(-1)).toBe("file");
    const fileValue = entries.at(-1)?.[1] as File;
    expect(fileValue.name).toBe("photo.webp");

    let customForm: FormData | null = null;
    await uploadBlobToSlot(
      {
        method: "POST",
        url: "https://s3.example.com/bucket",
        fields: { key: "k1", policy: "p1" },
        fileFieldName: "payload",
      },
      blob,
      {
        fetchImpl: async (_u, init) => {
          customForm = init?.body as FormData;
          return new Response(null, { status: 201 });
        },
      }
    );
    expect(Array.from(customForm!.keys())).toEqual(["key", "policy", "payload"]);
  });

  it("parses S3 XML errors safely (EntityTooLarge, AccessDenied, CDATA, entities) and classifies 413", async () => {
    expect(
      parseS3XmlError(
        `<?xml version="1.0"?><Error><Code>EntityTooLarge</Code><Message>Your upload exceeds &lt;10MB&gt; &amp; limit</Message></Error>`
      )
    ).toEqual({
      code: "EntityTooLarge",
      message: "Your upload exceeds <10MB> & limit",
    });

    expect(parseS3XmlError(`<Error><Code>InvalidPolicy</Code><Message>&amp;lt;safe&amp;gt;</Message></Error>`)).toEqual({
      code: "InvalidPolicy",
      message: "&lt;safe&gt;",
    });

    expect(parseS3XmlError(`<Error><Code><![CDATA[AccessDenied]]></Code><Message><![CDATA[Denied]]></Message></Error>`)).toEqual({
      code: "AccessDenied",
      message: "Denied",
    });
    expect(parseS3XmlError("")).toEqual({});

    const blob = new Blob(["oversized"]);
    const slot = {
      method: "POST" as const,
      url: "https://s3.example.com/bucket",
      fields: { key: "k" },
    };

    try {
      await uploadBlobToSlot(slot, blob, {
        fetchImpl: async () =>
          new Response(
            `<Error><Code>EntityTooLarge</Code><Message>Proposed upload exceeds max size</Message></Error>`,
            { status: 400 }
          ),
      });
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(UploadSlotError);
      expect(isUploadSlotError(err)).toBe(true);
      const upErr = err as UploadSlotError;
      expect(upErr.code).toBe("entity_too_large");
      expect(upErr.status).toBe(400);
      expect(upErr.s3Code).toBe("EntityTooLarge");
      expect(upErr.message).toBe("Proposed upload exceeds max size");
    }

    await expect(
      uploadBlobToSlot(
        { method: "PUT", url: "https://r2.example.com/object" },
        blob,
        { fetchImpl: async () => new Response("Too Large", { status: 413 }) }
      )
    ).rejects.toMatchObject({ code: "entity_too_large", status: 413 });

    await expect(
      uploadBlobToSlot(slot, blob, {
        fetchImpl: async () =>
          new Response(`<Error><Code>AccessDenied</Code><Message>Signature expired</Message></Error>`, {
            status: 403,
          }),
      })
    ).rejects.toMatchObject({
      code: "http_error",
      status: 403,
      s3Code: "AccessDenied",
      message: "Signature expired",
    });
  });

  it("streams byte progress and handles aborts/errors cleanly via injectable XHR", async () => {
    const events: Array<[number, number]> = [];
    const blob = new Blob(["0123456789"]);
    const xhr = new MockUploadXhr();
    xhr.responseHeaders.set("etag", '"xhr-etag"');
    xhr.onSend = (instance) => {
      instance.upload.onprogress?.({ loaded: 4, total: 10, lengthComputable: true });
      instance.upload.onprogress?.({ loaded: 10, total: 0, lengthComputable: false });
      instance.status = 200;
      instance.onload?.();
    };

    const res = await uploadBlobToSlot(
      {
        method: "PUT",
        url: "https://r2.example.com/video.mp4",
        headers: { "Content-Type": "video/mp4" },
      },
      blob,
      {
        createXhr: () => xhr,
        onProgress: (loaded, total) => events.push([loaded, total]),
      }
    );

    expect(res.status).toBe(200);
    expect(res.etag).toBe('"xhr-etag"');
    expect(xhr.headers.get("Content-Type")).toBe("video/mp4");
    expect(events).toEqual([
      [4, 10],
      [10, 10],
    ]);

    const ac = new AbortController();
    const abortXhr = new MockUploadXhr();
    const pendingAbort = uploadBlobToSlot(
      { method: "PUT", url: "https://r2.example.com/cancel.bin" },
      blob,
      { createXhr: () => abortXhr, signal: ac.signal }
    );
    ac.abort();
    await expect(pendingAbort).rejects.toMatchObject({ code: "aborted", status: 0 });
    expect(abortXhr.aborted).toBe(true);

    const errXhr = new MockUploadXhr();
    errXhr.onSend = (instance) => {
      instance.status = 400;
      instance.responseText = "<Error><Code>EntityTooLarge</Code><Message>Too big</Message></Error>";
      instance.onload?.();
    };
    await expect(
      uploadBlobToSlot(
        { method: "POST", url: "https://s3.example.com/bucket", fields: { key: "x" } },
        blob,
        { createXhr: () => errXhr }
      )
    ).rejects.toMatchObject({ code: "entity_too_large", status: 400, s3Code: "EntityTooLarge" });

    const netXhr = new MockUploadXhr();
    netXhr.onSend = (instance) => instance.onerror?.();
    await expect(
      uploadBlobToSlot({ method: "PUT", url: "https://r2.example.com/net.bin" }, blob, {
        createXhr: () => netXhr,
      })
    ).rejects.toMatchObject({ code: "network", status: 0 });

    const syncThrowXhr = new MockUploadXhr();
    syncThrowXhr.onSend = () => {
      throw new Error("sync send boom");
    };
    await expect(
      uploadBlobToSlot({ method: "PUT", url: "https://r2.example.com/boom.bin" }, blob, {
        createXhr: () => syncThrowXhr,
      })
    ).rejects.toMatchObject({ code: "network", status: 0, message: "sync send boom" });
  });

  it("rejects unsafe URLs, disallowed hosts, malformed slots, aborts, network errors, and preserves cross-realm brand", async () => {
    const blob = new Blob(["x"]);
    const fetchSpy = vi.fn();

    const unsafeUrls = [
      "javascript:alert(1)",
      "data:text/plain,hello",
      "file:///etc/passwd",
      "blob:https://example.com/1",
      "//evil.example/upload",
      "/relative/upload",
      "https://user:pass@storage.example.com/upload",
      "https://storage.example.com/\r\nInjected: 1",
    ];
    for (const url of unsafeUrls) {
      await expect(
        uploadBlobToSlot({ method: "PUT", url }, blob, { fetchImpl: fetchSpy })
      ).rejects.toMatchObject({ code: "invalid_slot", status: 0 });
    }
    expect(fetchSpy).not.toHaveBeenCalled();

    await expect(
      uploadBlobToSlot(
        { method: "PUT", url: "https://untrusted.example.com/obj" },
        blob,
        { fetchImpl: fetchSpy, allowedHosts: ["storage.example.com"] }
      )
    ).rejects.toMatchObject({ code: "invalid_slot" });

    await expect(
      uploadBlobToSlot(
        { method: "POST", url: "https://s3.example.com/b", fields: { file: "spoofed" } },
        blob,
        { fetchImpl: fetchSpy }
      )
    ).rejects.toMatchObject({ code: "invalid_slot" });

    await expect(
      uploadBlobToSlot(
        { method: "POST", url: "https://s3.example.com/b", fields: { key: "k" }, fileFieldName: "   " },
        blob,
        { fetchImpl: fetchSpy }
      )
    ).rejects.toMatchObject({ code: "invalid_slot" });

    const ac = new AbortController();
    ac.abort();
    await expect(
      uploadBlobToSlot({ method: "PUT", url: "https://r2.example.com/a" }, blob, {
        fetchImpl: fetchSpy,
        signal: ac.signal,
      })
    ).rejects.toMatchObject({ code: "aborted", status: 0 });
    expect(fetchSpy).not.toHaveBeenCalled();

    await expect(
      uploadBlobToSlot({ method: "PUT", url: "https://r2.example.com/a" }, blob, {
        fetchImpl: async () => {
          throw new TypeError("DNS lookup failed");
        },
      })
    ).rejects.toMatchObject({ code: "network", status: 0, message: "DNS lookup failed" });

    const crossRealmErr = Object.assign(new Error("cross"), {
      [Symbol.for("@abeta.dev/core/UploadSlotError")]: true,
      code: "entity_too_large",
      status: 413,
    });
    expect(isUploadSlotError(crossRealmErr)).toBe(true);
    expect(crossRealmErr instanceof UploadSlotError).toBe(true);

    class CustomUploadSubError extends UploadSlotError {}
    expect(new UploadSlotError({ status: 400, code: "http_error", message: "x" }) instanceof CustomUploadSubError).toBe(false);
    expect(new CustomUploadSubError({ status: 400, code: "http_error", message: "x" }) instanceof CustomUploadSubError).toBe(true);
  });

  it("enforces credentials omit, redirect error, ambient-auth header rejection, monotonic XHR progress, timeoutMs, XML tag scanning, and secret redaction", async () => {
    const blob = new Blob(["0123456789"]);
    let capturedInit: RequestInit | undefined;
    await uploadBlobToSlot(
      { method: "PUT", url: "https://r2.example.com/obj?X-Amz-Signature=secret" },
      blob,
      {
        fetchImpl: async (_u, init) => {
          capturedInit = init;
          return new Response(null, { status: 200 });
        },
      }
    );
    expect(capturedInit?.credentials).toBe("omit");
    expect(capturedInit?.redirect).toBe("error");

    // Reject ambient app credentials & CRLF headers on presigned PUT slots
    const forbiddenHeaders = [
      { Authorization: "Bearer app-jwt-secret" },
      { Authorization: "Basic dXNlcjpwYXNz" },
      { Cookie: "session=secret" },
      { "Proxy-Authorization": "Basic abc" },
      { "X-Evil": "val\r\nInjected: 1" },
    ];
    for (const headers of forbiddenHeaders) {
      await expect(
        uploadBlobToSlot({ method: "PUT", url: "https://r2.example.com/obj", headers }, blob, {
          fetchImpl: vi.fn(),
        })
      ).rejects.toMatchObject({ code: "invalid_slot", status: 0 });
    }

    // XHR enforces withCredentials = false, monotonic progress, and cleans up abort listener on sync throw
    const events: Array<[number, number]> = [];
    const monoXhr = new MockUploadXhr() as MockUploadXhr & { withCredentials?: boolean };
    monoXhr.withCredentials = true;
    monoXhr.onSend = (instance) => {
      instance.upload.onprogress?.({ loaded: 6, total: 10, lengthComputable: true });
      instance.upload.onprogress?.({ loaded: 3, total: 10, lengthComputable: true }); // regression clamped
      instance.status = 200;
      instance.onload?.();
      instance.upload.onprogress?.({ loaded: 10, total: 10, lengthComputable: true }); // post-settle ignored
    };
    await uploadBlobToSlot({ method: "PUT", url: "https://r2.example.com/mono" }, blob, {
      createXhr: () => monoXhr,
      onProgress: (l, t) => events.push([l, t]),
    });
    expect(monoXhr.withCredentials).toBe(false);
    expect(events).toEqual([
      [6, 10],
      [6, 10],
    ]);

    // Timeout aborts hanging fetch upload cleanly with code: "timeout", status: 408
    await expect(
      uploadBlobToSlot({ method: "PUT", url: "https://r2.example.com/slow" }, blob, {
        timeoutMs: 20,
        fetchImpl: (_u, init) =>
          new Promise((_res, rej) => {
            init?.signal?.addEventListener("abort", () => rej(init.signal?.reason));
          }),
      })
    ).rejects.toMatchObject({ code: "timeout", status: 408 });

    // XML parser skips prefix-matching tags and self-closing tags
    expect(
      parseS3XmlError(`<Error><CodeBar>ignore</CodeBar><Code /><Code>AccessDenied</Code><Message>No</Message></Error>`)
    ).toEqual({ code: "AccessDenied", message: "No" });

    // Network errors redact presigned query signatures
    try {
      await uploadBlobToSlot(
        { method: "PUT", url: "https://r2.example.com/obj?X-Amz-Signature=supersecret&part=1" },
        blob,
        {
          fetchImpl: async () => {
            throw new TypeError("PUT https://r2.example.com/obj?X-Amz-Signature=supersecret&part=1 failed");
          },
        }
      );
      expect.unreachable("should have thrown");
    } catch (err) {
      expect((err as Error).message).not.toContain("supersecret");
      expect((err as Error).message).toContain("part=1");
    }
  });
});
