/**
 * @module @abeta.dev/core/vite
 *
 * Zero-dependency, universal Vite 5/6/7/8 helpers and plugin for filtering
 * benign React client-boundary `MODULE_LEVEL_DIRECTIVE` bundler warnings across
 * both Rollup (`build.rollupOptions.onwarn`) and Rolldown (`build.rolldownOptions.onLog`).
 */

const CLIENT_DIRECTIVE_PATTERN = /["']use\x20client["']/;

export interface ViteWarningLike {
  code?: string | undefined;
  message?: string | undefined;
  id?: string | undefined;
  plugin?: string | undefined;
}

export type ViteLogLike = ViteWarningLike;

export interface VitePluginContextLike {
  readonly meta?:
    | {
        readonly rolldownVersion?: string | undefined;
        readonly rollupVersion?: string | undefined;
        readonly viteVersion?: string | undefined;
      }
    | undefined;
}

export type ViteOnWarnHandler<
  TWarning extends ViteWarningLike = ViteWarningLike,
  TDefaultHandler extends (warning: TWarning) => void = (warning: TWarning) => void,
> = (warning: TWarning, defaultHandler: TDefaultHandler) => void;

export type ViteOnLogHandler<
  TLevel extends string = string,
  TLog extends ViteLogLike = ViteLogLike,
  TDefaultHandler extends (level: TLevel, log: TLog) => void = (
    level: TLevel,
    log: TLog,
  ) => void,
> = (level: TLevel, log: TLog, defaultHandler: TDefaultHandler) => void;

interface ViteConfigLogInput {
  code?: string;
  message: string;
  id?: string;
  plugin?: string;
}

type ViteConfigLogLevel = "info" | "debug" | "warn";

type ViteInputOnWarn = (
  warning: ViteConfigLogInput,
  defaultHandler: (warning: unknown) => void,
) => void;

type ViteInputOnLog = (
  level: ViteConfigLogLevel,
  log: ViteConfigLogInput,
  defaultHandler: (level: string, log: unknown) => void,
) => void;

export interface ViteBuildOptionsLike {
  rollupOptions?: {
    onwarn?: <TWarning extends ViteWarningLike>(
      warning: TWarning,
      defaultHandler: (warning: TWarning) => void,
    ) => void;
    onLog?: <TLevel extends string, TLog extends ViteLogLike>(
      level: TLevel,
      log: TLog,
      defaultHandler: (level: TLevel, log: TLog) => void,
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

export interface ViteEnvironmentOptionsLike {
  build?: ViteBuildOptionsLike;
}

export interface ViteUserConfigInputLike {
  build?:
    | {
        rollupOptions?:
          | {
              onwarn?: ViteInputOnWarn | undefined;
              onLog?: ViteInputOnLog | undefined;
            }
          | undefined;
        rolldownOptions?:
          | {
              onLog?: ViteInputOnLog | undefined;
            }
          | undefined;
      }
    | undefined;
}

export interface AbetaVitePluginOptions {
  /**
   * Suppress Rollup/Rolldown `MODULE_LEVEL_DIRECTIVE` warnings caused by React
   * client-boundary directives in prebuilt ESM workspace packages.
   * @default true
   */
  suppressUseClientWarnings?: boolean | undefined;
}

export type VitePluginHookContext = VitePluginContextLike | AbetaVitePlugin | void;

export interface AbetaVitePlugin {
  readonly name: string;
  readonly enforce?: "post";
  config(
    this: VitePluginHookContext,
    userConfig?: ViteUserConfigInputLike,
  ): ViteUserConfigLike;
  configEnvironment(
    this: VitePluginHookContext,
    name?: string,
    envConfig?: ViteUserConfigInputLike,
  ): ViteEnvironmentOptionsLike;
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
  if (entry.code !== "MODULE_LEVEL_DIRECTIVE" || typeof entry.message !== "string") {
    return false;
  }
  const headerLine = entry.message.split("\n", 1)[0] ?? "";
  return CLIENT_DIRECTIVE_PATTERN.test(headerLine);
}

/**
 * Creates a Rollup/Vite `build.rollupOptions.onwarn` handler that suppresses
 * React client-boundary `MODULE_LEVEL_DIRECTIVE` warnings while delegating all
 * other warnings to `previous` (if provided) or `defaultHandler`.
 */
export function createUseClientOnWarn(): <TWarning extends ViteWarningLike>(
  warning: TWarning,
  defaultHandler: (warning: TWarning) => void,
) => void;
export function createUseClientOnWarn<
  TWarning extends ViteWarningLike,
  TDefaultHandler extends (warning: TWarning) => void,
>(
  previous: ViteOnWarnHandler<TWarning, TDefaultHandler>,
): ViteOnWarnHandler<TWarning, TDefaultHandler>;
export function createUseClientOnWarn<
  TWarning extends ViteWarningLike = ViteWarningLike,
  TDefaultHandler extends (warning: TWarning) => void = (warning: TWarning) => void,
>(
  previous?: ViteOnWarnHandler<TWarning, TDefaultHandler> | undefined,
): ViteOnWarnHandler<TWarning, TDefaultHandler>;
export function createUseClientOnWarn(
  previous?: ViteOnWarnHandler | undefined,
): ViteOnWarnHandler {
  return (warning, defaultHandler) => {
    if (isUseClientDirectiveWarning(warning)) {
      return;
    }
    if (previous) {
      previous(warning, defaultHandler);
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
export function createUseClientOnLog(): <
  TLevel extends string,
  TLog extends ViteLogLike,
>(
  level: TLevel,
  log: TLog,
  defaultHandler: (level: TLevel, log: TLog) => void,
) => void;
export function createUseClientOnLog<
  TLevel extends string,
  TLog extends ViteLogLike,
  TDefaultHandler extends (level: TLevel, log: TLog) => void,
>(
  previous: ViteOnLogHandler<TLevel, TLog, TDefaultHandler>,
): ViteOnLogHandler<TLevel, TLog, TDefaultHandler>;
export function createUseClientOnLog<
  TLevel extends string = string,
  TLog extends ViteLogLike = ViteLogLike,
  TDefaultHandler extends (level: TLevel, log: TLog) => void = (
    level: TLevel,
    log: TLog,
  ) => void,
>(
  previous?: ViteOnLogHandler<TLevel, TLog, TDefaultHandler> | undefined,
): ViteOnLogHandler<TLevel, TLog, TDefaultHandler>;
export function createUseClientOnLog(
  previous?: ViteOnLogHandler | undefined,
): ViteOnLogHandler {
  return (level, log, defaultHandler) => {
    if (isUseClientDirectiveWarning(log)) {
      return;
    }
    if (previous) {
      previous(level, log, defaultHandler);
      return;
    }
    defaultHandler(level, log);
  };
}

const WRAPPED_HANDLERS = new WeakSet<object>();

type OutputOnWarn = NonNullable<
  NonNullable<ViteBuildOptionsLike["rollupOptions"]>["onwarn"]
>;
type OutputOnLog = NonNullable<
  NonNullable<ViteBuildOptionsLike["rolldownOptions"]>["onLog"]
>;

function wrapOutputOnWarn(previousOnWarn: ViteInputOnWarn | undefined): OutputOnWarn {
  if (previousOnWarn && WRAPPED_HANDLERS.has(previousOnWarn)) {
    return previousOnWarn as unknown as OutputOnWarn;
  }
  const chainedOnWarn = createUseClientOnWarn(previousOnWarn);
  const wrapped: OutputOnWarn = (warning, defaultHandler) => {
    chainedOnWarn(
      warning as ViteConfigLogInput,
      defaultHandler as (warning: unknown) => void,
    );
  };
  WRAPPED_HANDLERS.add(wrapped);
  return wrapped;
}

function wrapOutputOnLog(previousOnLog: ViteInputOnLog | undefined): OutputOnLog {
  if (previousOnLog && WRAPPED_HANDLERS.has(previousOnLog)) {
    return previousOnLog as unknown as OutputOnLog;
  }
  const chainedOnLog = createUseClientOnLog(previousOnLog);
  const wrapped: OutputOnLog = (level, log, defaultHandler) => {
    chainedOnLog(
      level as ViteConfigLogLevel,
      log as ViteConfigLogInput,
      defaultHandler as (level: string, log: unknown) => void,
    );
  };
  WRAPPED_HANDLERS.add(wrapped);
  return wrapped;
}

function hasRolldownVersion(ctx: VitePluginHookContext): boolean {
  if (!ctx || typeof ctx !== "object" || !("meta" in ctx)) {
    return false;
  }
  const version = ctx.meta?.rolldownVersion;
  return typeof version === "string" && version.length > 0;
}

function buildUseClientConfigPatch(
  ctx: VitePluginHookContext,
  config: ViteUserConfigInputLike | undefined,
): ViteUserConfigLike {
  if (hasRolldownVersion(ctx)) {
    const previousOnLog =
      config?.build?.rolldownOptions?.onLog ??
      config?.build?.rollupOptions?.onLog;

    return {
      build: {
        rolldownOptions: {
          onLog: wrapOutputOnLog(previousOnLog),
        },
      },
    };
  }

  const previousOnWarn = config?.build?.rollupOptions?.onwarn;
  const previousRollupOnLog = config?.build?.rollupOptions?.onLog;

  return {
    build: {
      rollupOptions: {
        onwarn: wrapOutputOnWarn(previousOnWarn),
        ...(previousRollupOnLog ? { onLog: wrapOutputOnLog(previousRollupOnLog) } : {}),
      },
    },
  };
}

/**
 * Zero-dependency Vite 5/6/7/8 plugin that configures
 * `build.rolldownOptions.onLog` on Vite 8 (Rolldown) or
 * `build.rollupOptions.onwarn` (and `build.rollupOptions.onLog` when configured)
 * on Vite 5/6/7 (Rollup), across both root `config` and per-environment
 * `configEnvironment` (Vite 6/7/8 Environment API / SSR builds), to silence
 * benign React client-boundary directive warnings while chaining any existing
 * user-defined or earlier plugin handlers.
 */
export function abetaVitePlugin(options?: AbetaVitePluginOptions): AbetaVitePlugin {
  const suppressUseClientWarnings = options?.suppressUseClientWarnings ?? true;

  return {
    name: "@abeta.dev/core:vite",
    enforce: "post",
    config(
      this: VitePluginHookContext,
      userConfig?: ViteUserConfigInputLike,
    ): ViteUserConfigLike {
      if (!suppressUseClientWarnings) {
        return {};
      }
      return buildUseClientConfigPatch(this, userConfig);
    },
    configEnvironment(
      this: VitePluginHookContext,
      _name?: string,
      envConfig?: ViteUserConfigInputLike,
    ): ViteEnvironmentOptionsLike {
      if (!suppressUseClientWarnings) {
        return {};
      }
      return buildUseClientConfigPatch(this, envConfig);
    },
  };
}
