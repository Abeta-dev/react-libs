// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createOAuthStateStore, createSessionHint } from "../index";

describe("SSR / Node.js purity for createOAuthStateStore and createSessionHint", () => {
  it("runs cleanly with typeof window === 'undefined' and zero React runtime", () => {
    expect(typeof window).toBe("undefined");

    const oauthStore = createOAuthStateStore<{ returnTo: string }>();
    const nonce = oauthStore.issue({ returnTo: "/dashboard" });
    expect(nonce).toMatch(/^[0-9a-f]{64}$/);
    expect(oauthStore.consume(nonce)).toEqual({
      valid: true,
      payload: { returnTo: "/dashboard" },
    });
    expect(oauthStore.consume(nonce)).toEqual({ valid: false, reason: "missing" });
    oauthStore.clear();

    const hint = createSessionHint();
    const transitions: Array<{ signedIn: boolean; source: string }> = [];
    const crossTabOnlyTransitions: boolean[] = [];
    const unsub = hint.subscribe((signedIn, meta) =>
      transitions.push({ signedIn, source: meta.source })
    );
    const unsubCross = hint.subscribe((signedIn) => crossTabOnlyTransitions.push(signedIn), {
      crossTabOnly: true,
    });
    expect(hint.isLikelySignedIn()).toBe(false);
    hint.markSignedIn();
    expect(hint.isLikelySignedIn()).toBe(true);
    hint.clear();
    expect(hint.isLikelySignedIn()).toBe(false);
    expect(transitions).toEqual([
      { signedIn: true, source: "local" },
      { signedIn: false, source: "local" },
    ]);
    expect(crossTabOnlyTransitions).toEqual([]);
    unsub();
    unsubCross();
  });
});
