/**
 * Tidies a person's name from a university system: trims and collapses spaces,
 * and turns ALL CAPS or all-lowercase names into "Title Case". Returns null for
 * anything that doesn't look like a name (an email, a registration number, blank).
 */
export function cleanPersonName(raw: string | null | undefined): string | null {
  const s = (raw ?? "").replace(/\s+/g, " ").trim();
  if (s.length < 2 || s.length > 80) return null;
  if (/[@\d_]/.test(s) || !/\p{L}/u.test(s)) return null;
  const flat = s === s.toUpperCase() || s === s.toLowerCase();
  return flat ? s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_, sep: string, c: string) => sep + c.toUpperCase()) : s;
}

/**
 * Last resort when no university system gave a name: the part of the login
 * before any dot, digit or "@", so "srizwan.bscs26seecs" becomes "Srizwan"
 * rather than "Srizwan Bscs26seecs". Replaced by the real name on the next sync.
 */
export function nameFromLogin(login: string): string {
  const head = login.split("@")[0].split(/[._\d-]/)[0] ?? "";
  return cleanPersonName(head) ?? "Student";
}
