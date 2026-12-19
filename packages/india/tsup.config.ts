import { rmSync } from "node:fs";
import { defineConfig } from "tsup";

const EXTERNAL = [
  "react",
  "react/jsx-runtime",
  "react-dom",
  "react-dom/client",
  /^@abeta\.dev\/ui(\/.*)?$/,
  "clsx",
  "lucide-react",
  "qrcode",
];

export default defineConfig(() => {
  rmSync("dist", { recursive: true, force: true });
  return [
    {
      entry: ["src/index.ts"],
      format: ["cjs", "esm"],
      dts: true,
      clean: false,
      outDir: "dist",
      external: EXTERNAL,
    },
    {
      entry: {
        "react/index": "src/react/index.ts",
      },
      format: ["cjs", "esm"],
      dts: true,
      clean: false,
      outDir: "dist",
      banner: {
        js: '"use client";',
      },
      external: EXTERNAL,
    },
    {
      entry: {
        "upi-qr/index": "src/upi-qr/index.tsx",
      },
      format: ["cjs", "esm"],
      dts: true,
      clean: false,
      outDir: "dist",
      banner: {
        js: '"use client";',
      },
      external: EXTERNAL,
    },
  ];
});
