import { describe, it, expect } from "vitest";
import {
  decodeJwtPayload,
  getTokenSecondsRemaining,
  isTokenExpired,
} from "../jwt";
import { createPermissionEvaluator } from "../permissions";

function makeJwt(payload: Record<string, unknown>): string {
  const encode = (obj: Record<string, unknown>) => {
    const json = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(json);
    const binary = Array.from(bytes, (b) => String.fromCharCode(b)).join("");
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replaceAll("=", "");
  };
  const header = encode({ alg: "HS256", typ: "JWT" });
  const body = encode(payload);
  return `${header}.${body}.signature`;
}

describe("JWT utilities", () => {
  it("decodes Base64URL payloads including UTF-8 characters", () => {
    const token = makeJwt({
      sub: "user_42",
      tenantId: "tenant_1",
      role: "admin",
      name: "José García — Ω",
      exp: 1_800_000_000,
    });

    const decoded = decodeJwtPayload<{
      sub: string;
      tenantId: string;
      role: string;
      name: string;
      exp: number;
    }>(token);

    expect(decoded).toEqual({
      sub: "user_42",
      tenantId: "tenant_1",
      role: "admin",
      name: "José García — Ω",
      exp: 1_800_000_000,
    });
  });

  it("returns null for malformed tokens or non-object payloads", () => {
    expect(decodeJwtPayload("")).toBeNull();
    expect(decodeJwtPayload("not-a-jwt")).toBeNull();
    expect(decodeJwtPayload("header.!!!invalid!!!.sig")).toBeNull();

    const arrayPayload = btoa(JSON.stringify(["a", "b"])).replaceAll("=", "");
    expect(decodeJwtPayload(`hdr.${arrayPayload}.sig`)).toBeNull();
  });

  it("evaluates token expiration with optional clock skew and remaining seconds", () => {
    const nowMs = 1_700_000_000_000;
    const nowSec = nowMs / 1000;

    const validToken = makeJwt({ sub: "u1", exp: nowSec + 120 });
    const nearExpiryToken = makeJwt({ sub: "u1", exp: nowSec + 20 });
    const expiredToken = makeJwt({ sub: "u1", exp: nowSec - 5 });
    const noExpToken = makeJwt({ sub: "u1" });

    expect(getTokenSecondsRemaining(validToken, nowMs)).toBe(120);
    expect(getTokenSecondsRemaining(expiredToken, nowMs)).toBe(0);
    expect(getTokenSecondsRemaining(noExpToken, nowMs)).toBe(0);
    expect(getTokenSecondsRemaining("bad.token", nowMs)).toBe(0);

    expect(isTokenExpired(validToken, 0, nowMs)).toBe(false);
    expect(isTokenExpired(nearExpiryToken, 0, nowMs)).toBe(false);
    expect(isTokenExpired(nearExpiryToken, 30, nowMs)).toBe(true);
    expect(isTokenExpired(expiredToken, 0, nowMs)).toBe(true);
    expect(isTokenExpired(noExpToken, 0, nowMs)).toBe(true);
  });
});

describe("createPermissionEvaluator", () => {
  it("evaluates role grants, wildcard *, and prefix:* patterns", () => {
    const rolePermissions = {
      viewer: ["documents:read"],
      editor: ["documents:*", "comments:write"],
      owner: ["*"],
    };

    const editor = createPermissionEvaluator({
      roles: ["editor"],
      rolePermissions,
    });

    expect(editor.hasRole("editor")).toBe(true);
    expect(editor.hasRole("owner")).toBe(false);
    expect(editor.can("documents:read")).toBe(true);
    expect(editor.can("documents:delete")).toBe(true);
    expect(editor.can("comments:write")).toBe(true);
    expect(editor.can("billing:manage")).toBe(false);
    expect(editor.canAny(["billing:manage", "documents:read"])).toBe(true);
    expect(editor.canAll(["documents:read", "comments:write"])).toBe(true);
    expect(editor.canAll(["documents:read", "billing:manage"])).toBe(false);

    const owner = createPermissionEvaluator({
      roles: ["owner"],
      rolePermissions,
    });
    expect(owner.can("anything:at_all")).toBe(true);
  });

  it("applies explicit allow and deny overrides with deny precedence", () => {
    const evaluator = createPermissionEvaluator({
      roles: ["editor"],
      rolePermissions: {
        editor: ["documents:*", "exports:run"],
      },
      allow: ["billing:read"],
      deny: ["documents:delete", "billing:read"],
    });

    expect(evaluator.can("documents:read")).toBe(true);
    expect(evaluator.can("documents:delete")).toBe(false);
    expect(evaluator.can("billing:read")).toBe(false);
    expect(evaluator.can("exports:run")).toBe(true);
    expect(evaluator.getGrantedPermissions()).not.toContain("billing:read");
  });

  it("checks plan feature flags from either string arrays or boolean maps", () => {
    const arrayFeatures = createPermissionEvaluator({
      features: ["sso", "audit_logs"],
    });
    expect(arrayFeatures.hasFeature("sso")).toBe(true);
    expect(arrayFeatures.hasFeature("custom_domain")).toBe(false);

    const mapFeatures = createPermissionEvaluator({
      features: { sso: true, webhooks: false },
    });
    expect(mapFeatures.hasFeature("sso")).toBe(true);
    expect(mapFeatures.hasFeature("webhooks")).toBe(false);
  });
});
