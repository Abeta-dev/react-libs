import { createChunkRecoveryHandler } from "@abeta.dev/core";

// Shared chunk recovery instance so global `vite:preloadError` listeners and
// `lazyWithRetry(...)` dynamic imports share one cooldown and offline recovery state.
export const chunkRecovery = createChunkRecoveryHandler();
