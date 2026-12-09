import { OAuthRequestError, registerClient } from "@/server/oauth/core";
import { oauthJson, preflight } from "@/server/oauth/http";
import { clientIp, hitRateLimit } from "@/server/rate-limit";
import { log } from "@/server/log";

/** RFC 7591 dynamic client registration, used by Claude's "Add custom connector". Public clients only. */
export async function POST(request: Request) {
  const limit = await hitRateLimit(`oauth-register:${clientIp(request.headers)}`, 10, 3600);
  if (!limit.allowed) return oauthJson({ error: "slow_down", error_description: "Too many registrations. Try again later." }, 429, { "Retry-After": String(limit.retryAfter) });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return oauthJson({ error: "invalid_client_metadata", error_description: "Send the client metadata as JSON." }, 400);
  }
  try {
    const client = await registerClient((body ?? {}) as Record<string, unknown>);
    log.info("oauth.client_registered", { clientName: client.client_name });
    return oauthJson(client, 201);
  } catch (e) {
    if (e instanceof OAuthRequestError) return oauthJson(e.toJSON(), 400);
    throw e;
  }
}

export const OPTIONS = preflight;
