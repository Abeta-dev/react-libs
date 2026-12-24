// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { build as viteBuild, createLogger, defineConfig, type Plugin, type UserConfig } from "vite";
import {
  abetaVitePlugin,
  createUseClientOnLog,
  createUseClientOnWarn,
  isUseClientDirectiveWarning,
  type AbetaVitePlugin,
  type AbetaVitePluginOptions,
  type ViteBuildOptionsLike,
  type ViteEnvironmentOptionsLike,
  type ViteLogLike,
  type VitePluginContextLike,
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
    it("matches MODULE_LEVEL_DIRECTIVE warnings with lowercase quoted use client on the header line", () => {
      expect(isUseClientDirectiveWarning(DOUBLE_QUOTED_CLIENT_WARNING)).toBe(true);
      expect(isUseClientDirectiveWarning(SINGLE_QUOTED_CLIENT_WARNING)).toBe(true);
      expect(
        isUseClientDirectiveWarning({
          code: "MODULE_LEVEL_DIRECTIVE",
          message: 'Module level directives cause errors when bundled, "use client" was ignored.\n1: "use client";',
        }),
      ).toBe(true);
    });

    it("rejects nullish inputs, non-matching codes, uppercase/unquoted directives, and non-header-line mentions", () => {
      expect(isUseClientDirectiveWarning(null)).toBe(false);
      expect(isUseClientDirectiveWarning(undefined)).toBe(false);
      expect(isUseClientDirectiveWarning({})).toBe(false);
      expect(isUseClientDirectiveWarning({ code: "MODULE_LEVEL_DIRECTIVE" })).toBe(false);
      expect(isUseClientDirectiveWarning(USE_SERVER_WARNING)).toBe(false);
      expect(isUseClientDirectiveWarning(UNRELATED_WARNING)).toBe(false);
      expect(
        isUseClientDirectiveWarning({
          code: "MODULE_LEVEL_DIRECTIVE",
          message: "'use server'; // not use client",
        }),
      ).toBe(false);
      expect(
        isUseClientDirectiveWarning({
          code: "MODULE_LEVEL_DIRECTIVE",
          message:
            'Module level directives cause errors when bundled, "use server" in "src/actions.ts" was ignored.\n1: \'use server\'; // not "use client"',
        }),
      ).toBe(false);
      expect(
        isUseClientDirectiveWarning({
          code: "MODULE_LEVEL_DIRECTIVE",
          message: 'Ignored "USE CLIENT" directive in bundle',
        }),
      ).toBe(false);
      expect(
        isUseClientDirectiveWarning({
          code: "MODULE_LEVEL_DIRECTIVE",
          message: 'Ignored "use   client" directive in bundle',
        }),
      ).toBe(false);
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
    it("sets enforce: 'post' and configures only build.rollupOptions.onwarn on Vite 5/6/7 (Rollup / unbound)", () => {
      const existingOnWarn = vi.fn(
        (warning: ViteWarningLike, defaultHandler: (w: ViteWarningLike) => void) => {
          defaultHandler(warning);
        },
      );

      const plugin: AbetaVitePlugin = abetaVitePlugin();
      expect(plugin.name).toBe("@abeta.dev/core:vite");
      expect(plugin.enforce).toBe("post");

      const patch: ViteUserConfigLike = plugin.config({
        build: {
          rollupOptions: { onwarn: existingOnWarn },
        },
      });
      const build: ViteBuildOptionsLike | undefined = patch.build;
      expect(build?.rollupOptions?.onwarn).toBeTypeOf("function");
      expect(build?.rolldownOptions).toBeUndefined();

      const defaultWarn = vi.fn();
      build?.rollupOptions?.onwarn?.(DOUBLE_QUOTED_CLIENT_WARNING, defaultWarn);
      expect(existingOnWarn).not.toHaveBeenCalled();
      expect(defaultWarn).not.toHaveBeenCalled();

      build?.rollupOptions?.onwarn?.(UNRELATED_WARNING, defaultWarn);
      expect(existingOnWarn).toHaveBeenCalledTimes(1);
      expect(defaultWarn).toHaveBeenCalledWith(UNRELATED_WARNING);
    });

    it("configures only build.rolldownOptions.onLog on Vite 8 (Rolldown) and chains rolldownOptions or rollupOptions onLog", () => {
      const existingRolldownOnLog = vi.fn(
        (level: string, log: ViteLogLike, defaultHandler: (l: string, entry: ViteLogLike) => void) => {
          defaultHandler(level, log);
        },
      );
      const existingRollupOnLog = vi.fn(
        (level: string, log: ViteLogLike, defaultHandler: (l: string, entry: ViteLogLike) => void) => {
          defaultHandler(level, log);
        },
      );

      const plugin = abetaVitePlugin();
      const rolldownCtx: VitePluginContextLike = { meta: { rolldownVersion: "1.4.0" } };

      const patchFromRolldown = plugin.config.call(rolldownCtx, {
        build: {
          rolldownOptions: { onLog: existingRolldownOnLog },
          rollupOptions: { onLog: existingRollupOnLog },
        },
      });
      expect(patchFromRolldown.build?.rolldownOptions?.onLog).toBeTypeOf("function");
      expect(patchFromRolldown.build?.rollupOptions).toBeUndefined();

      const defaultLog = vi.fn();
      patchFromRolldown.build?.rolldownOptions?.onLog?.("warn", SINGLE_QUOTED_CLIENT_WARNING, defaultLog);
      expect(existingRolldownOnLog).not.toHaveBeenCalled();
      expect(defaultLog).not.toHaveBeenCalled();

      patchFromRolldown.build?.rolldownOptions?.onLog?.("warn", USE_SERVER_WARNING, defaultLog);
      expect(existingRolldownOnLog).toHaveBeenCalledTimes(1);
      expect(existingRollupOnLog).not.toHaveBeenCalled();
      expect(defaultLog).toHaveBeenCalledWith("warn", USE_SERVER_WARNING);

      // Falls back to userConfig.build.rollupOptions.onLog when rolldownOptions.onLog is absent
      const fallbackPatch = plugin.config.call(rolldownCtx, {
        build: {
          rollupOptions: { onLog: existingRollupOnLog },
        },
      });
      expect(fallbackPatch.build?.rollupOptions).toBeUndefined();
      const fallbackDefault = vi.fn();
      fallbackPatch.build?.rolldownOptions?.onLog?.("warn", USE_SERVER_WARNING, fallbackDefault);
      expect(existingRollupOnLog).toHaveBeenCalledTimes(1);
      expect(fallbackDefault).toHaveBeenCalledWith("warn", USE_SERVER_WARNING);
    });

    it("returns an empty config patch when suppressUseClientWarnings is false", () => {
      const options: AbetaVitePluginOptions = { suppressUseClientWarnings: false };
      const plugin = abetaVitePlugin(options);
      expect(plugin.name).toBe("@abeta.dev/core:vite");
      expect(plugin.enforce).toBe("post");
      expect(plugin.config({ build: {} })).toEqual({});
      expect(plugin.config.call({ meta: { rolldownVersion: "1.4.0" } }, { build: {} })).toEqual({});
      expect(plugin.configEnvironment("ssr", { build: {} })).toEqual({});
      expect(
        plugin.configEnvironment.call({ meta: { rolldownVersion: "1.4.0" } }, "ssr", { build: {} }),
      ).toEqual({});
    });

    it("chains Rollup 4 build.rollupOptions.onLog alongside onwarn on Vite 5/6/7 when rollupOptions.onLog is set", () => {
      const existingOnWarn = vi.fn(
        (warning: ViteWarningLike, defaultHandler: (w: ViteWarningLike) => void) => {
          defaultHandler(warning);
        },
      );
      const existingRollupOnLog = vi.fn(
        (level: string, log: ViteLogLike, defaultHandler: (l: string, entry: ViteLogLike) => void) => {
          defaultHandler(level, log);
        },
      );

      const vite7Ctx: VitePluginContextLike = {
        meta: { rollupVersion: "4.34.0", viteVersion: "7.0.0" },
      };
      const plugin = abetaVitePlugin();

      // Without rollupOptions.onLog -> only onwarn is returned
      const withoutOnLog = plugin.config.call(vite7Ctx, {
        build: { rollupOptions: { onwarn: existingOnWarn } },
      });
      expect(withoutOnLog.build?.rollupOptions?.onwarn).toBeTypeOf("function");
      expect(withoutOnLog.build?.rollupOptions?.onLog).toBeUndefined();
      expect(withoutOnLog.build?.rolldownOptions).toBeUndefined();

      // With rollupOptions.onLog -> BOTH onwarn and onLog are chained so Rollup 4 onLog cannot leak directive warnings
      const withOnLog = plugin.config.call(vite7Ctx, {
        build: {
          rollupOptions: {
            onwarn: existingOnWarn,
            onLog: existingRollupOnLog,
          },
        },
      });
      expect(withOnLog.build?.rollupOptions?.onwarn).toBeTypeOf("function");
      expect(withOnLog.build?.rollupOptions?.onLog).toBeTypeOf("function");
      expect(withOnLog.build?.rolldownOptions).toBeUndefined();

      const defaultLog = vi.fn();
      withOnLog.build?.rollupOptions?.onLog?.("warn", DOUBLE_QUOTED_CLIENT_WARNING, defaultLog);
      expect(existingRollupOnLog).not.toHaveBeenCalled();
      expect(defaultLog).not.toHaveBeenCalled();

      withOnLog.build?.rollupOptions?.onLog?.("warn", USE_SERVER_WARNING, defaultLog);
      expect(existingRollupOnLog).toHaveBeenCalledTimes(1);
      expect(defaultLog).toHaveBeenCalledWith("warn", USE_SERVER_WARNING);
    });

    it("implements configEnvironment for Vite 6/7/8 SSR and multi-environment builds without double-wrapping", () => {
      const plugin = abetaVitePlugin();
      const ssrOnWarn = vi.fn(
        (warning: ViteWarningLike, defaultHandler: (w: ViteWarningLike) => void) => {
          defaultHandler(warning);
        },
      );
      const ssrOnLog = vi.fn(
        (level: string, log: ViteLogLike, defaultHandler: (l: string, entry: ViteLogLike) => void) => {
          defaultHandler(level, log);
        },
      );

      // Vite 7 Rollup SSR environment with both onwarn and onLog
      const vite7Ctx: VitePluginContextLike = {
        meta: { rollupVersion: "4.34.0", viteVersion: "7.0.0" },
      };
      const vite7EnvPatch: ViteEnvironmentOptionsLike = plugin.configEnvironment.call(
        vite7Ctx,
        "ssr",
        {
          build: {
            rollupOptions: { onwarn: ssrOnWarn, onLog: ssrOnLog },
          },
        },
      );
      expect(vite7EnvPatch.build?.rollupOptions?.onwarn).toBeTypeOf("function");
      expect(vite7EnvPatch.build?.rollupOptions?.onLog).toBeTypeOf("function");
      expect(vite7EnvPatch.build?.rolldownOptions).toBeUndefined();

      const defaultWarn = vi.fn();
      const defaultLog = vi.fn();
      vite7EnvPatch.build?.rollupOptions?.onwarn?.(DOUBLE_QUOTED_CLIENT_WARNING, defaultWarn);
      vite7EnvPatch.build?.rollupOptions?.onLog?.("warn", SINGLE_QUOTED_CLIENT_WARNING, defaultLog);
      expect(ssrOnWarn).not.toHaveBeenCalled();
      expect(ssrOnLog).not.toHaveBeenCalled();
      expect(defaultWarn).not.toHaveBeenCalled();
      expect(defaultLog).not.toHaveBeenCalled();

      vite7EnvPatch.build?.rollupOptions?.onwarn?.(UNRELATED_WARNING, defaultWarn);
      vite7EnvPatch.build?.rollupOptions?.onLog?.("warn", USE_SERVER_WARNING, defaultLog);
      expect(ssrOnWarn).toHaveBeenCalledTimes(1);
      expect(ssrOnLog).toHaveBeenCalledTimes(1);
      expect(defaultWarn).toHaveBeenCalledWith(UNRELATED_WARNING);
      expect(defaultLog).toHaveBeenCalledWith("warn", USE_SERVER_WARNING);

      // Vite 8 Rolldown SSR environment + zero double-wrapping when root config already wrapped onLog
      const vite8Ctx: VitePluginContextLike = {
        meta: { rolldownVersion: "1.4.0", rollupVersion: "4.34.0", viteVersion: "8.0.0" },
      };
      const rootPatch = plugin.config.call(vite8Ctx, {
        build: { rolldownOptions: { onLog: ssrOnLog } },
      });
      const inheritedEnvPatch = plugin.configEnvironment.call(vite8Ctx, "ssr", {
        build: {
          rolldownOptions: {
            onLog: rootPatch.build?.rolldownOptions?.onLog as unknown as (
              level: "info" | "debug" | "warn",
              log: { code?: string; message: string; id?: string; plugin?: string },
              defaultHandler: (level: string, log: unknown) => void,
            ) => void,
          },
        },
      });
      expect(inheritedEnvPatch.build?.rolldownOptions?.onLog).toBe(
        rootPatch.build?.rolldownOptions?.onLog,
      );
      expect(inheritedEnvPatch.build?.rollupOptions).toBeUndefined();
    });

    it("is strictly assignable to Vite 7 ConfigPluginContext (no rolldownVersion) and Vite 8 Plugin, onwarn, and onLog types", () => {
      // Exact Vite 7 Plugin & ConfigPluginContext structural shapes (meta has rollupVersion + viteVersion ONLY, no rolldownVersion)
      type Vite7RollupLog = {
        code?: string | undefined;
        message: string;
        id?: string | undefined;
        plugin?: string | undefined;
      };
      type Vite7LogLevel = "warn" | "info" | "debug";
      type Vite7RollupOptions = {
        onwarn?: (
          warning: Vite7RollupLog,
          defaultHandler: (log: Vite7RollupLog | string | (() => Vite7RollupLog | string)) => void,
        ) => void;
        onLog?: (
          level: Vite7LogLevel,
          log: Vite7RollupLog,
          defaultHandler: (level: Vite7LogLevel | "error", log: Vite7RollupLog | string) => void,
        ) => void;
      };
      type Vite7ConfigPluginContext = {
        meta: {
          rollupVersion: string;
          viteVersion: string;
        };
      };
      type Vite7UserConfig = {
        build?: {
          rollupOptions?: Vite7RollupOptions;
        };
      };
      type Vite7EnvironmentOptions = {
        build?: {
          rollupOptions?: Vite7RollupOptions;
        };
      };
      type Vite7Plugin = {
        name: string;
        enforce?: "pre" | "post";
        config?: (
          this: Vite7ConfigPluginContext,
          config: Vite7UserConfig,
          env: { command: "build" | "serve"; mode: string },
        ) => Omit<Vite7UserConfig, "plugins"> | null | void;
        configEnvironment?: (
          this: Vite7ConfigPluginContext,
          name: string,
          config: Vite7EnvironmentOptions,
          env: { command: "build" | "serve"; mode: string; isSsrTargetWebworker?: boolean },
        ) => Vite7EnvironmentOptions | null | void;
      };

      const vite7Plugin: Vite7Plugin = abetaVitePlugin();
      const _p: Plugin = abetaVitePlugin();
      type RollupOnWarn = NonNullable<NonNullable<NonNullable<UserConfig["build"]>["rollupOptions"]>["onwarn"]>;
      type RolldownOnLog = NonNullable<NonNullable<NonNullable<UserConfig["build"]>["rolldownOptions"]>["onLog"]>;

      const typedRollupOnWarn: RollupOnWarn = (warning, defaultHandler) => {
        defaultHandler(warning);
      };
      const typedRolldownOnLog: RolldownOnLog = (level, log, defaultHandler) => {
        defaultHandler(level, log);
      };

      const wrappedOnWarn: RollupOnWarn = createUseClientOnWarn(typedRollupOnWarn);
      const wrappedOnLog: RolldownOnLog = createUseClientOnLog(typedRolldownOnLog);

      const viteConfig = defineConfig({
        plugins: [_p],
        build: {
          rolldownOptions: {
            onLog: wrappedOnLog,
          },
        },
      });

      expect(vite7Plugin.name).toBe("@abeta.dev/core:vite");
      expect(_p.enforce).toBe("post");
      expect(wrappedOnWarn).toBeTypeOf("function");
      expect(wrappedOnLog).toBeTypeOf("function");
      expect(viteConfig.plugins).toHaveLength(1);
    });

    it("integrates with a real Vite 8 vite.build() bundling a client fixture with zero conflict/directive warnings and 100% second-plugin chaining", async () => {
      const tempRoot = mkdtempSync(join(tmpdir(), "abeta-core-vite8-"));
      try {
        const clientFixtureFile = join(tempRoot, "client-module.js");
        const serverFixtureFile = join(tempRoot, "server-module.js");
        const entryFile = join(tempRoot, "entry.js");

        writeFileSync(
          clientFixtureFile,
          `'use client';\nexport function useClientFixture() {\n  return "client-ok";\n}\n`,
          "utf8",
        );
        writeFileSync(
          serverFixtureFile,
          `'use server'; // not use client\nexport function serverFixture() {\n  return "server-ok";\n}\n`,
          "utf8",
        );
        writeFileSync(
          entryFile,
          `export { useClientFixture } from "./client-module.js";\nexport { serverFixture } from "./server-module.js";\n`,
          "utf8",
        );

        const capturedLoggerWarnings: string[] = [];
        const baseLogger = createLogger("warn");
        const customLogger = {
          ...baseLogger,
          warn(msg: string) {
            capturedLoggerWarnings.push(msg);
          },
          warnOnce(msg: string) {
            capturedLoggerWarnings.push(msg);
          },
        };

        const chainedLogs: Array<{ level: string; code?: string | undefined; message: string }> = [];
        const secondPlugin: Plugin = {
          name: "consumer-second-plugin",
          config() {
            return {
              build: {
                rolldownOptions: {
                  onLog(level, log, defaultHandler) {
                    chainedLogs.push({ level, code: log.code, message: log.message });
                    defaultHandler(level, log);
                  },
                },
              },
            };
          },
          buildStart() {
            this.warn({
              code: "CUSTOM_CONSUMER_WARNING",
              message: "Consumer diagnostic warning should propagate cleanly",
            });
          },
        };

        // Place abetaVitePlugin() BEFORE secondPlugin to verify enforce: "post" runs after normal plugins
        await viteBuild({
          root: tempRoot,
          configFile: false,
          logLevel: "warn",
          customLogger,
          plugins: [abetaVitePlugin(), secondPlugin],
          build: {
            write: false,
            minify: false,
            lib: {
              entry: entryFile,
              formats: ["es"],
            },
            rolldownOptions: {
              external: ["react", /^react\//],
            },
          },
        });

        // 0 Vite rollupOptions + rolldownOptions conflict warnings
        expect(
          capturedLoggerWarnings.filter((msg) => /rollupOptions|rolldownOptions/i.test(msg)),
        ).toEqual([]);

        // 0 MODULE_LEVEL_DIRECTIVE warnings for 'use client' in logger OR second plugin's onLog
        expect(
          capturedLoggerWarnings.filter((msg) => /["']use\x20client["']/.test(msg)),
        ).toEqual([]);
        expect(
          chainedLogs.filter(
            (entry) =>
              entry.code === "MODULE_LEVEL_DIRECTIVE" &&
              /["']use\x20client["']/.test(entry.message.split("\n", 1)[0] ?? ""),
          ),
        ).toEqual([]);

        // Non-client MODULE_LEVEL_DIRECTIVE ('use server'; // not use client) MUST propagate!
        expect(
          chainedLogs.some(
            (entry) =>
              entry.code === "MODULE_LEVEL_DIRECTIVE" && entry.message.includes("use server"),
          ),
        ).toBe(true);

        // 100% chaining of non-client warnings through second plugin and defaultHandler -> customLogger
        expect(
          chainedLogs.some((entry) =>
            entry.message.includes("Consumer diagnostic warning should propagate cleanly"),
          ),
        ).toBe(true);
        expect(
          capturedLoggerWarnings.some((msg) =>
            msg.includes("Consumer diagnostic warning should propagate cleanly"),
          ),
        ).toBe(true);

        // Also verify Vite 8 SSR build with per-environment onLog override silences client directive warnings cleanly
        const ssrLoggerWarnings: string[] = [];
        const ssrEnvLogs: Array<{ level: string; code?: string | undefined; message: string }> = [];
        const ssrCustomLogger = {
          ...baseLogger,
          warn(msg: string) {
            ssrLoggerWarnings.push(msg);
          },
          warnOnce(msg: string) {
            ssrLoggerWarnings.push(msg);
          },
        };

        await viteBuild({
          root: tempRoot,
          configFile: false,
          logLevel: "warn",
          customLogger: ssrCustomLogger,
          plugins: [abetaVitePlugin()],
          environments: {
            ssr: {
              build: {
                rolldownOptions: {
                  onLog(level, log, defaultHandler) {
                    ssrEnvLogs.push({ level, code: log.code, message: log.message });
                    defaultHandler(level, log);
                  },
                },
              },
            },
          },
          build: {
            ssr: entryFile,
            write: false,
            minify: false,
          },
        });

        expect(
          ssrLoggerWarnings.filter((msg) => /rollupOptions|rolldownOptions/i.test(msg)),
        ).toEqual([]);
        expect(
          ssrLoggerWarnings.filter((msg) => /["']use\x20client["']/.test(msg)),
        ).toEqual([]);
        expect(
          ssrEnvLogs.filter(
            (entry) =>
              entry.code === "MODULE_LEVEL_DIRECTIVE" &&
              /["']use\x20client["']/.test(entry.message.split("\n", 1)[0] ?? ""),
          ),
        ).toEqual([]);
        expect(
          ssrEnvLogs.some(
            (entry) =>
              entry.code === "MODULE_LEVEL_DIRECTIVE" && entry.message.includes("use server"),
          ),
        ).toBe(true);
      } finally {
        rmSync(tempRoot, { recursive: true, force: true });
      }
    });
  });
});
