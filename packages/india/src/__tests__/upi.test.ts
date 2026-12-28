import { describe, it, expect } from "vitest";
import {
  validateUpiId,
  generateUpiPayUri,
  parseUpiPayUri,
} from "../upi";

describe("India UPI Utilities (NPCI Standards)", () => {
  describe("validateUpiId", () => {
    it("validates standard NPCI VPAs across leading Indian PSPs", () => {
      expect(validateUpiId("merchant@okhdfcbank").isValid).toBe(true);
      expect(validateUpiId("coaching99@paytm").isValid).toBe(true);
      expect(validateUpiId("director.kumar@ybl").isValid).toBe(true);
      expect(validateUpiId("tuition_academy@icici").isValid).toBe(true);
      expect(validateUpiId("school-fees@sbi").isValid).toBe(true);
      expect(validateUpiId("student123@axl").isValid).toBe(true);
    });

    it("detects invalid UPI IDs", () => {
      expect(validateUpiId("").isValid).toBe(false);
      expect(validateUpiId("invalid").isValid).toBe(false);
      expect(validateUpiId("@okhdfcbank").isValid).toBe(false);
      expect(validateUpiId("user@").isValid).toBe(false);
      expect(validateUpiId("user@@paytm").isValid).toBe(false);
      expect(validateUpiId("user space@ybl").isValid).toBe(false);
    });
  });

  describe("generateUpiPayUri", () => {
    it("generates a valid basic upi://pay URI", () => {
      const uri = generateUpiPayUri({
        upiId: "academy@upi",
      });
      expect(uri).toBe("upi://pay?pa=academy%40upi&cu=INR");
    });

    it("generates a full upi://pay URI with all parameters properly encoded", () => {
      const uri = generateUpiPayUri({
        upiId: "coaching@hdfcbank",
        payeeName: "Apex Classes",
        amount: 2500,
        transactionNote: "Class 10 Term Fee",
        transactionRef: "TXN123456",
        merchantCode: "8211",
      });

      expect(uri).toContain("pa=coaching%40hdfcbank");
      expect(uri).toContain("pn=Apex%20Classes");
      expect(uri).toContain("am=2500.00");
      expect(uri).toContain("cu=INR");
      expect(uri).toContain("tn=Class%2010%20Term%20Fee");
      expect(uri).toContain("tr=TXN123456");
      expect(uri).toContain("mc=8211");
    });
  });

  describe("parseUpiPayUri", () => {
    it("round-trips generation and parsing accurately", () => {
      const original = {
        upiId: "shiksha@icici",
        payeeName: "Shiksha Kendra",
        amount: 1500,
        transactionNote: "Registration Fee",
      };

      const uri = generateUpiPayUri(original);
      const parsed = parseUpiPayUri(uri);

      expect(parsed).not.toBeNull();
      expect(parsed?.upiId).toBe("shiksha@icici");
      expect(parsed?.payeeName).toBe("Shiksha Kendra");
      expect(parsed?.amount).toBe(1500);
      expect(parsed?.transactionNote).toBe("Registration Fee");
      expect(parsed?.currency).toBe("INR");
    });

    it("returns null for malformed URIs", () => {
      expect(parseUpiPayUri("https://example.com")).toBeNull();
      expect(parseUpiPayUri("upi://invalid")).toBeNull();
      expect(parseUpiPayUri("")).toBeNull();
    });

    it("refuses zero, negative, sub-paisa, and overflowing amounts instead of emitting an open-amount or scientific-notation QR", () => {
      for (const amount of [0, -5, -0.01, 0.004, 0.005, 0.009]) {
        expect(() => generateUpiPayUri({ upiId: "merchant@okaxis", amount })).toThrow(
          /at least 0\.01/
        );
      }
      expect(() => generateUpiPayUri({ upiId: "merchant@okaxis", amount: 1e21 })).toThrow(
        /maximum supported decimal/
      );
      expect(generateUpiPayUri({ upiId: "merchant@okaxis", amount: 0.01 })).toContain("am=0.01");
      // Omitting the amount is still the explicit way to ask for an open-amount request.
      expect(generateUpiPayUri({ upiId: "merchant@okaxis" })).not.toContain("am=");
    });

    it("validates the VPA before building the URI", () => {
      for (const upiId of ["", "not-a-vpa", "a@b", "first..last@okaxis", "two@at@okaxis"]) {
        expect(() => generateUpiPayUri({ upiId, amount: 10 })).toThrow(/Invalid UPI ID/);
      }
      expect(generateUpiPayUri({ upiId: "  merchant@okaxis  ", amount: 10 })).toContain(
        "pa=merchant%40okaxis"
      );
    });

    it("supports alphanumeric PSP handles, rejects edge/consecutive dots, CRLF, non-finite amounts, unsafe refUrl, and parses upi://pay/?...", () => {
      expect(validateUpiId("merchant@sbi2").isValid).toBe(true);
      expect(validateUpiId("merchant@bank123").isValid).toBe(true);
      expect(validateUpiId(".merchant@okaxis").isValid).toBe(false);
      expect(validateUpiId("merchant.@okaxis").isValid).toBe(false);
      expect(validateUpiId("first..last@okaxis").isValid).toBe(false);

      expect(() =>
        generateUpiPayUri({ upiId: "merchant@okaxis", amount: Number.POSITIVE_INFINITY })
      ).toThrow(RangeError);
      expect(() =>
        generateUpiPayUri({ upiId: "merchant@okaxis", amount: Number.NaN })
      ).toThrow(RangeError);
      expect(() =>
        generateUpiPayUri({ upiId: "merchant@okaxis", refUrl: "javascript:alert(1)" })
      ).toThrow(RangeError);
      expect(() =>
        generateUpiPayUri({ upiId: "merchant@okaxis", payeeName: "Evil\r\nInject" })
      ).toThrow(RangeError);

      const safeUri = generateUpiPayUri({
        upiId: "merchant@sbi2",
        amount: 250,
        refUrl: "https://example.com/receipt/123",
      });
      expect(safeUri).toContain("url=https%3A%2F%2Fexample.com%2Freceipt%2F123");

      const slashParsed = parseUpiPayUri(
        "upi://pay/?pa=merchant%40sbi2&am=250.50&cu=INR&url=https%3A%2F%2Fexample.com%2Fpay"
      );
      expect(slashParsed).not.toBeNull();
      expect(slashParsed?.upiId).toBe("merchant@sbi2");
      expect(slashParsed?.amount).toBe(250.5);
      expect(slashParsed?.refUrl).toBe("https://example.com/pay");

      const unsafeParsed = parseUpiPayUri(
        "upi://pay?pa=merchant%40sbi2&url=javascript%3Aalert(1)"
      );
      expect(unsafeParsed?.refUrl).toBeUndefined();
      expect(parseUpiPayUri("upi://pay?pa=merchant%40sbi2\r\n")).toBeNull();
    });
  });
});
