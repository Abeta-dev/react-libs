import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { AppProviders } from "./providers";

export const metadata: Metadata = {
  title: {
    default: "Abeta Ecosystem — Next.js App Router Starter",
    template: "%s | Abeta Ecosystem",
  },
  description:
    "Next.js App Router starter with Tailwind CSS v4, feature-module boundaries, consent-gated field observability, @abeta.dev/ui, and @abeta.dev/india.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen bg-background text-foreground antialiased">
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
