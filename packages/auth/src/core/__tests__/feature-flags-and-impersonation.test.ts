import { describe, it, expect } from "vitest";
import {
  isFeatureEnabled,
  normalizeFeatureFlagMap,
  type FeatureFlagDecision,
  type FeatureFlagMap,
} from "../feature-flags";
import {
  IMPERSONATION_ERROR_CODES,
  IMPERSONATION_HEADERS,
  getImpersonationRemainingMs,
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

  it("maintains wire parity with go-libs/impersonation: RFC 3339 expires_at, session_id, tenant_id, headers & error codes", () => {
    const rfc3339Exp = "2026-12-18T12:30:00Z";
    const expectedMs = Date.parse(rfc3339Exp);

    const claim = parseImpersonationClaim({
      sub: "usr_target_77",
      exp: Math.floor(expectedMs / 1000) + 3600,
      act: {
        sub: "ops_go_1",
        email: "ops@abeta.dev",
        session_id: "imp_sess_987",
        tenant_id: "tnt_abeta_01",
        mode: "read_only",
        reason: "Go BFF ticket #74",
        expires_at: rfc3339Exp,
      },
    });

    expect(claim).toEqual({
      sessionId: "imp_sess_987",
      actorId: "ops_go_1",
      actorEmail: "ops@abeta.dev",
      subjectId: "usr_target_77",
      tenantId: "tnt_abeta_01",
      mode: "read_only",
      reason: "Go BFF ticket #74",
      expiresAt: expectedMs,
    });
    expect(isImpersonationExpired(claim, expectedMs - 1_000)).toBe(false);
    expect(isImpersonationExpired(claim, expectedMs)).toBe(true);
    expect(getImpersonationRemainingMs(claim, expectedMs - 5_000)).toBe(5_000);

    // Offset RFC 3339 timestamps (+05:30) and invalid non-RFC3339 strings
    const offsetClaim = parseImpersonationClaim({
      sub: "usr_2",
      tenant_id: "tnt_outer_02",
      act: {
        sub: "ops_2",
        expires_at: "2026-12-18T18:00:00+05:30",
      },
    });
    expect(offsetClaim?.expiresAt).toBe(expectedMs);
    expect(offsetClaim?.tenantId).toBe("tnt_outer_02");

    const badExpClaim = parseImpersonationClaim({
      sub: "usr_3",
      act: { sub: "ops_3", expires_at: "1" },
    });
    expect(badExpClaim?.expiresAt).toBeUndefined();

    // Canonical Go wire constants
    expect(IMPERSONATION_HEADERS).toEqual({
      active: "X-Impersonation-Active",
      mode: "X-Impersonation-Mode",
    });
    expect(IMPERSONATION_ERROR_CODES).toEqual({
      expired: "IMPERSONATION_EXPIRED",
      blocked: "IMPERSONATION_BLOCKED",
    });
  });

  it("does not multiply pre-2001 ms timestamps (>= 1e10) by 1000 and fails closed on non-finite or <= 0 expiries", () => {
    const nowMs = Date.parse("2026-12-24T00:00:00Z");

    // Pre-2001 ms timestamps (e.g. 1980-01-01 = 315_532_800_000) must stay ms and evaluate as expired
    const exp1980Ms = Date.parse("1980-01-01T00:00:00Z");
    expect(exp1980Ms).toBe(315_532_800_000);
    const parsed1980 = parseImpersonationClaim({
      sub: "usr_1980",
      act: { sub: "ops_1980", expires_at: "1980-01-01T00:00:00Z" },
    });
    expect(parsed1980?.expiresAt).toBe(exp1980Ms);
    expect(isImpersonationExpired(parsed1980, nowMs)).toBe(true);
    expect(getImpersonationRemainingMs(parsed1980, nowMs)).toBe(0);

    // Direct numeric ms >= 1e10 (April 1970 onward) is preserved as ms, never multiplied into year 11969
    const directPre2001: ImpersonationClaim = {
      actorId: "ops_1",
      subjectId: "usr_1",
      mode: "read_only",
      expiresAt: exp1980Ms,
    };
    expect(isImpersonationExpired(directPre2001, nowMs)).toBe(true);
    expect(getImpersonationRemainingMs(directPre2001, nowMs)).toBe(0);

    const cutoffBoundaryMs: ImpersonationClaim = {
      actorId: "ops_1",
      subjectId: "usr_1",
      mode: "read_only",
      expiresAt: 10_000_000_000,
    };
    expect(isImpersonationExpired(cutoffBoundaryMs, nowMs)).toBe(true);
    expect(getImpersonationRemainingMs(cutoffBoundaryMs, nowMs)).toBe(0);

    // Unix seconds < 1e10 (valid through year 2286) still convert to ms
    const futureSecondsClaim = parseImpersonationClaim({
      sub: "usr_2286",
      act: { sub: "ops_2286", exp: 9_999_999_999 },
    });
    expect(futureSecondsClaim?.expiresAt).toBe(9_999_999_999_000);
    expect(isImpersonationExpired(futureSecondsClaim, nowMs)).toBe(false);

    // Non-finite (NaN / Infinity) and <= 0 timestamps fail closed even against negative nowMs
    for (const badExpiry of [0, -1, -50_000, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const claim: ImpersonationClaim = {
        actorId: "ops_bad",
        subjectId: "usr_bad",
        mode: "read_only",
        expiresAt: badExpiry,
      };
      expect(isImpersonationExpired(claim, nowMs)).toBe(true);
      expect(isImpersonationExpired(claim, -100_000)).toBe(true);
      expect(getImpersonationRemainingMs(claim, nowMs)).toBe(0);
      expect(getImpersonationRemainingMs(claim, -100_000)).toBe(0);
    }

    const zeroExpClaim = parseImpersonationClaim({
      sub: "usr_zero",
      act: { sub: "ops_zero", exp: 0 },
    });
    expect(zeroExpClaim?.expiresAt).toBe(0);
    expect(isImpersonationExpired(zeroExpClaim, nowMs)).toBe(true);

    // Idempotency guard: 1970 timestamps whose ms value is < 1e10 MUST clamp to 0 so
    // calling toEpochMs(claim.expiresAt) a second time never re-scales them into years 2027-2286
    const march1970Claim = parseImpersonationClaim({
      sub: "usr_1970_rfc",
      act: { sub: "ops_1970_rfc", expires_at: "1970-03-01T00:00:00Z" },
    });
    expect(march1970Claim?.expiresAt).toBe(0);
    expect(isImpersonationExpired(march1970Claim, nowMs)).toBe(true);
    expect(getImpersonationRemainingMs(march1970Claim, nowMs)).toBe(0);

    const feb1970SecondsClaim = parseImpersonationClaim({
      sub: "usr_1970_sec",
      act: { sub: "ops_1970_sec", exp: 5_000_000 },
    });
    expect(feb1970SecondsClaim?.expiresAt).toBe(0);
    expect(isImpersonationExpired(feb1970SecondsClaim, nowMs)).toBe(true);
    expect(getImpersonationRemainingMs(feb1970SecondsClaim, nowMs)).toBe(0);

    const preCutoffSecondsClaim = parseImpersonationClaim({
      sub: "usr_1970_pre_cutoff",
      act: { sub: "ops_1970_pre_cutoff", exp: 9_999_999 },
    });
    expect(preCutoffSecondsClaim?.expiresAt).toBe(0);
    expect(isImpersonationExpired(preCutoffSecondsClaim, nowMs)).toBe(true);
    expect(getImpersonationRemainingMs(preCutoffSecondsClaim, nowMs)).toBe(0);
  });
});
