import { describe, it, expect } from "vitest";
import {
  isFeatureEnabled,
  normalizeFeatureFlagMap,
  type FeatureFlagDecision,
  type FeatureFlagMap,
} from "../feature-flags";
import {
  isImpersonationExpired,
  parseImpersonationClaim,
  type ImpersonationClaim,
} from "../impersonation";

describe("Feature flag core utilities", () => {
  it("normalizes boolean maps, FeatureFlagDecision maps, and decision arrays", () => {
    const mixedMap: FeatureFlagMap = {
      billing_v2: true,
      legacy_exports: false,
      smart_routing: {
        key: "smart_routing",
        enabled: true,
        source: "remote",
        rolloutPct: 50,
      },
      beta_reports: {
        key: "beta_reports",
        enabled: false,
        source: "override",
      },
    };

    expect(normalizeFeatureFlagMap(mixedMap)).toEqual({
      billing_v2: true,
      legacy_exports: false,
      smart_routing: true,
      beta_reports: false,
    });

    const decisions: FeatureFlagDecision[] = [
      { key: "sso_enforcement", enabled: true, source: "plan" },
      { key: "webhooks_v2", enabled: false, rolloutPct: 0 },
    ];
    expect(normalizeFeatureFlagMap(decisions)).toEqual({
      sso_enforcement: true,
      webhooks_v2: false,
    });
  });

  it("handles nullish inputs and blocks prototype-pollution keys", () => {
    expect(normalizeFeatureFlagMap(null)).toEqual({});
    expect(normalizeFeatureFlagMap(undefined)).toEqual({});

    const malicious = JSON.parse(
      '{"__proto__":true,"constructor":true,"prototype":true,"valid_flag":true,"":true}'
    ) as FeatureFlagMap;

    const normalized = normalizeFeatureFlagMap(malicious);
    expect(normalized).toEqual({ valid_flag: true });
    expect(Object.prototype.hasOwnProperty.call(normalized, "__proto__")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(normalized, "constructor")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(normalized, "prototype")).toBe(false);

    expect(isFeatureEnabled(malicious, "toString")).toBe(false);
    expect(isFeatureEnabled(malicious, "__proto__", false)).toBe(false);
    expect(isFeatureEnabled(malicious, "constructor", false)).toBe(false);
    expect(isFeatureEnabled(malicious, "valid_flag")).toBe(true);
  });

  it("evaluates isFeatureEnabled with fail-closed default and explicit fallback", () => {
    const flags: FeatureFlagMap = {
      dark_theme: true,
      audit_export: false,
      bulk_sync: { key: "bulk_sync", enabled: true, source: "static" },
      disabled_obj: { key: "disabled_obj", enabled: false },
    };

    expect(isFeatureEnabled(flags, "dark_theme")).toBe(true);
    expect(isFeatureEnabled(flags, "audit_export")).toBe(false);
    expect(isFeatureEnabled(flags, "audit_export", true)).toBe(false);
    expect(isFeatureEnabled(flags, "bulk_sync")).toBe(true);
    expect(isFeatureEnabled(flags, "disabled_obj", true)).toBe(false);
    expect(isFeatureEnabled(flags, "missing_flag")).toBe(false);
    expect(isFeatureEnabled(flags, "missing_flag", true)).toBe(true);
    expect(isFeatureEnabled(null, "dark_theme")).toBe(false);
    expect(isFeatureEnabled(undefined, "dark_theme", true)).toBe(true);
    expect(isFeatureEnabled(flags, "", true)).toBe(true);
  });
});

describe("RFC 8693 impersonation claim utilities", () => {
  it("parses valid RFC 8693 act claim and defaults mode fail-closed to read_only", () => {
    const claim = parseImpersonationClaim({
      sub: "usr_target_99",
      exp: 1_800_000_000,
      act: {
        sub: "ops_actor_1",
        email: "ops@example.com",
        reason: "Support ticket #4812",
      },
    });

    expect(claim).toEqual({
      actorId: "ops_actor_1",
      actorEmail: "ops@example.com",
      subjectId: "usr_target_99",
      mode: "read_only",
      reason: "Support ticket #4812",
      expiresAt: 1_800_000_000_000,
    });
  });

  it("only enables full mode when explicitly 'full' and fails closed on unknown modes", () => {
    const fullClaim = parseImpersonationClaim({
      sub: "usr_target_1",
      act: { sub: "ops_1", mode: "full" },
    });
    expect(fullClaim?.mode).toBe("full");

    for (const untrustedMode of ["FULL", "admin", "write", "read_only", "", null, 123, true]) {
      const parsed = parseImpersonationClaim({
        sub: "usr_target_1",
        act: { sub: "ops_1", mode: untrustedMode },
      });
      expect(parsed?.mode).toBe("read_only");
    }
  });

  it("caps expiresAt at the tighter of act.exp and outer JWT exp", () => {
    const tighterAct = parseImpersonationClaim({
      sub: "usr_1",
      exp: 1_800_003_600,
      act: { sub: "ops_1", exp: 1_800_000_900 },
    });
    expect(tighterAct?.expiresAt).toBe(1_800_000_900_000);

    const tighterOuter = parseImpersonationClaim({
      sub: "usr_1",
      exp: 1_800_000_600,
      act: { sub: "ops_1", exp: 1_800_003_600 },
    });
    expect(tighterOuter?.expiresAt).toBe(1_800_000_600_000);

    const msExp = parseImpersonationClaim({
      sub: "usr_1",
      act: { sub: "ops_1", expiresAt: 1_800_001_000_000 },
    });
    expect(msExp?.expiresAt).toBe(1_800_001_000_000);
  });

  it("returns null for payloads missing act, actorId, or subjectId", () => {
    expect(parseImpersonationClaim(null)).toBeNull();
    expect(parseImpersonationClaim(undefined)).toBeNull();
    expect(parseImpersonationClaim({ sub: "usr_1" })).toBeNull();
    expect(parseImpersonationClaim({ sub: "usr_1", act: null })).toBeNull();
    expect(parseImpersonationClaim({ sub: "usr_1", act: ["bad"] })).toBeNull();
    expect(parseImpersonationClaim({ sub: "usr_1", act: { sub: "   " } })).toBeNull();
    expect(parseImpersonationClaim({ sub: "", act: { sub: "ops_1" } })).toBeNull();
  });

  it("evaluates isImpersonationExpired deterministically", () => {
    const nowMs = 1_750_000_000_000;
    const active: ImpersonationClaim = {
      actorId: "ops_1",
      subjectId: "usr_1",
      mode: "read_only",
      expiresAt: nowMs + 60_000,
    };
    const exactBoundary: ImpersonationClaim = {
      ...active,
      expiresAt: nowMs,
    };
    const expired: ImpersonationClaim = {
      ...active,
      expiresAt: nowMs - 1,
    };
    const noExpiry: ImpersonationClaim = {
      actorId: "ops_1",
      subjectId: "usr_1",
      mode: "read_only",
    };
    const malformedExpiry: ImpersonationClaim = {
      ...active,
      expiresAt: Number.NaN,
    };

    expect(isImpersonationExpired(null, nowMs)).toBe(true);
    expect(isImpersonationExpired(undefined, nowMs)).toBe(true);
    expect(isImpersonationExpired(active, nowMs)).toBe(false);
    expect(isImpersonationExpired(exactBoundary, nowMs)).toBe(true);
    expect(isImpersonationExpired(expired, nowMs)).toBe(true);
    expect(isImpersonationExpired(noExpiry, nowMs)).toBe(false);
    expect(isImpersonationExpired(malformedExpiry, nowMs)).toBe(true);
  });
});
