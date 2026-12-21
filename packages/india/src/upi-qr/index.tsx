/**
 * @abeta.dev/india/upi-qr
 *
 * Dedicated leaf subpath for `UpiQrCard` with static `qrcode` binding so browser
 * bundlers (Vite, Next.js, Webpack) include `qrcode` exclusively on routes that
 * render UPI QR codes while keeping `@abeta.dev/india` and `@abeta.dev/india/react`
 * completely free of static `qrcode` imports.
 */

import * as React from "react";
import QRCode from "qrcode";
import {
  UpiQrCard as BaseUpiQrCard,
  type UpiQrCardLabels,
  type UpiQrCardProps,
  type UpiQrDataUrlOptions,
  type UpiQrEngine,
  type UpiQrSvgOptions,
} from "../components/upi-qr-card";

const DEFAULT_QR_ENGINE: UpiQrEngine = {
  toString: (text, options) => QRCode.toString(text, options),
  toDataURL: (text, options) => QRCode.toDataURL(text, options),
};

export const UpiQrCard = React.forwardRef<HTMLDivElement, UpiQrCardProps>(
  ({ qrEngine, ...props }, ref) => (
    <BaseUpiQrCard ref={ref} qrEngine={qrEngine ?? DEFAULT_QR_ENGINE} {...props} />
  )
);

UpiQrCard.displayName = "UpiQrCard";

export type { UpiQrCardLabels, UpiQrCardProps, UpiQrDataUrlOptions, UpiQrEngine, UpiQrSvgOptions };
