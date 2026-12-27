/**
 * @file validators.ts — Universal field validation patterns & pure helpers.
 *
 * 100% Pure: Zero React, zero DOM, and zero `'use client'` directive.
 * All regex constants and validator helpers are exported for both server/RSC
 * validation and client form integration (react-hook-form, zod, plain forms).
 */

export type ValidationLanguage = "en" | "hi";

// ─── Regex Patterns ──────────────────────────────────────────────────────────

/** Standard email address (RFC 5322 compatible, safe from ReDoS backtracking) */
export const REGEX_EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

/** International phone number (E.164 compatible: optional +, 7 to 15 digits) */
export const REGEX_PHONE = /^\+?[1-9]\d{6,14}$/;

/** Universal postal / ZIP code (3 to 10 alphanumeric characters with optional hyphens/spaces) */
export const REGEX_POSTAL_CODE = /^[A-Za-z0-9\s-]{3,10}$/;

/** Generic tax identification number (EIN, VAT, ABN, etc.: 6 to 20 alphanumeric characters) */
export const REGEX_TAX_ID = /^[A-Za-z0-9\s-]{6,20}$/;

/** International Bank Account / IBAN number (6 to 34 alphanumeric characters) */
export const REGEX_BANK_ACCOUNT = /^[A-Za-z0-9]{6,34}$/;

/** Bank routing transit code / SWIFT / BIC (4 to 11 alphanumeric characters) */
export const REGEX_ROUTING_CODE = /^[A-Za-z0-9]{4,11}$/;

/** Web URL (http or https) */
export const REGEX_URL = /^https?:\/\/[^\s/$.?#].[^\s]*$/i;

// ─── Error Messages ───────────────────────────────────────────────────────────

export const VALIDATION_MESSAGES = {
  email: "Enter a valid email address",
  phone: "Enter a valid international phone number",
  postalCode: "Enter a valid postal or ZIP code",
  taxId: "Enter a valid tax identification number",
  bankAccount: "Enter a valid bank account or IBAN number",
  routingCode: "Enter a valid routing code or SWIFT/BIC",
  url: "Enter a valid URL (e.g. https://example.com)",
} as const;

export const VALIDATION_MESSAGES_HI = {
  email: "कृपया एक वैध ईमेल पता दर्ज करें (उदा. user@example.com)",
  phone: "कृपया एक वैध अंतर्राष्ट्रीय फ़ोन नंबर दर्ज करें",
  postalCode: "कृपया एक वैध पिन या पोस्टल कोड दर्ज करें",
  taxId: "कृपया एक वैध कर पहचान संख्या (Tax ID) दर्ज करें",
  bankAccount: "कृपया एक वैध बैंक खाता या IBAN संख्या दर्ज करें",
  routingCode: "कृपया एक वैध रूटिंग कोड या SWIFT/BIC दर्ज करें",
  url: "कृपया एक वैध URL दर्ज करें (उदा. https://example.com)",
} as const;

export interface ValidationOptions {
  language?: ValidationLanguage | undefined;
}

export interface ValidationResult {
  isValid: boolean;
  error?: string | undefined;
}

const trimStr = (value?: string | null): string =>
  typeof value === "string" ? value.trim() : "";

const pickMsg = (
  options: ValidationOptions | undefined,
  en: string,
  hi: string
): string => (options?.language === "hi" ? hi : en);

function failResult<T extends Record<string, unknown>>(
  options: ValidationOptions | undefined,
  en: string,
  hi: string,
  extra?: T
): ValidationResult & T {
  return { isValid: false, error: pickMsg(options, en, hi), ...(extra as T) };
}

// ─── Normalizers & Quick Boolean Checkers ────────────────────────────────────

/**
 * Extracts digits from a phone string and normalizes Indian mobile numbers.
 * Handles '+91', leading '0', spaces, hyphens, and brackets.
 */
export function cleanPhoneNumber(phone: string): string {
  if (!phone || typeof phone !== "string") return "";
  let digits = phone.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits;
}

/**
 * Fast RFC-5322 regex check for email.
 */
export function isValidEmail(email: string): boolean {
  const trimmed = trimStr(email);
  return trimmed.length >= 5 && trimmed.length <= 254 && REGEX_EMAIL.test(trimmed);
}

/**
 * Fast boolean phone check. Supports 'IN' (10 digits starting 6-9) or 'INTL' (7-15 digits).
 */
export function isValidPhone(phone: string, mode: "IN" | "INTL" = "INTL"): boolean {
  const cleaned = cleanPhoneNumber(phone);
  if (!cleaned) return false;
  return mode === "IN"
    ? cleaned.length === 10 && /^[6-9]\d{9}$/.test(cleaned)
    : cleaned.length >= 7 && cleaned.length <= 15;
}

// ─── Validator Functions ──────────────────────────────────────────────────────

const createPatternValidator =
  (
    re: RegExp,
    reqEn: string,
    reqHi: string,
    badEn: string,
    badHi: string,
    strip?: RegExp,
    maxLength?: number
  ) =>
  (value?: string | null, options: ValidationOptions = {}): string | undefined => {
    let v = trimStr(value);
    if (strip) v = v.replace(strip, "");
    if (!v) return pickMsg(options, `${reqEn} is required`, `${reqHi} आवश्यक है`);
    if (maxLength !== undefined && v.length > maxLength) {
      return pickMsg(options, badEn, badHi);
    }
    if (!re.test(v)) return pickMsg(options, badEn, badHi);
    return undefined;
  };

/** Returns undefined if valid, or an error string if invalid. */
export const validateEmail = /* @__PURE__ */ createPatternValidator(
  REGEX_EMAIL,
  "Email address",
  "ईमेल पता",
  VALIDATION_MESSAGES.email,
  VALIDATION_MESSAGES_HI.email,
  undefined,
  254
);

export const validatePhone = /* @__PURE__ */ createPatternValidator(
  REGEX_PHONE,
  "Phone number",
  "फ़ोन नंबर",
  VALIDATION_MESSAGES.phone,
  VALIDATION_MESSAGES_HI.phone,
  /[\s()-]/g
);

export const validatePostalCode = /* @__PURE__ */ createPatternValidator(
  REGEX_POSTAL_CODE,
  "Postal code",
  "पोस्टल कोड",
  VALIDATION_MESSAGES.postalCode,
  VALIDATION_MESSAGES_HI.postalCode
);

export const validateTaxId = /* @__PURE__ */ createPatternValidator(
  REGEX_TAX_ID,
  "Tax ID",
  "टैक्स आईडी",
  VALIDATION_MESSAGES.taxId,
  VALIDATION_MESSAGES_HI.taxId
);

export const validateBankAccount = /* @__PURE__ */ createPatternValidator(
  REGEX_BANK_ACCOUNT,
  "Bank account number",
  "बैंक खाता संख्या",
  VALIDATION_MESSAGES.bankAccount,
  VALIDATION_MESSAGES_HI.bankAccount,
  /\s/g
);

export const validateRoutingCode = /* @__PURE__ */ createPatternValidator(
  REGEX_ROUTING_CODE,
  "Routing code",
  "रूटिंग कोड",
  VALIDATION_MESSAGES.routingCode,
  VALIDATION_MESSAGES_HI.routingCode
);

export const validateUrl = /* @__PURE__ */ createPatternValidator(
  REGEX_URL,
  "URL",
  "URL",
  VALIDATION_MESSAGES.url,
  VALIDATION_MESSAGES_HI.url,
  undefined,
  2048
);

// ─── Extended Structural Form Validators ─────────────────────────────────────

/**
 * Validates passwords for account authentication and creation.
 */
export function validatePassword(
  password?: string | null,
  options: {
    minLength?: number | undefined;
    language?: ValidationLanguage | undefined;
  } = {}
): ValidationResult & { strength: "weak" | "medium" | "strong" } {
  const minLength = options.minLength ?? 8;
  const pass = trimStr(password);
  const weak = { strength: "weak" as const };

  if (!pass) return failResult(options, "Password is required.", "पासवर्ड आवश्यक है।", weak);
  if (pass.length < minLength) {
    return failResult(
      options,
      `Password must be at least ${minLength} characters long.`,
      `पासवर्ड कम से कम ${minLength} अक्षरों का होना चाहिए।`,
      weak
    );
  }
  if (!/[a-zA-Z]/.test(pass) || !/\d/.test(pass)) {
    return failResult(
      options,
      "Password must contain at least one letter and one number.",
      "पासवर्ड में कम से कम एक अक्षर और एक अंक होना चाहिए।",
      weak
    );
  }

  let strength: "weak" | "medium" | "strong" = "weak";
  if (pass.length >= 10 && /[^a-zA-Z0-9]/.test(pass)) {
    strength = "strong";
  } else if (pass.length >= 8) {
    strength = "medium";
  }
  return { isValid: true, strength };
}

/**
 * Validates a required text field with minimum and maximum length bounds.
 */
export function validateRequired(
  value: string | null | undefined,
  fieldName: string,
  minLength = 1,
  maxLength?: number,
  options: { language?: ValidationLanguage | undefined } = {}
): ValidationResult & { value: string } {
  const trimmed = trimStr(value);
  const extra = { value: trimmed };

  if (!trimmed || trimmed.length < minLength) {
    return minLength > 1
      ? failResult(
          options,
          `${fieldName} must be at least ${minLength} characters long.`,
          `${fieldName} कम से कम ${minLength} अक्षरों का होना चाहिए।`,
          extra
        )
      : failResult(options, `${fieldName} is required.`, `${fieldName} आवश्यक है।`, extra);
  }

  if (maxLength && trimmed.length > maxLength) {
    return failResult(
      options,
      `${fieldName} cannot exceed ${maxLength} characters.`,
      `${fieldName} ${maxLength} अक्षरों से अधिक नहीं हो सकता।`,
      extra
    );
  }

  return { isValid: true, value: trimmed };
}

/**
 * Validates a positive numeric value (e.g., fee amount, capacity, price).
 */
export function validatePositiveNumber(
  value?: number | string | null,
  fieldName: string = "Value",
  options: {
    allowZero?: boolean | undefined;
    min?: number | undefined;
    max?: number | undefined;
    language?: ValidationLanguage | undefined;
  } = {}
): ValidationResult & { numberValue: number } {
  if (value === null || value === undefined || (typeof value === "string" && !value.trim())) {
    return failResult(options, `${fieldName} is required.`, `${fieldName} आवश्यक है।`, {
      numberValue: 0,
    });
  }

  const num = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isFinite(num)) {
    return failResult(
      options,
      `${fieldName} must be a valid number.`,
      `${fieldName} एक वैध संख्या होनी चाहिए।`,
      { numberValue: 0 }
    );
  }

  const extra = { numberValue: num };
  if (options.allowZero && num < 0) {
    return failResult(
      options,
      `${fieldName} must be 0 or greater.`,
      `${fieldName} 0 या उससे अधिक होना चाहिए।`,
      extra
    );
  }
  if (!options.allowZero && num <= 0) {
    return failResult(
      options,
      `${fieldName} must be greater than 0.`,
      `${fieldName} 0 से अधिक होना चाहिए।`,
      extra
    );
  }
  if (options.min !== undefined && num < options.min) {
    return failResult(
      options,
      `${fieldName} must be at least ${options.min}.`,
      `${fieldName} कम से कम ${options.min} होना चाहिए।`,
      extra
    );
  }
  if (options.max !== undefined && num > options.max) {
    return failResult(
      options,
      `${fieldName} cannot exceed ${options.max}.`,
      `${fieldName} ${options.max} से अधिक नहीं हो सकता।`,
      extra
    );
  }

  return { isValid: true, numberValue: num };
}

const createRangeValidator =
  (strict: boolean, unitEn: string, unitHi: string, orderEn: string, orderHi: string) =>
  (
    startVal?: string | null,
    endVal?: string | null,
    options: { language?: ValidationLanguage | undefined } = {}
  ): ValidationResult => {
    const start = trimStr(startVal);
    const end = trimStr(endVal);
    if (!start) {
      return failResult(options, `Start ${unitEn} is required.`, `प्रारंभ ${unitHi} आवश्यक है।`);
    }
    if (!end) {
      return failResult(options, `End ${unitEn} is required.`, `समाप्ति ${unitHi} आवश्यक है।`);
    }
    if (strict ? start >= end : start > end) {
      return failResult(options, orderEn, orderHi);
    }
    return { isValid: true };
  };

/**
 * Validates that a date range is chronological (startDate <= endDate).
 */
export const validateDateRange = /* @__PURE__ */ createRangeValidator(
  false,
  "date",
  "तिथि",
  "End date must be on or after the start date.",
  "समाप्ति तिथि प्रारंभ तिथि के बाद या बराबर होनी चाहिए।"
);

/**
 * Validates that a time range is chronological (startTime < endTime).
 */
export const validateTimeRange = /* @__PURE__ */ createRangeValidator(
  true,
  "time",
  "समय",
  "End time must be chronologically after the start time.",
  "समाप्ति समय प्रारंभ समय के बाद होना चाहिए।"
);
