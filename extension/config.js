/* Where this copy of the extension sends data. Self-hosting Orbit? Change this and the matching URLs in manifest.json. */
globalThis.ORBIT_CONFIG = {
  orbitUrl: "https://nustorbit.vercel.app",
  lmsUrl: "https://lms.nust.edu.pk",
  /** Automatic syncs happen at most this often, and only while an LMS tab is open. */
  autoSyncHours: 1,
};
