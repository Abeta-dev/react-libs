/**
 * @module @abeta.dev/core/vite
 *
 * Zero-dependency, universal Vite 5/6/7/8 helpers and plugin for filtering
 * benign React client-boundary `MODULE_LEVEL_DIRECTIVE` bundler warnings across
 * both Rollup (`build.rollupOptions.onwarn`) and Rolldown (`build.rolldownOptions.onLog`).
 */

const CLIENT_DIRECTIVE_PATTERN = /\buse\s+client\b/i;

export interface ViteWarningLike {
  code?: string | undefined;
  message?: string | undefined;
  id?: string | undefined;
  plugin?: string | undefined;
}

export interface ViteLogLike {
  code?: string | undefined;
  message?: string | undefined;
  id?: string | undefined;
  plugin?: string | undefined;
}

export type ViteOnWarnHandler<TWarning extends ViteWarningLike = ViteWarningLike> = (
  warning: TWarning,
  defaultHandler: (warning: TWarning) => void,
) => void;

export type ViteOnLogHandler<
  TLevel extends string = string,
  TLog extends ViteLogLike = ViteLogLike,
> = (
  level: TLevel,
  log: TLog,
  defaultHandler: (level: TLevel, log: TLog) => void,
) => void;

export interface ViteBuildOptionsLike {
  rollupOptions?: {
    onwarn?: <TWarning extends ViteWarningLike>(
      warning: TWarning,
      defaultHandler: (warning: TWarning) => void,
    ) => void;
  };
  rolldownOptions?: {
    onLog?: <TLevel extends string, TLog extends ViteLogLike>(
      level: TLevel,
      log: TLog,
      defaultHandler: (level: TLevel, log: TLog) => void,
    ) => void;
  };
}

export interface ViteUserConfigLike {
  build?: ViteBuildOptionsLike;
}

export interface ViteUserConfigInputLike {
  build?: {
    rollupOptions?: {
      onwarn?: ViteOnWarnHandler;
    };
    rolldownOptions?: {
      onLog?: ViteOnLogHandler;
    };
  };
}

export interface AbetaVitePluginOptions {
  /**
   * Suppress Rollup/Rolldown `MODULE_LEVEL_DIRECTIVE` warnings caused by React
   * client-boundary directives in prebuilt ESM workspace packages.
   * @default true
   */
  suppressUseClientWarnings?: boolean | undefined;
}

export interface AbetaVitePlugin {
  readonly name: string;
  config(userConfig?: ViteUserConfigInputLike): ViteUserConfigLike;
}

/**
 * Returns `true` when a Rollup warning or Rolldown log entry is a benign
 * `MODULE_LEVEL_DIRECTIVE` notice caused by a React client-boundary directive.
 */
export function isUseClientDirectiveWarning(
  entry: ViteWarningLike | ViteLogLike | null | undefined,
): boolean {
  if (!entry || typeof entry !== "object") {
    return false;
  }
  return (
    entry.code === "MODULE_LEVEL_DIRECTIVE" &&
    typeof entry.message === "string" &&
    CLIENT_DIRECTIVE_PATTERN.test(entry.message)
  );
}

/**
 * Creates a Rollup/Vite `build.rollupOptions.onwarn` handler that suppresses
 * React client-boundary `MODULE_LEVEL_DIRECTIVE` warnings while delegating all
 * other warnings to `previous` (if provided) or `defaultHandler`.
 */
export function createUseClientOnWarn(
  previous?: (
    warning: ViteWarningLike,
    defaultHandler: (warning: ViteWarningLike) => void,
  ) => void,
): <TWarning extends ViteWarningLike>(
  warning: TWarning,
  defaultHandler: (warning: TWarning) => void,
) => void {
  return (warning, defaultHandler) => {
    if (isUseClientDirectiveWarning(warning)) {
      return;
    }
    if (previous) {
      previous(warning, defaultHandler as (warning: ViteWarningLike) => void);
      return;
    }
    defaultHandler(warning);
  };
}

/**
 * Creates a Vite 8 Rolldown `build.rolldownOptions.onLog` handler that suppresses
 * React client-boundary `MODULE_LEVEL_DIRECTIVE` logs while delegating all other
 * log entries to `previous` (if provided) or `defaultHandler`.
 */
export function createUseClientOnLog(
  previous?: (
    level: string,
    log: ViteLogLike,
    defaultHandler: (level: string, log: ViteLogLike) => void,
  ) => void,
): <TLevel extends string, TLog extends ViteLogLike>(
  level: TLevel,
  log: TLog,
  defaultHandler: (level: TLevel, log: TLog) => void,
) => void {
  return (level, log, defaultHandler) => {
    if (isUseClientDirectiveWarning(log)) {
      return;
    }
    if (previous) {
      previous(level, log, defaultHandler as (level: string, log: ViteLogLike) => void);
      return;
    }
    defaultHandler(level, log);
  };
}

/**
 * Zero-dependency Vite 5/6/7/8 plugin that configures both
 * `build.rollupOptions.onwarn` and `build.rolldownOptions.onLog` to silence
 * benign React client-boundary directive warnings while chaining any existing
 * user-defined handlers.
 */
export function abetaVitePlugin(options?: AbetaVitePluginOptions): AbetaVitePlugin {
  const suppressUseClientWarnings = options?.suppressUseClientWarnings ?? true;

  return {
    name: "@abeta.dev/core:vite",
    config(userConfig?: ViteUserConfigInputLike): ViteUserConfigLike {
      if (!suppressUseClientWarnings) {
        return {};
      }

      const previousOnWarn = userConfig?.build?.rollupOptions?.onwarn;
      const previousOnLog = userConfig?.build?.rolldownOptions?.onLog;

      return {
        build: {
          rollupOptions: {
            onwarn: createUseClientOnWarn(previousOnWarn),
          },
          rolldownOptions: {
            onLog: createUseClientOnLog(previousOnLog),
          },
        },
      };
    },
  };
}
