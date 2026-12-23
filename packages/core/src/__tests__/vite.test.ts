import { describe, it, expect, vi } from "vitest";
import { defineConfig } from "vite";
import {
  abetaVitePlugin,
  createUseClientOnLog,
  createUseClientOnWarn,
  isUseClientDirectiveWarning,
  type AbetaVitePlugin,
  type AbetaVitePluginOptions,
  type ViteBuildOptionsLike,
  type ViteLogLike,
  type ViteUserConfigLike,
  type ViteWarningLike,
} from "../vite";

const DOUBLE_QUOTED_CLIENT_WARNING: ViteWarningLike = {
  code: "MODULE_LEVEL_DIRECTIVE",
  message:
    'Module level directives cause errors when bundled, "use client" in "node_modules/@abeta.dev/ui/dist/leaves/button/index.js" was ignored.',
};

const SINGLE_QUOTED_CLIENT_WARNING: ViteLogLike = {
  code: "MODULE_LEVEL_DIRECTIVE",
  message:
    "Module level directives cause errors when bundled, 'use client' in 'node_modules/@abeta.dev/auth/dist/index.js' was ignored.",
};

const USE_SERVER_WARNING: ViteWarningLike = {
  code: "MODULE_LEVEL_DIRECTIVE",
  message: 'Module level directives cause errors when bundled, "use server" in "src/actions.ts" was ignored.',
};

const UNRELATED_WARNING: ViteWarningLike = {
  code: "CIRCULAR_DEPENDENCY",
  message: 'Circular dependency involving "use client" module src/a.ts -> src/b.ts',
};

describe("@abeta.dev/core/vite", () => {
  describe("isUseClientDirectiveWarning", () => {
    it("matches MODULE_LEVEL_DIRECTIVE warnings mentioning single- or double-quoted use client directives", () => {
      expect(isUseClientDirectiveWarning(DOUBLE_QUOTED_CLIENT_WARNING)).toBe(true);
      expect(isUseClientDirectiveWarning(SINGLE_QUOTED_CLIENT_WARNING)).toBe(true);
      expect(
        isUseClientDirectiveWarning({
          code: "MODULE_LEVEL_DIRECTIVE",
          message: "Ignored USE   CLIENT directive in bundle",
        }),
      ).toBe(true);
    });

    it("returns false for nullish inputs, non-matching codes, and other directives", () => {
      expect(isUseClientDirectiveWarning(null)).toBe(false);
      expect(isUseClientDirectiveWarning(undefined)).toBe(false);
      expect(isUseClientDirectiveWarning({})).toBe(false);
      expect(isUseClientDirectiveWarning({ code: "MODULE_LEVEL_DIRECTIVE" })).toBe(false);
      expect(isUseClientDirectiveWarning(USE_SERVER_WARNING)).toBe(false);
      expect(isUseClientDirectiveWarning(UNRELATED_WARNING)).toBe(false);
    });
  });

  describe("createUseClientOnWarn (Vite 5/6/7 Rollup & Vite 8 compat)", () => {
    it("suppresses matching use client directive warnings and forwards other warnings to defaultHandler", () => {
      const defaultHandler = vi.fn();
      const onwarn = createUseClientOnWarn();

      onwarn(DOUBLE_QUOTED_CLIENT_WARNING, defaultHandler);
      onwarn(SINGLE_QUOTED_CLIENT_WARNING, defaultHandler);
      expect(defaultHandler).not.toHaveBeenCalled();

      onwarn(USE_SERVER_WARNING, defaultHandler);
      onwarn(UNRELATED_WARNING, defaultHandler);
      expect(defaultHandler).toHaveBeenCalledTimes(2);
      expect(defaultHandler).toHaveBeenNthCalledWith(1, USE_SERVER_WARNING);
      expect(defaultHandler).toHaveBeenNthCalledWith(2, UNRELATED_WARNING);
    });

    it("chains an existing user-provided onwarn handler for non-matching warnings", () => {
      const defaultHandler = vi.fn();
      const previous = vi.fn((warning: ViteWarningLike, next: (w: ViteWarningLike) => void) => {
        if (warning.code !== "CIRCULAR_DEPENDENCY") {
          next(warning);
        }
      });
      const onwarn = createUseClientOnWarn(previous);

      onwarn(DOUBLE_QUOTED_CLIENT_WARNING, defaultHandler);
      expect(previous).not.toHaveBeenCalled();
      expect(defaultHandler).not.toHaveBeenCalled();

      onwarn(UNRELATED_WARNING, defaultHandler);
      expect(previous).toHaveBeenCalledTimes(1);
      expect(previous).toHaveBeenCalledWith(UNRELATED_WARNING, defaultHandler);
      expect(defaultHandler).not.toHaveBeenCalled();

      onwarn(USE_SERVER_WARNING, defaultHandler);
      expect(previous).toHaveBeenCalledTimes(2);
      expect(defaultHandler).toHaveBeenCalledTimes(1);
      expect(defaultHandler).toHaveBeenCalledWith(USE_SERVER_WARNING);
    });
  });

  describe("createUseClientOnLog (Vite 8 Rolldown)", () => {
    it("suppresses matching use client directive logs and forwards other logs to defaultHandler", () => {
      const defaultHandler = vi.fn();
      const onLog = createUseClientOnLog();

      onLog("warn", DOUBLE_QUOTED_CLIENT_WARNING, defaultHandler);
      onLog("warn", SINGLE_QUOTED_CLIENT_WARNING, defaultHandler);
      expect(defaultHandler).not.toHaveBeenCalled();

      onLog("warn", USE_SERVER_WARNING, defaultHandler);
      onLog("info", UNRELATED_WARNING, defaultHandler);
      expect(defaultHandler).toHaveBeenCalledTimes(2);
      expect(defaultHandler).toHaveBeenNthCalledWith(1, "warn", USE_SERVER_WARNING);
      expect(defaultHandler).toHaveBeenNthCalledWith(2, "info", UNRELATED_WARNING);
    });

    it("chains an existing user-provided onLog handler for non-matching logs", () => {
      const defaultHandler = vi.fn();
      const previous = vi.fn(
        (level: string, log: ViteLogLike, next: (lvl: string, entry: ViteLogLike) => void) => {
          next(level, log);
        },
      );
      const onLog = createUseClientOnLog(previous);

      onLog("warn", SINGLE_QUOTED_CLIENT_WARNING, defaultHandler);
      expect(previous).not.toHaveBeenCalled();
      expect(defaultHandler).not.toHaveBeenCalled();

      onLog("warn", UNRELATED_WARNING, defaultHandler);
      expect(previous).toHaveBeenCalledTimes(1);
      expect(previous).toHaveBeenCalledWith("warn", UNRELATED_WARNING, defaultHandler);
      expect(defaultHandler).toHaveBeenCalledTimes(1);
      expect(defaultHandler).toHaveBeenCalledWith("warn", UNRELATED_WARNING);
    });
  });

  describe("abetaVitePlugin", () => {
    it("configures both build.rollupOptions.onwarn and build.rolldownOptions.onLog while chaining existing handlers", () => {
      const existingOnWarn = vi.fn(
        (warning: ViteWarningLike, defaultHandler: (w: ViteWarningLike) => void) => {
          defaultHandler(warning);
        },
      );
      const existingOnLog = vi.fn(
        (level: string, log: ViteLogLike, defaultHandler: (l: string, entry: ViteLogLike) => void) => {
          defaultHandler(level, log);
        },
      );

      const plugin: AbetaVitePlugin = abetaVitePlugin();
      expect(plugin.name).toBe("@abeta.dev/core:vite");

      const patch: ViteUserConfigLike = plugin.config({
        build: {
          rollupOptions: { onwarn: existingOnWarn },
          rolldownOptions: { onLog: existingOnLog },
        },
      });
      const build: ViteBuildOptionsLike | undefined = patch.build;
      expect(build?.rollupOptions?.onwarn).toBeTypeOf("function");
      expect(build?.rolldownOptions?.onLog).toBeTypeOf("function");

      const defaultWarn = vi.fn();
      build?.rollupOptions?.onwarn?.(DOUBLE_QUOTED_CLIENT_WARNING, defaultWarn);
      expect(existingOnWarn).not.toHaveBeenCalled();
      expect(defaultWarn).not.toHaveBeenCalled();

      build?.rollupOptions?.onwarn?.(UNRELATED_WARNING, defaultWarn);
      expect(existingOnWarn).toHaveBeenCalledTimes(1);
      expect(defaultWarn).toHaveBeenCalledWith(UNRELATED_WARNING);

      const defaultLog = vi.fn();
      build?.rolldownOptions?.onLog?.("warn", SINGLE_QUOTED_CLIENT_WARNING, defaultLog);
      expect(existingOnLog).not.toHaveBeenCalled();
      expect(defaultLog).not.toHaveBeenCalled();

      build?.rolldownOptions?.onLog?.("warn", USE_SERVER_WARNING, defaultLog);
      expect(existingOnLog).toHaveBeenCalledTimes(1);
      expect(defaultLog).toHaveBeenCalledWith("warn", USE_SERVER_WARNING);
    });

    it("returns an empty config patch when suppressUseClientWarnings is false", () => {
      const options: AbetaVitePluginOptions = { suppressUseClientWarnings: false };
      const plugin = abetaVitePlugin(options);
      expect(plugin.name).toBe("@abeta.dev/core:vite");
      expect(plugin.config({ build: {} })).toEqual({});
    });

    it("is structurally assignable to real Vite defineConfig plugins", () => {
      const viteConfig = defineConfig({
        plugins: [abetaVitePlugin()],
      });
      expect(viteConfig.plugins).toHaveLength(1);
    });
  });
});
