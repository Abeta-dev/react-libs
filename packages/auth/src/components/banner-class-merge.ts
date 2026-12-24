import { clsx } from 'clsx';

export type ImpersonationBannerPlacement = 'top' | 'bottom' | 'inline';

const TEXT_SIZE_TOKENS = new Set([
  'text-xs',
  'text-sm',
  'text-base',
  'text-lg',
  'text-xl',
  'text-2xl',
  'text-3xl',
  'text-4xl',
  'text-5xl',
  'text-6xl',
  'text-7xl',
  'text-8xl',
  'text-9xl',
]);

const TEXT_NON_COLOR_TOKENS = new Set([
  'text-left',
  'text-center',
  'text-right',
  'text-justify',
  'text-start',
  'text-end',
  'text-wrap',
  'text-nowrap',
  'text-balance',
  'text-pretty',
  'text-ellipsis',
  'text-clip',
]);

const BG_NON_COLOR_EXACT = new Set([
  'bg-none',
  'bg-auto',
  'bg-cover',
  'bg-contain',
  'bg-fixed',
  'bg-local',
  'bg-scroll',
  'bg-no-repeat',
  'bg-repeat',
  'bg-repeat-x',
  'bg-repeat-y',
  'bg-repeat-round',
  'bg-repeat-space',
  'bg-bottom',
  'bg-bottom-left',
  'bg-bottom-right',
  'bg-center',
  'bg-left',
  'bg-left-bottom',
  'bg-left-top',
  'bg-right',
  'bg-right-bottom',
  'bg-right-top',
  'bg-top',
  'bg-top-left',
  'bg-top-right',
]);

const BG_NON_COLOR_PREFIXES = [
  'bg-clip-',
  'bg-origin-',
  'bg-blend-',
  'bg-size-',
  'bg-position-',
  'bg-[length:',
  'bg-(length:',
  'bg-[position:',
  'bg-(position:',
  'bg-[image:',
  'bg-(image:',
  'bg-[url(',
];

const BORDER_NON_COLOR_EXACT = new Set([
  'border',
  'border-x',
  'border-y',
  'border-t',
  'border-r',
  'border-b',
  'border-l',
  'border-s',
  'border-e',
  'border-solid',
  'border-dashed',
  'border-dotted',
  'border-double',
  'border-hidden',
  'border-none',
  'border-collapse',
  'border-separate',
]);

const BORDER_SIDE_PREFIXES = new Set(['x', 'y', 't', 'r', 'b', 'l', 's', 'e']);

function isDecimalNumber(value: string): boolean {
  if (value.length === 0) return false;
  let seenDot = false;
  let seenDigit = false;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value.charCodeAt(i);
    if (ch >= 48 && ch <= 57) {
      seenDigit = true;
    } else if (ch === 46 && !seenDot) {
      seenDot = true;
    } else {
      return false;
    }
  }
  return seenDigit;
}

function isArbitraryNumericBracket(rest: string): boolean {
  if (!rest.startsWith('[')) return false;
  const first = rest.charCodeAt(1);
  if (first >= 48 && first <= 57) return true;
  const second = rest.charCodeAt(2);
  return first === 46 && second >= 48 && second <= 57;
}

function isBorderWidthToken(token: string): boolean {
  let rest = token.slice(7);
  if (rest.length >= 2 && rest.charCodeAt(1) === 45 && BORDER_SIDE_PREFIXES.has(rest.charAt(0))) {
    rest = rest.slice(2);
  }
  return (
    isDecimalNumber(rest) ||
    rest.startsWith('[length:') ||
    rest.startsWith('(length:') ||
    isArbitraryNumericBracket(rest)
  );
}

const ROUNDED_ALL_EXACT = new Set([
  'rounded',
  'rounded-none',
  'rounded-xs',
  'rounded-sm',
  'rounded-md',
  'rounded-lg',
  'rounded-xl',
  'rounded-2xl',
  'rounded-3xl',
  'rounded-4xl',
  'rounded-full',
]);

interface CallerClassOverrides {
  hasBg: boolean;
  hasTextColor: boolean;
  hasTextSize: boolean;
  hasBorderColor: boolean;
  hasRounded: boolean;
}

function hasVariantPrefix(raw: string): boolean {
  let bracketDepth = 0;
  let parenDepth = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw.charCodeAt(i);
    if (ch === 91) bracketDepth += 1;
    else if (ch === 93) bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === 40) parenDepth += 1;
    else if (ch === 41) parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === 58 && bracketDepth === 0 && parenDepth === 0) return true;
  }
  return false;
}

function stripImportantModifier(token: string): string {
  let cleaned = token;
  if (cleaned.startsWith('!')) cleaned = cleaned.slice(1);
  if (cleaned.endsWith('!')) cleaned = cleaned.slice(0, -1);
  return cleaned;
}

function stripModifierSlash(token: string): string {
  let bracketDepth = 0;
  let parenDepth = 0;
  for (let i = 0; i < token.length; i += 1) {
    const ch = token.charCodeAt(i);
    if (ch === 91) bracketDepth += 1;
    else if (ch === 93) bracketDepth = Math.max(0, bracketDepth - 1);
    else if (ch === 40) parenDepth += 1;
    else if (ch === 41) parenDepth = Math.max(0, parenDepth - 1);
    else if (ch === 47 && bracketDepth === 0 && parenDepth === 0) {
      return token.slice(0, i);
    }
  }
  return token;
}

function isTextSizeToken(token: string): boolean {
  const base = stripModifierSlash(token);
  return (
    TEXT_SIZE_TOKENS.has(base) ||
    base.startsWith('text-[length:') ||
    base.startsWith('text-(length:') ||
    (base.startsWith('text-') && isArbitraryNumericBracket(base.slice(5)))
  );
}

function isTextColorToken(token: string): boolean {
  return (
    token.startsWith('text-') &&
    !TEXT_NON_COLOR_TOKENS.has(token) &&
    token !== 'text-shadow' &&
    !token.startsWith('text-shadow-') &&
    !isTextSizeToken(token)
  );
}

function isBgColorToken(token: string): boolean {
  return (
    token.startsWith('bg-') &&
    !BG_NON_COLOR_EXACT.has(token) &&
    !BG_NON_COLOR_PREFIXES.some((prefix) => token.startsWith(prefix))
  );
}

function isBorderColorToken(token: string): boolean {
  if (
    !token.startsWith('border-') ||
    BORDER_NON_COLOR_EXACT.has(token) ||
    token.startsWith('border-spacing')
  ) {
    return false;
  }
  return !isBorderWidthToken(token);
}

function isRoundedAllToken(token: string): boolean {
  return (
    ROUNDED_ALL_EXACT.has(token) ||
    token.startsWith('rounded-[') ||
    token.startsWith('rounded-(')
  );
}

function detectCallerClassOverrides(className: string | undefined): CallerClassOverrides {
  const overrides: CallerClassOverrides = {
    hasBg: false,
    hasTextColor: false,
    hasTextSize: false,
    hasBorderColor: false,
    hasRounded: false,
  };
  if (!className) return overrides;

  for (const raw of className.split(/\s+/)) {
    if (!raw || hasVariantPrefix(raw)) continue;
    const token = stripImportantModifier(raw);
    if (!token) continue;
    if (isBgColorToken(token)) overrides.hasBg = true;
    else if (isTextSizeToken(token)) overrides.hasTextSize = true;
    else if (isTextColorToken(token)) overrides.hasTextColor = true;
    else if (isBorderColorToken(token)) overrides.hasBorderColor = true;
    else if (isRoundedAllToken(token)) overrides.hasRounded = true;
  }
  return overrides;
}

function getPlacementClass(placement: ImpersonationBannerPlacement, omitRounded: boolean): string {
  switch (placement) {
    case 'top':
      return 'sticky top-0 z-50 border-b';
    case 'bottom':
      return clsx(
        'fixed inset-x-4 bottom-4 z-50 border shadow-lg sm:inset-x-auto sm:left-1/2 sm:max-w-3xl sm:-translate-x-1/2',
        !omitRounded && 'rounded-xl'
      );
    case 'inline':
    default:
      return 'border-b';
  }
}

export function buildBannerClassName(
  placement: ImpersonationBannerPlacement,
  isFullAccess: boolean,
  className: string | undefined
): string {
  const overrides = detectCallerClassOverrides(className);
  return clsx(
    'flex flex-col gap-2 px-4 py-2',
    !overrides.hasTextSize && 'text-sm',
    !overrides.hasTextColor && 'text-foreground',
    getPlacementClass(placement, overrides.hasRounded),
    !overrides.hasBorderColor && (isFullAccess ? 'border-destructive/40' : 'border-warning/40'),
    !overrides.hasBg && (isFullAccess ? 'bg-destructive/10' : 'bg-warning/15'),
    className
  );
}
