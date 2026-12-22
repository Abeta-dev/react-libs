import { describe, it, expect } from "vitest";
import * as coreRoot from "../index";
import * as coreUtils from "../utils";
import {
  cleanPhoneNumber,
  isValidEmail,
  isValidPhone,
  validateDateRange,
  validateEmail,
  validatePassword,
  validatePositiveNumber,
  validateRequired,
  validateTimeRange,
  validateUrl,
  type ValidationLanguage,
  type ValidationResult,
} from "../utils/validators";

describe("@abeta.dev/core validators", () => {
  it("exports all 7 generic validators from both @abeta.dev/core and @abeta.dev/core/utils", () => {
    const expectedFns = [
      "isValidEmail",
      "isValidPhone",
      "validateRequired",
      "validatePositiveNumber",
      "validateDateRange",
      "validateTimeRange",
      "validatePassword",
    ] as const;

    for (const fn of expectedFns) {
      expect(typeof coreRoot[fn]).toBe("function");
      expect(typeof coreUtils[fn]).toBe("function");
      expect(coreRoot[fn]).toBe(coreUtils[fn]);
    }
  });

  it("validates email addresses with length bounds and whitespace trimming", () => {
    expect(isValidEmail("user@example.com")).toBe(true);
    expect(isValidEmail("  first.last+tag@sub.domain.co  ")).toBe(true);
    expect(isValidEmail("a@b.co")).toBe(true);
    expect(isValidEmail("")).toBe(false);
    expect(isValidEmail("not-an-email")).toBe(false);
    expect(isValidEmail("a@b.c")).toBe(false);
    expect(isValidEmail(`${"a".repeat(250)}@example.com`)).toBe(false);
    expect(validateEmail("user@example.com")).toBeUndefined();
    expect(validateEmail(`a@${".".repeat(5_000)}!`)).toBeDefined();
    expect(validateUrl(`https://example.com/${"a".repeat(2_050)}`)).toBeDefined();
  });

  it("normalizes and validates IN and INTL phone numbers", () => {
    expect(cleanPhoneNumber("+91 (98765) 43210")).toBe("9876543210");
    expect(cleanPhoneNumber("09876543210")).toBe("9876543210");
    expect(cleanPhoneNumber("")).toBe("");

    expect(isValidPhone("9876543210", "IN")).toBe(true);
    expect(isValidPhone("+91 98765-43210", "IN")).toBe(true);
    expect(isValidPhone("5876543210", "IN")).toBe(false);
    expect(isValidPhone("12345", "IN")).toBe(false);

    expect(isValidPhone("+1 (415) 555-2671")).toBe(true);
    expect(isValidPhone("+44 20 7183 8750", "INTL")).toBe(true);
    expect(isValidPhone("123456", "INTL")).toBe(false);
    expect(isValidPhone("1234567890123456", "INTL")).toBe(false);
  });

  it("validates required strings with min/max length bounds and EN/HI messages", () => {
    const lang: ValidationLanguage = "hi";
    const ok: ValidationResult & { value: string } = validateRequired("  Alpha  ", "Name", 2, 10);
    expect(ok).toEqual({ isValid: true, value: "Alpha" });

    expect(validateRequired("", "Name")).toEqual({
      isValid: false,
      error: "Name is required.",
      value: "",
    });
    expect(validateRequired(null, "नाम", 1, undefined, { language: lang })).toEqual({
      isValid: false,
      error: "नाम आवश्यक है।",
      value: "",
    });
    expect(validateRequired("A", "Title", 3)).toEqual({
      isValid: false,
      error: "Title must be at least 3 characters long.",
      value: "A",
    });
    expect(validateRequired("TooLongValue", "Code", 1, 5)).toEqual({
      isValid: false,
      error: "Code cannot exceed 5 characters.",
      value: "TooLongValue",
    });
    expect(validateRequired("TooLongValue", "कोड", 1, 5, { language: "hi" }).error).toContain("5");
  });

  it("validates positive numbers, zero opt-in, min/max bounds, and rejects NaN/Infinity", () => {
    expect(validatePositiveNumber(42, "Quantity")).toEqual({ isValid: true, numberValue: 42 });
    expect(validatePositiveNumber("99.50", "Price")).toEqual({ isValid: true, numberValue: 99.5 });
    expect(validatePositiveNumber(0, "Amount", { allowZero: true })).toEqual({
      isValid: true,
      numberValue: 0,
    });
    expect(validatePositiveNumber(0, "Amount").isValid).toBe(false);
    expect(validatePositiveNumber(-1, "Amount", { allowZero: true }).isValid).toBe(false);
    expect(validatePositiveNumber(5, "Fee", { min: 10 }).error).toBe("Fee must be at least 10.");
    expect(validatePositiveNumber(150, "Fee", { max: 100 }).error).toBe("Fee cannot exceed 100.");
    expect(validatePositiveNumber(Number.NaN, "Fee").isValid).toBe(false);
    expect(validatePositiveNumber(Number.POSITIVE_INFINITY, "Fee").isValid).toBe(false);
    expect(validatePositiveNumber("   ", "Fee").error).toBe("Fee is required.");
    expect(validatePositiveNumber("abc", "राशि", { language: "hi" }).error).toContain("राशि");
    expect(validatePositiveNumber("123abc", "Quantity").isValid).toBe(false);
    expect(validatePositiveNumber("10px", "Width").isValid).toBe(false);
  });

  it("validates chronological date ranges and strict time ranges in EN and HI", () => {
    expect(validateDateRange("2026-04-01", "2026-04-01")).toEqual({ isValid: true });
    expect(validateDateRange("2026-04-01", "2026-04-30")).toEqual({ isValid: true });
    expect(validateDateRange("2026-05-01", "2026-04-30")).toEqual({
      isValid: false,
      error: "End date must be on or after the start date.",
    });
    expect(validateDateRange("", "2026-04-30").error).toBe("Start date is required.");
    expect(validateDateRange("2026-04-01", "").error).toBe("End date is required.");
    expect(validateDateRange("2026-05-01", "2026-04-30", { language: "hi" }).error).toContain("तिथि");

    expect(validateTimeRange("09:00", "17:30")).toEqual({ isValid: true });
    expect(validateTimeRange("09:00", "09:00")).toEqual({
      isValid: false,
      error: "End time must be chronologically after the start time.",
    });
    expect(validateTimeRange("18:00", "09:00").isValid).toBe(false);
    expect(validateTimeRange(null, "09:00").error).toBe("Start time is required.");
    expect(validateTimeRange("09:00", null).error).toBe("End time is required.");
    expect(validateTimeRange("18:00", "09:00", { language: "hi" }).error).toContain("समय");
  });

  it("validates password rules, strength tiers, custom minLength, and bilingual errors", () => {
    expect(validatePassword("")).toEqual({
      isValid: false,
      error: "Password is required.",
      strength: "weak",
    });
    expect(validatePassword("abc12", { minLength: 6 })).toEqual({
      isValid: false,
      error: "Password must be at least 6 characters long.",
      strength: "weak",
    });
    expect(validatePassword("lettersonly")).toEqual({
      isValid: false,
      error: "Password must contain at least one letter and one number.",
      strength: "weak",
    });
    expect(validatePassword("Pass1234")).toEqual({ isValid: true, strength: "medium" });
    expect(validatePassword("P@ssw0rd!2026")).toEqual({ isValid: true, strength: "strong" });
    expect(validatePassword("abc1", { language: "hi" }).error).toContain("पासवर्ड");
  });
});
