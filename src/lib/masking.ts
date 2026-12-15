import { formatCurrency, formatNumber } from "./formatters";

export type SensitiveDataType =
  | "FINANCIAL_DATA"
  | "CONTRACT_DATA"
  | "AUDIT_DATA"
  | "PII_DATA";

export interface MaskOptions {
  isMasked?: boolean;
  maskPattern?: string;
  dataType?: SensitiveDataType;
  formatAsCurrency?: boolean;
}

/**
 * Pure utility function to mask sensitive values (financial, personal, or contract details).
 */
export function maskSensitiveValue(
  value: string | number | undefined | null,
  options: MaskOptions = {}
): string {
  const {
    isMasked = false,
    maskPattern = "••••••",
    dataType = "FINANCIAL_DATA",
    formatAsCurrency = true,
  } = options;

  if (isMasked) {
    return maskPattern;
  }

  if (value === undefined || value === null) {
    return "—";
  }

  if (typeof value === "number") {
    return formatAsCurrency && dataType === "FINANCIAL_DATA"
      ? formatCurrency(value)
      : formatNumber(value);
  }

  return String(value);
}
