/**
 * @file validators.ts — India statutory validation patterns & checksum helpers.
 *
 * 100% standalone & pure: zero React, zero DOM, and zero cross-package source leaks.
 * Implements ISO/IEC 7064 Mod-36 check-character verification for Indian GSTINs
 * alongside PAN, IFSC, Indian mobile, FSSAI, bank account, and PIN code validators.
 */

export type ValidationLanguage = "en" | "hi";

/**
 * Extracts digits from a phone string and normalizes Indian mobile numbers.
 * Handles `+91`, leading `0`, spaces, hyphens, and parentheses.
 */
export function cleanPhoneNumber(phone: string): string {
  if (!phone || typeof phone !== "string") return "";
  let digits = phone.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits;
}

export const GSTIN_ALPHABET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/**
 * Official 2-digit Indian GST jurisdiction state/UT codes:
 * `01`–`38` (States & Union Territories), `97` (Other Territory), `99` (Centre Jurisdiction).
 */
export const VALID_GSTIN_STATE_CODES: ReadonlySet<string> = new Set([
  "01", "02", "03", "04", "05", "06", "07", "08", "09", "10",
  "11", "12", "13", "14", "15", "16", "17", "18", "19", "20",
  "21", "22", "23", "24", "25", "26", "27", "28", "29", "30",
  "31", "32", "33", "34", "35", "36", "37", "38", "97", "99",
]);

export function isValidGSTINStateCode(stateCode: string): boolean {
  return typeof stateCode === "string" && VALID_GSTIN_STATE_CODES.has(stateCode.trim());
}

export const REGEX_GSTIN =
  /^(?:0[1-9]|[12]\d|3[0-8]|97|99)[A-Z]{3}[ABCFGHLJPT][A-Z]\d{4}[A-Z][1-9A-Z]Z[\dA-Z]$/;
export const REGEX_PAN = /^[A-Z]{3}[ABCFGHLJPT][A-Z]\d{4}[A-Z]$/;
export const REGEX_PHONE_IN = /^[6-9]\d{9}$/;
export const REGEX_IFSC = /^[A-Z]{4}0[A-Z\d]{6}$/;
export const REGEX_BANK_ACCOUNT_IN = /^\d{9,18}$/;
export const REGEX_FSSAI = /^\d{14}$/;
export const REGEX_PINCODE = /^[1-9]\d{5}$/;

export const VALIDATION_MESSAGES_IN = {
  gstin: "Enter a valid 15-character GSTIN (e.g. 27AAPFU0939F1ZV)",
  gstinChecksum: "Invalid GSTIN check digit (failed ISO/IEC 7064 Mod-36 checksum)",
  pan: "Enter a valid 10-character PAN (e.g. AADCA1234D)",
  phone: "Enter a valid 10-digit Indian mobile number",
  ifsc: "Enter a valid IFSC code (e.g. HDFC0001234)",
  bankAccount: "Account number must be 9–18 digits",
  fssai: "FSSAI license must be exactly 14 digits",
  pincode: "Enter a valid 6-digit pincode",
} as const;

export const VALIDATION_MESSAGES_IN_HI = {
  gstin: "कृपया एक वैध 15-अक्षरों का GSTIN दर्ज करें (उदा. 27AAPFU0939F1ZV)",
  gstinChecksum: "अमान्य GSTIN चेक अंक (ISO/IEC 7064 Mod-36 चेकसम विफल)",
  pan: "कृपया एक वैध 10-अक्षरों का PAN दर्ज करें (उदा. AADCA1234D)",
  phone: "भारतीय मोबाइल नंबर 10 अंकों का और 6, 7, 8 या 9 से शुरू होना चाहिए",
  ifsc: "कृपया एक वैध IFSC कोड दर्ज करें (उदा. HDFC0001234)",
  bankAccount: "बैंक खाता संख्या 9 से 18 अंकों की होनी चाहिए",
  fssai: "FSSAI लाइसेंस संख्या ठीक 14 अंकों की होनी चाहिए",
  pincode: "कृपया एक वैध 6-अंकों का पिनकोड दर्ज करें",
} as const;

export interface IndiaValidationOptions {
  language?: ValidationLanguage | undefined;
  /**
   * Verify the 15th GSTIN check character using ISO/IEC 7064 Mod-36.
   * Defaults to `true`. Set `false` only for legacy format-only validation.
   */
  verifyChecksum?: boolean | undefined;
}

/**
 * Computes the official 15th GSTIN check character from its 14-character prefix
 * using the GSTN / ISO/IEC 7064 Mod-36 weighted Luhn-like algorithm.
 * Returns `null` if the prefix is not 14 alphanumeric base-36 characters.
 */
export function computeGSTINCheckDigit(prefix14: string): string | null {
  if (typeof prefix14 !== "string") return null;
  const normalized = prefix14.trim().toUpperCase();
  if (normalized.length !== 14) return null;

  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    const codePoint = GSTIN_ALPHABET.indexOf(normalized.charAt(i));
    if (codePoint === -1) return null;
    const factor = i % 2 === 0 ? 1 : 2;
    const product = codePoint * factor;
    const quotient = Math.floor(product / 36);
    const remainder = product % 36;
    sum += quotient + remainder;
  }

  const checkCodePoint = (36 - (sum % 36)) % 36;
  return GSTIN_ALPHABET.charAt(checkCodePoint);
}

/**
 * Returns `true` when `value` matches `REGEX_GSTIN` AND its 15th character equals
 * the computed ISO/IEC 7064 Mod-36 check character.
 */
export function isValidGSTINChecksum(value?: string | null): boolean {
  const v = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (!REGEX_GSTIN.test(v) || !isValidGSTINStateCode(v.slice(0, 2))) return false;
  const expected = computeGSTINCheckDigit(v.slice(0, 14));
  return expected !== null && v.charAt(14) === expected;
}

export function validateGSTIN(
  value?: string | null,
  options: IndiaValidationOptions = {}
): string | undefined {
  const v = typeof value === "string" ? value.trim().toUpperCase() : "";
  const lang = options.language ?? "en";
  if (!v) return lang === "hi" ? "GST नंबर आवश्यक है" : "GST Number is required";
  if (!REGEX_GSTIN.test(v) || !isValidGSTINStateCode(v.slice(0, 2))) {
    return lang === "hi" ? VALIDATION_MESSAGES_IN_HI.gstin : VALIDATION_MESSAGES_IN.gstin;
  }
  if (options.verifyChecksum !== false && !isValidGSTINChecksum(v)) {
    return lang === "hi"
      ? VALIDATION_MESSAGES_IN_HI.gstinChecksum
      : VALIDATION_MESSAGES_IN.gstinChecksum;
  }
  return undefined;
}

export function validatePAN(
  value?: string | null,
  options: IndiaValidationOptions = {}
): string | undefined {
  const v = typeof value === "string" ? value.trim().toUpperCase() : "";
  const lang = options.language ?? "en";
  if (!v) return lang === "hi" ? "PAN नंबर आवश्यक है" : "PAN Number is required";
  if (!REGEX_PAN.test(v)) {
    return lang === "hi" ? VALIDATION_MESSAGES_IN_HI.pan : VALIDATION_MESSAGES_IN.pan;
  }
  return undefined;
}

export function validatePhoneIN(
  value?: string | null,
  options: IndiaValidationOptions = {}
): string | undefined {
  const raw = typeof value === "string" ? value.trim() : "";
  const lang = options.language ?? "en";
  if (!raw) return lang === "hi" ? "फ़ोन नंबर आवश्यक है" : "Phone number is required";

  const cleaned = cleanPhoneNumber(raw);
  if (!cleaned || cleaned.length !== 10 || !REGEX_PHONE_IN.test(cleaned)) {
    return lang === "hi" ? VALIDATION_MESSAGES_IN_HI.phone : VALIDATION_MESSAGES_IN.phone;
  }
  return undefined;
}

export function validateIFSC(
  value?: string | null,
  options: IndiaValidationOptions = {}
): string | undefined {
  const v = typeof value === "string" ? value.trim().toUpperCase() : "";
  const lang = options.language ?? "en";
  if (!v) return lang === "hi" ? "IFSC कोड आवश्यक है" : "IFSC code is required";
  if (!REGEX_IFSC.test(v)) {
    return lang === "hi" ? VALIDATION_MESSAGES_IN_HI.ifsc : VALIDATION_MESSAGES_IN.ifsc;
  }
  return undefined;
}

export function validateBankAccountIN(
  value?: string | null,
  options: IndiaValidationOptions = {}
): string | undefined {
  const v = typeof value === "string" ? value.trim().replace(/\s/g, "") : "";
  const lang = options.language ?? "en";
  if (!v) return lang === "hi" ? "बैंक खाता संख्या आवश्यक है" : "Account number is required";
  if (!REGEX_BANK_ACCOUNT_IN.test(v) || /^0+$/.test(v)) {
    return lang === "hi"
      ? VALIDATION_MESSAGES_IN_HI.bankAccount
      : VALIDATION_MESSAGES_IN.bankAccount;
  }
  return undefined;
}

export function validateFSSAI(
  value?: string | null,
  options: IndiaValidationOptions = {}
): string | undefined {
  const v = typeof value === "string" ? value.trim() : "";
  const lang = options.language ?? "en";
  if (!v) {
    return lang === "hi"
      ? "FSSAI लाइसेंस संख्या आवश्यक है"
      : "FSSAI license number is required";
  }
  if (!REGEX_FSSAI.test(v)) {
    return lang === "hi" ? VALIDATION_MESSAGES_IN_HI.fssai : VALIDATION_MESSAGES_IN.fssai;
  }
  return undefined;
}

export function validatePincode(
  value?: string | null,
  options: IndiaValidationOptions = {}
): string | undefined {
  const v = typeof value === "string" ? value.trim() : "";
  const lang = options.language ?? "en";
  if (!v) return lang === "hi" ? "पिनकोड आवश्यक है" : "Pincode is required";
  if (!REGEX_PINCODE.test(v)) {
    return lang === "hi" ? VALIDATION_MESSAGES_IN_HI.pincode : VALIDATION_MESSAGES_IN.pincode;
  }
  return undefined;
}
