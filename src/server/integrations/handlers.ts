import "server-only";
import type { SyncHandler } from "./sync";
import { syncLms } from "./providers/lms";
import { syncQalam } from "./providers/qalam-sync";
import { pushDeadlinesToGoogle, syncGmail, syncGoogleCalendar } from "./providers/google";

/** Providers that support background/manual synchronization. */
export const SYNC_HANDLERS: Record<string, SyncHandler> = {
  lms: syncLms,
  qalam: (c) => syncQalam(c),
  "google-calendar": async (c) => {
    const counts = await syncGoogleCalendar(c);
    // Opt-in: keep deadlines, quizzes and tasks copied into Google with phone reminders.
    if ((c.config as { pushDeadlines?: boolean } | null)?.pushDeadlines) {
      const pushed = await pushDeadlinesToGoogle(c);
      return { created: counts.created + pushed.created, updated: counts.updated + pushed.updated };
    }
    return counts;
  },
  gmail: syncGmail,
};
