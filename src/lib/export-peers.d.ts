// Type definitions for optional peer dependencies used by export-utils.ts
// These packages can be installed in consuming applications when PDF export is required.
// They are NOT bundled with @abeta.dev/react-libs — they are loaded via dynamic import().
// XLSX export uses the built-in zero-dependency OOXML writer (no `xlsx` peer required).

declare module "jspdf" {
  export interface jsPDFOptions {
    orientation?: "p" | "portrait" | "l" | "landscape";
    unit?: "pt" | "px" | "in" | "mm" | "cm" | "ex" | "em" | "pc";
    format?: string | number[];
  }
  export default class jsPDF {
    constructor(options?: jsPDFOptions);
    save(filename: string): void;
    text(text: string | string[], x: number, y: number): void;
    output(type: string): unknown;
  }
}

declare module "jspdf-autotable" {
  export interface UserOptions {
    head?: unknown[][];
    body?: unknown[][];
    foot?: unknown[][];
    startY?: number;
    theme?: "striped" | "grid" | "plain";
  }
  export default function autoTable(doc: unknown, options: UserOptions): void;
}
