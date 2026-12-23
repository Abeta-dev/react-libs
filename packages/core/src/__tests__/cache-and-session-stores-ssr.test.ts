// @vitest-environment node
import { describe, it, expect } from "vitest";
import * as coreRoot from "../index";
import * as coreUtils from "../utils";
import * as uiUtils from "../../../ui/src/utils";

describe("SSR / Node.js safety and facade re-exports for live cache and session stores", () => {
  it("exports all four utilities from @abeta.dev/core, @abeta.dev/core/utils, and @abeta.dev/ui/utils", () => {
    const expectedExports = [
      "parseCacheEpochHeader",
      "createLiveCacheInvalidator",
      "createApiVersionStore",
      "createSignOutStateWiper",
      "createScopedHeaderStore",
    ] as const;

    for (const symbol of expectedExports) {
      expect(typeof coreRoot[symbol]).toBe("function");
      expect(typeof coreUtils[symbol]).toBe("function");
      expect(typeof uiUtils[symbol]).toBe("function");
      expect(uiUtils[symbol]).toBe(coreUtils[symbol]);
    }
  });

  it("executes all four utilities cleanly with typeof window === 'undefined'", async () => {
    expect(typeof window).toBe("undefined");
    expect(typeof document).toBe("undefined");

    const invalidator = coreUtils.createLiveCacheInvalidator({
      currentVersion: "1.0.0",
    });
    expect(coreUtils.parseCacheEpochHeader("g:1:u:2")).toEqual({ global: 1, user: 2 });
    expect(invalidator.observeHeader("g:1:u:0")).toBeNull();
    expect(invalidator.observeHeader("g:2:u:0")?.reason).toBe("global_epoch");
    invalidator.startDeployPoll();
    expect(await invalidator.checkDeployVersion()).toBeNull();
    invalidator.dispose();

    const apiStore = coreUtils.createApiVersionStore({ expectedVersion: "2.0.0" });
    expect(apiStore.observeHeader("2.1.0")).toBe(true);
    expect(apiStore.hasMismatch()).toBe(true);
    apiStore.reset();
    expect(apiStore.getVersion()).toBeNull();

    let cleared = false;
    const wiper = coreUtils.createSignOutStateWiper({
      localStorage: { keys: ["k1"], prefixes: ["p."] },
      sessionStorage: { prefixes: ["s."] },
      indexedDBDatabases: ["outbox"],
      clearOpenStoresOnBlocked: { outbox: ["items"] },
      cachePrefixes: ["api-"],
      onClear: () => {
        cleared = true;
      },
    });
    const report = await wiper.wipe();
    expect(report.completed).toBe(true);
    expect(report.callbacksExecuted).toBe(1);
    expect(report.indexedDB).toEqual([{ name: "outbox", status: "unavailable" }]);
    expect(cleared).toBe(true);

    const headerStore = coreUtils.createScopedHeaderStore({
      headerName: "X-Workspace-Id",
      syncAcrossTabs: true,
    });
    expect(headerStore.set("ws_ssr_1")).toBe(true);
    expect(headerStore.getHeaders()).toEqual({ "X-Workspace-Id": "ws_ssr_1" });
    headerStore.dispose();
  });
});
