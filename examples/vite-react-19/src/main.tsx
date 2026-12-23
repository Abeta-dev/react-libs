import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createChunkRecoveryHandler } from "@abeta.dev/core";
import "./index.css";
import { App } from "./App";

// Automatically recover from stale hashed chunk URLs (`vite:preloadError` / dynamic import
// failures) after a rolling deploy, throttled via sessionStorage to prevent reload loops.
createChunkRecoveryHandler().attachWindowListeners();

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root element #root not found");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>
);
