export * from "../../../../packages/analytics/src/adapters/google";

// Kept from the pre-package adapter so legacy code and tests that read
// window.gtag / window.dataLayer still type-check.
declare global {
  interface Window {
    gtag?: (command: string, ...args: unknown[]) => void;
    dataLayer?: unknown[][];
  }
}
