import { PdfViewer as ScopedPdfViewer } from "../../../../packages/ui/src/data-display/pdf-viewer";

export * from "../../../../packages/ui/src/data-display/pdf-canvas-viewer";
export type { PdfViewerProps } from "../../../../packages/ui/src/data-display/pdf-viewer";

/**
 * @deprecated Importing PdfViewer from '@abeta.dev/react-libs' or '@abeta.dev/react-libs/pdf' is deprecated. Migrate to '@abeta.dev/ui/pdf' or '@abeta.dev/ui/pdf-canvas'.
 */
export const PdfViewer = ScopedPdfViewer;
