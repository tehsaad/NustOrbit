/**
 * Static description of every integration Orbit knows about. Runtime state
 * (connected, last sync, errors) lives in IntegrationConnection rows.
 */
export type Capability =
  | "courses"
  | "assignments"
  | "deadlines"
  | "grades"
  | "quizzes"
  | "submissions"
  | "materials"
  | "announcements"
  | "attendance"
  | "timetable"
  | "results"
  | "events.read"
  | "notifications"
  | "read-only access";

export type ConnectMethod = "oauth" | "secret-url" | "api-token" | "password" | "file-import" | "built-in";

export type ProviderId = "lms" | "qalam" | "web-push" | "claude";

export type ProviderDefinition = {
  id: ProviderId;
  name: string;
  category: "university" | "notifications" | "assistant";
  description: string;
  methods: ConnectMethod[];
  capabilities: Capability[];
  /** Honest availability note shown on the card. */
  availability: "available" | "needs-configuration";
  note: string;
  docs?: string;
};

export const PROVIDERS: ProviderDefinition[] = [
  {
    id: "lms",
    name: "NUST LMS",
    category: "university",
    description: "Deadlines, quiz openings and course events from lms.nust.edu.pk.",
    methods: ["api-token", "secret-url", "file-import"],
    capabilities: ["courses", "deadlines", "assignments", "quizzes", "grades", "submissions", "events.read"],
    availability: "available",
    note:
      "Recommended: the Orbit browser extension. Sign in to the LMS in your browser as usual and the extension sends your own assignments, submission status, quizzes, grades and calendar to Orbit (no LMS password is stored). Alternatives: paste a calendar export link or upload an .ics file (deadlines only). NUST has switched off Moodle app sign-in, so the username/password option only works if that changes.",
    docs: "https://docs.moodle.org/en/Calendar_export",
  },
  {
    id: "qalam",
    name: "Qalam",
    category: "university",
    description: "Marks, attendance, timetable and results from qalam.nust.edu.pk.",
    methods: ["password", "file-import"],
    capabilities: ["courses", "grades", "attendance", "timetable", "results"],
    availability: "available",
    note:
      "Sign in with your NUST username and password. Qalam has no public API or tokens, so Orbit signs in like a browser and reads your student pages (courses, attendance, marks with class averages, timetable, results). Your login is stored encrypted so Orbit can sign in again when Qalam's session expires; disconnect to delete it. CSV import remains available.",
  },
  {
    id: "web-push",
    name: "Browser notifications",
    category: "notifications",
    description: "Reminder notifications on this device via Web Push.",
    methods: ["built-in"],
    capabilities: ["notifications"],
    availability: "available",
    note: "Enable per device. On Android, notifications arrive through Chrome even when Orbit is closed.",
  },
  {
    id: "claude",
    name: "Claude",
    category: "assistant",
    description: "Ask Claude about your deadlines, marks, attendance and timetable, or have it check Orbit for you every day.",
    methods: ["oauth"],
    capabilities: ["read-only access", "notifications"],
    availability: "available",
    note: "Orbit is an MCP connector: Claude signs in to Orbit with OAuth and can only read your own records (plus add reminders if you allow it). It can't change anything on Qalam or the LMS.",
    docs: "https://modelcontextprotocol.io",
  },
];

export function getProvider(id: string): ProviderDefinition | undefined {
  return PROVIDERS.find((p) => p.id === id);
}
