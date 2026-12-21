/**
 * @module @abeta.dev/react-libs/india
 * @deprecated Importing from '@abeta.dev/react-libs/india' is deprecated for backward compatibility. Migrate to '@abeta.dev/india'.
 *
 * Pure India-specific compliance, tax calculations, statutory validators (GSTIN, PAN, IFSC),
 * regional presets and datasets (states, cities, languages), and financial formatting utilities.
 *
 * 100% Pure: Zero React, DOM, or browser dependencies.
 * Safe for React Server Components (RSC), Node.js runtimes, Edge workers, and serverless functions.
 * For interactive React UI components (e.g. AmountSummaryCardIndia), use `@abeta.dev/india/react`.
 */

export * from "./validators";
export * from "./tax";
export * from "./statutory-vectors";
export * from "./constants";
export * from "./locations";
export * from "./whatsapp";
export * from "./upi";
export * from "./datetime-money";
