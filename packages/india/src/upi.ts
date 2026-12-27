/**
 * @file upi.ts — Pure India Unified Payments Interface (UPI) Utilities
 * NPCI-compliant payment URI formatting, UPI ID validation, and transaction parameter parsing.
 * 
 * 100% Pure: Zero React or DOM dependencies.
 * Safe for Node.js, Server Actions, Edge runtimes, and client bundles.
 */

export interface UpiPayOptions {
  /** Merchant or Payee Virtual Payment Address (e.g. merchant@upi, user@okhdfcbank) */
  upiId: string;
  /** Payee Name / Institute / Merchant Business Name (pn param) */
  payeeName?: string | undefined;
  /** Transaction amount in INR (am param) */
  amount?: number | undefined;
  /** Transaction note or purpose (tn param, max 120 chars) */
  transactionNote?: string | undefined;
  /** Currency code, standard is INR (cu param) */
  currency?: string | undefined;
  /** Transaction Reference ID (tr param) */
  transactionRef?: string | undefined;
  /** Merchant Category Code (mc param) */
  merchantCode?: string | undefined;
  /** Reference URL (url param) */
  refUrl?: string | undefined;
}

export interface UpiValidationResult {
  isValid: boolean;
  error?: string | undefined;
}

const UPI_USERNAME_REGEX = /^[a-zA-Z0-9._-]{2,64}$/;
const UPI_PSP_HANDLE_REGEX = /^[a-zA-Z0-9]{2,64}$/;

function isValidUpiAmountFormat(value: string): boolean {
  const parts = value.split(".");
  if (parts.length > 2) return false;
  const [whole, frac] = parts;
  if (!whole || !/^\d+$/.test(whole)) return false;
  if (frac !== undefined && !/^\d{1,2}$/.test(frac)) return false;
  return true;
}

function hasCrlf(value: string): boolean {
  return value.includes("\r") || value.includes("\n");
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

function safeHttpUrl(raw: string): string | null {
  if (typeof raw !== "string" || hasControlChars(raw)) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Validates whether a given string is a valid NPCI UPI VPA format.
 * Aligned with `go-fintech-india`'s `ValidateUPI`:
 * - Username: 2-64 chars `[a-zA-Z0-9._-]`, no leading/trailing/consecutive dots
 * - PSP Handle: 2-64 alphanumeric chars `[a-zA-Z0-9]`
 */
export function validateUpiId(upiId: string): UpiValidationResult {
  if (!upiId || typeof upiId !== "string") {
    return { isValid: false, error: "UPI ID cannot be empty" };
  }
  if (hasCrlf(upiId) || hasControlChars(upiId)) {
    return { isValid: false, error: "UPI ID must not contain control characters" };
  }

  const trimmed = upiId.trim();
  if (trimmed.length < 5) {
    return { isValid: false, error: "UPI ID is too short (min 5 characters)" };
  }

  if (trimmed.length > 256) {
    return { isValid: false, error: "UPI ID exceeds maximum length (256 characters)" };
  }

  if (!trimmed.includes("@")) {
    return { isValid: false, error: 'UPI ID must contain an "@" symbol (e.g. username@bank)' };
  }

  const parts = trimmed.split("@");
  if (parts.length !== 2) {
    return { isValid: false, error: 'UPI ID can contain only one "@" symbol' };
  }

  const [handle, psp] = parts;
  if (
    !handle ||
    !UPI_USERNAME_REGEX.test(handle) ||
    handle.startsWith(".") ||
    handle.endsWith(".") ||
    handle.includes("..")
  ) {
    return {
      isValid: false,
      error: "Invalid username prefix before @ (no leading, trailing, or consecutive dots)",
    };
  }

  if (!psp || !UPI_PSP_HANDLE_REGEX.test(psp)) {
    return { isValid: false, error: "Invalid bank/PSP handle after @ (must be 2-64 alphanumeric characters)" };
  }

  return { isValid: true };
}

function assertNoCrlfParams(values: Array<string | undefined>): void {
  for (const val of values) {
    if (typeof val === "string" && hasCrlf(val)) {
      throw new RangeError("UPI URI parameters must not contain CR or LF characters");
    }
  }
}

const MIN_UPI_AMOUNT = 0.01;
const MAX_UPI_AMOUNT = Math.floor(Number.MAX_SAFE_INTEGER / 100);

function assertValidUpiAmount(amount: number | undefined): void {
  if (amount === undefined) return;
  if (typeof amount !== "number" || !Number.isFinite(amount)) {
    throw new RangeError("UPI amount must be a finite number");
  }
  // A zero, negative, or sub-paisa amount must not be dropped into an open-amount QR or rounded up.
  if (amount < MIN_UPI_AMOUNT) {
    throw new RangeError("UPI amount must be at least 0.01; omit it for an open-amount request");
  }
  if (amount > MAX_UPI_AMOUNT) {
    throw new RangeError("UPI amount exceeds maximum supported decimal value");
  }
}

/**
 * Generates an NPCI-compliant `upi://pay` URI string.
 * Rejects an invalid VPA (`upiId`), CRLF injection, non-finite amounts (`Infinity`/`NaN`),
 * amounts below ₹0.01 (zero, negative, or sub-paisa), amounts above the safe decimal bound,
 * and non-http(s) `refUrl`s. Omit `amount` (leave it `undefined`) to create an open-amount
 * request where the payer types the amount.
 */
export function generateUpiPayUri({
  upiId,
  payeeName,
  amount,
  transactionNote,
  currency = "INR",
  transactionRef,
  merchantCode,
  refUrl,
}: UpiPayOptions): string {
  assertNoCrlfParams([
    upiId,
    payeeName,
    transactionNote,
    currency,
    transactionRef,
    merchantCode,
    refUrl,
  ]);

  assertValidUpiAmount(amount);

  const vpa = validateUpiId(upiId);
  if (!vpa.isValid) {
    throw new RangeError(`Invalid UPI ID: ${vpa.error ?? "unknown error"}`);
  }

  const cleanUpi = upiId.trim();
  const params: string[] = [`pa=${encodeURIComponent(cleanUpi)}`];

  if (payeeName) {
    params.push(`pn=${encodeURIComponent(payeeName.trim())}`);
  }

  if (merchantCode) {
    params.push(`mc=${encodeURIComponent(merchantCode.trim())}`);
  }

  if (transactionRef) {
    params.push(`tr=${encodeURIComponent(transactionRef.trim())}`);
  }

  if (transactionNote) {
    // Truncate note to 120 characters per NPCI standard
    const cleanNote = transactionNote.trim().slice(0, 120);
    params.push(`tn=${encodeURIComponent(cleanNote)}`);
  }

  if (typeof amount === "number") {
    params.push(`am=${amount.toFixed(2)}`);
  }

  params.push(`cu=${encodeURIComponent(currency.trim().toUpperCase())}`);

  if (refUrl && refUrl.trim().length > 0) {
    const safeUrl = safeHttpUrl(refUrl);
    if (!safeUrl) {
      throw new RangeError("UPI refUrl must be a valid http or https URL");
    }
    params.push(`url=${encodeURIComponent(safeUrl)}`);
  }

  return `upi://pay?${params.join("&")}`;
}

function parsePositiveUpiAmount(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!isValidUpiAmountFormat(trimmed)) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * Parses an existing `upi://pay?...` or `upi://pay/?...` URI back into structured parameters.
 */
export function parseUpiPayUri(uri: string): UpiPayOptions | null {
  if (!uri || typeof uri !== "string" || hasCrlf(uri)) {
    return null;
  }

  const prefixMatch = /^upi:\/\/pay\/?\?(.*)$/i.exec(uri.trim());
  if (!prefixMatch) {
    return null;
  }

  try {
    const queryString = prefixMatch[1] ?? "";
    const searchParams = new URLSearchParams(queryString);

    const upiId = searchParams.get("pa");
    if (!upiId || hasCrlf(upiId)) return null;

    const payeeName = searchParams.get("pn") || undefined;
    const amount = parsePositiveUpiAmount(searchParams.get("am"));
    const transactionNote = searchParams.get("tn") || undefined;
    const currency = searchParams.get("cu") || "INR";
    const transactionRef = searchParams.get("tr") || undefined;
    const merchantCode = searchParams.get("mc") || undefined;
    const rawRefUrl = searchParams.get("url");
    const refUrl = rawRefUrl ? safeHttpUrl(rawRefUrl) ?? undefined : undefined;

    return {
      upiId,
      payeeName,
      amount,
      transactionNote,
      currency,
      transactionRef,
      merchantCode,
      refUrl,
    };
  } catch {
    return null;
  }
}
