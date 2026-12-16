import "server-only";
import type { SyncHandler } from "./sync";
import { syncLms } from "./providers/lms";
import { syncQalam } from "./providers/qalam-sync";

/** Providers that support background/manual synchronization. */
export const SYNC_HANDLERS: Record<string, SyncHandler> = {
  lms: syncLms,
  qalam: (c) => syncQalam(c),
};
