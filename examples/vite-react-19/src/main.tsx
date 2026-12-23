import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import { chunkRecovery } from "./chunk-recovery";
import { App } from "./App";

// Automatically recover from stale hashed chunk URLs (`vite:preloadError` / dynamic import
// failures) after a rolling deploy, throttled via sessionStorage to prevent reload loops.
const detachChunkRecovery = chunkRecovery.attachWindowListeners();
import.meta.hot?.dispose(detachChunkRecovery);

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root element #root not found");
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>
);
