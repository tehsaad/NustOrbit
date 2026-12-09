import "server-only";
import { OAUTH_CORS } from "./config";

/** JSON answer for OAuth endpoints: CORS for browser-based clients, never cached. */
export function oauthJson(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { ...OAUTH_CORS, "Cache-Control": "no-store", Pragma: "no-cache", ...extra } });
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: OAUTH_CORS });
}

/** OAuth token/revoke requests are form-encoded; JSON bodies are accepted too. */
export async function readParams(request: Request): Promise<Record<string, string>> {
  const type = request.headers.get("content-type") ?? "";
  try {
    if (type.includes("application/json")) {
      const json = (await request.json()) as Record<string, unknown>;
      return Object.fromEntries(Object.entries(json).filter(([, v]) => typeof v === "string")) as Record<string, string>;
    }
    return Object.fromEntries(new URLSearchParams(await request.text()));
  } catch {
    return {};
  }
}
