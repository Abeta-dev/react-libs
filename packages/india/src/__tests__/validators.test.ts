import { describe, it, expect } from "vitest";
import {
  validateGSTIN,
  computeGSTINCheckDigit,
  isValidGSTINChecksum,
  isValidGSTINStateCode,
  validatePAN,
  validatePhoneIN,
  validateIFSC,
  validateBankAccountIN,
  validateFSSAI,
  validatePincode,
  VALIDATION_MESSAGES_IN,
  VALIDATION_MESSAGES_IN_HI,
} from "../validators";

describe("India Validators Defensive & Runtime Robustness", () => {
  describe("validateGSTIN", () => {
    it("validates checksum-correct GSTIN (ISO/IEC 7064 Mod-36)", () => {
      expect(computeGSTINCheckDigit("27AAPFU0939F1Z")).toBe("V");
      expect(computeGSTINCheckDigit("27AADCA1234D1Z")).toBe("B");
      expect(computeGSTINCheckDigit("29AADCA1234D1Z")).toBe("7");
      expect(isValidGSTINChecksum("27AAPFU0939F1ZV")).toBe(true);
      expect(isValidGSTINChecksum("27AADCA1234D1ZB")).toBe(true);
      expect(validateGSTIN("27AAPFU0939F1ZV")).toBeUndefined();
      expect(validateGSTIN("27AADCA1234D1ZB")).toBeUndefined();
      expect(validateGSTIN("29AADCA1234D1Z7")).toBeUndefined();
    });

    it("rejects corrupted Mod-36 check digit by default and supports verifyChecksum: false opt-out", () => {
      expect(isValidGSTINChecksum("27AAPFU0939F1Z0")).toBe(false);
      expect(validateGSTIN("27AAPFU0939F1Z0")).toBe(VALIDATION_MESSAGES_IN.gstinChecksum);
      expect(validateGSTIN("27AADCA1234D1Z5")).toBe(VALIDATION_MESSAGES_IN.gstinChecksum);
      expect(validateGSTIN("27AADCA1234D1Z5", { language: "hi" })).toBe(VALIDATION_MESSAGES_IN_HI.gstinChecksum);
      expect(validateGSTIN("27AADCA1234D1Z5", { verifyChecksum: false })).toBeUndefined();
    });

    it("rejects invalid 2-digit GST state codes (e.g. 00, 39, 50, 98) while allowing 01–38, 97, and 99", () => {
      expect(isValidGSTINStateCode("01")).toBe(true);
      expect(isValidGSTINStateCode("27")).toBe(true);
      expect(isValidGSTINStateCode("38")).toBe(true);
      expect(isValidGSTINStateCode("97")).toBe(true);
      expect(isValidGSTINStateCode("99")).toBe(true);
      expect(isValidGSTINStateCode("00")).toBe(false);
      expect(isValidGSTINStateCode("39")).toBe(false);
      expect(isValidGSTINStateCode("50")).toBe(false);
      expect(isValidGSTINStateCode("98")).toBe(false);

      const bad00 = `00AAPFU0939F1Z${computeGSTINCheckDigit("00AAPFU0939F1Z")}`;
      const bad50 = `50AAPFU0939F1Z${computeGSTINCheckDigit("50AAPFU0939F1Z")}`;
      const ok97 = `97AAPFU0939F1Z${computeGSTINCheckDigit("97AAPFU0939F1Z")}`;
      const ok99 = `99AAPFU0939F1Z${computeGSTINCheckDigit("99AAPFU0939F1Z")}`;

      expect(isValidGSTINChecksum(bad00)).toBe(false);
      expect(isValidGSTINChecksum(bad50)).toBe(false);
      expect(validateGSTIN(bad00)).toBe(VALIDATION_MESSAGES_IN.gstin);
      expect(validateGSTIN(bad50)).toBe(VALIDATION_MESSAGES_IN.gstin);
      expect(validateGSTIN(bad50, { verifyChecksum: false })).toBe(VALIDATION_MESSAGES_IN.gstin);
      expect(validateGSTIN(bad00, { language: "hi" })).toBe(VALIDATION_MESSAGES_IN_HI.gstin);
      expect(validateGSTIN(ok97)).toBeUndefined();
      expect(validateGSTIN(ok99)).toBeUndefined();
    });

    it("returns error on invalid GSTIN", () => {
      expect(validateGSTIN("INVALID")).toBe(VALIDATION_MESSAGES_IN.gstin);
      expect(validateGSTIN("INVALID", { language: "hi" })).toBe(VALIDATION_MESSAGES_IN_HI.gstin);
    });

    it("defensively handles empty string, null, and undefined without throwing", () => {
      expect(validateGSTIN("")).toBe("GST Number is required");
      expect(validateGSTIN("   ")).toBe("GST Number is required");
      expect(validateGSTIN(null as unknown as string)).toBe("GST Number is required");
      expect(validateGSTIN(undefined)).toBe("GST Number is required");
      expect(validateGSTIN(undefined, { language: "hi" })).toBe("GST नंबर आवश्यक है");
    });
  });

  describe("validatePAN", () => {
    it("validates correct PAN and enforces official ITD 4th-character entity codes", () => {
      expect(validatePAN("AADCA1234D")).toBeUndefined();
      expect(validatePAN("ABCPA1234D")).toBeUndefined();
      expect(validatePAN("AAATA1234D")).toBeUndefined();
      // 'Z' is not a valid ITD PAN entity type code
      expect(validatePAN("AADZA1234D")).toBe(VALIDATION_MESSAGES_IN.pan);
      const badEntityGstin = `27AADZA1234D1Z${computeGSTINCheckDigit("27AADZA1234D1Z")}`;
      expect(validateGSTIN(badEntityGstin)).toBe(VALIDATION_MESSAGES_IN.gstin);
    });

    it("returns error on invalid PAN", () => {
      expect(validatePAN("INVALID")).toBe(VALIDATION_MESSAGES_IN.pan);
      expect(validatePAN("INVALID", { language: "hi" })).toBe(VALIDATION_MESSAGES_IN_HI.pan);
    });

    it("defensively handles empty string, null, and undefined without throwing", () => {
      expect(validatePAN("")).toBe("PAN Number is required");
      expect(validatePAN("   ")).toBe("PAN Number is required");
      expect(validatePAN(null as unknown as string)).toBe("PAN Number is required");
      expect(validatePAN(undefined)).toBe("PAN Number is required");
      expect(validatePAN(undefined, { language: "hi" })).toBe("PAN नंबर आवश्यक है");
    });
  });

  describe("validatePhoneIN", () => {
    it("validates correct Indian phone numbers", () => {
      expect(validatePhoneIN("9876543210")).toBeUndefined();
      expect(validatePhoneIN("+91 98765 43210")).toBeUndefined();
      expect(validatePhoneIN("09876543210")).toBeUndefined();
    });

    it("returns error on invalid phone numbers", () => {
      expect(validatePhoneIN("12345")).toBe(VALIDATION_MESSAGES_IN.phone);
      expect(validatePhoneIN("5876543210")).toBe(VALIDATION_MESSAGES_IN.phone);
      expect(validatePhoneIN("12345", { language: "hi" })).toBe(VALIDATION_MESSAGES_IN_HI.phone);
    });

    it("defensively handles empty string, null, and undefined without throwing", () => {
      expect(validatePhoneIN("")).toBe("Phone number is required");
      expect(validatePhoneIN("   ")).toBe("Phone number is required");
      expect(validatePhoneIN(null as unknown as string)).toBe("Phone number is required");
      expect(validatePhoneIN(undefined)).toBe("Phone number is required");
      expect(validatePhoneIN(undefined, { language: "hi" })).toBe("फ़ोन नंबर आवश्यक है");
    });
  });

  describe("validateIFSC", () => {
    it("validates correct IFSC", () => {
      expect(validateIFSC("HDFC0001234")).toBeUndefined();
      expect(validateIFSC("sbin0000123")).toBeUndefined(); // case insensitive trim & uppercase
    });

    it("returns error on invalid IFSC", () => {
      expect(validateIFSC("HDFC1001234")).toBe(VALIDATION_MESSAGES_IN.ifsc); // 5th char not 0
      expect(validateIFSC("BADIFSC")).toBe(VALIDATION_MESSAGES_IN.ifsc);
      expect(validateIFSC("BADIFSC", { language: "hi" })).toBe(VALIDATION_MESSAGES_IN_HI.ifsc);
    });

    it("defensively handles empty string, null, and undefined without throwing", () => {
      expect(validateIFSC("")).toBe("IFSC code is required");
      expect(validateIFSC("   ")).toBe("IFSC code is required");
      expect(validateIFSC(null as unknown as string)).toBe("IFSC code is required");
      expect(validateIFSC(undefined)).toBe("IFSC code is required");
      expect(validateIFSC(undefined, { language: "hi" })).toBe("IFSC कोड आवश्यक है");
    });
  });

  describe("validateBankAccountIN", () => {
    it("validates correct Indian bank account numbers", () => {
      expect(validateBankAccountIN("123456789012")).toBeUndefined();
      expect(validateBankAccountIN("1234 5678 9012")).toBeUndefined();
    });

    it("returns error on invalid bank accounts including all-zero numbers", () => {
      expect(validateBankAccountIN("1234")).toBe(VALIDATION_MESSAGES_IN.bankAccount);
      expect(validateBankAccountIN("000000000000")).toBe(VALIDATION_MESSAGES_IN.bankAccount);
      expect(validateBankAccountIN("1234", { language: "hi" })).toBe(VALIDATION_MESSAGES_IN_HI.bankAccount);
    });

    it("defensively handles empty string, null, and undefined without throwing", () => {
      expect(validateBankAccountIN("")).toBe("Account number is required");
      expect(validateBankAccountIN("   ")).toBe("Account number is required");
      expect(validateBankAccountIN(null as unknown as string)).toBe("Account number is required");
      expect(validateBankAccountIN(undefined)).toBe("Account number is required");
      expect(validateBankAccountIN(undefined, { language: "hi" })).toBe("बैंक खाता संख्या आवश्यक है");
    });
  });

  describe("validateFSSAI", () => {
    it("validates correct 14-digit FSSAI numbers", () => {
      expect(validateFSSAI("12345678901234")).toBeUndefined();
    });

    it("returns required error for empty, null, or undefined FSSAI consistently with other validators", () => {
      expect(validateFSSAI("")).toBe("FSSAI license number is required");
      expect(validateFSSAI("   ")).toBe("FSSAI license number is required");
      expect(validateFSSAI(null as unknown as string)).toBe("FSSAI license number is required");
      expect(validateFSSAI(undefined)).toBe("FSSAI license number is required");
      expect(validateFSSAI(undefined, { language: "hi" })).toBe("FSSAI लाइसेंस संख्या आवश्यक है");
    });

    it("returns error on invalid FSSAI numbers", () => {
      expect(validateFSSAI("12345")).toBe(VALIDATION_MESSAGES_IN.fssai);
      expect(validateFSSAI("12345", { language: "hi" })).toBe(VALIDATION_MESSAGES_IN_HI.fssai);
    });
  });

  describe("validatePincode", () => {
    it("validates correct 6-digit pincode", () => {
      expect(validatePincode("400001")).toBeUndefined();
      expect(validatePincode("110001")).toBeUndefined();
    });

    it("returns error on invalid pincode", () => {
      expect(validatePincode("011001")).toBe(VALIDATION_MESSAGES_IN.pincode); // starts with 0
      expect(validatePincode("12345")).toBe(VALIDATION_MESSAGES_IN.pincode);
      expect(validatePincode("12345", { language: "hi" })).toBe(VALIDATION_MESSAGES_IN_HI.pincode);
    });

    it("defensively handles empty string, null, and undefined without throwing", () => {
      expect(validatePincode("")).toBe("Pincode is required");
      expect(validatePincode("   ")).toBe("Pincode is required");
      expect(validatePincode(null as unknown as string)).toBe("Pincode is required");
      expect(validatePincode(undefined)).toBe("Pincode is required");
      expect(validatePincode(undefined, { language: "hi" })).toBe("पिनकोड आवश्यक है");
    });
  });
});
