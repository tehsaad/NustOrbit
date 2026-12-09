import { exchangeCode, OAuthRequestError, refreshTokens } from "@/server/oauth/core";
import { oauthJson, preflight, readParams } from "@/server/oauth/http";
import { clientIp, hitRateLimit } from "@/server/rate-limit";

/** OAuth 2.1 token endpoint: authorization_code (with PKCE) and refresh_token grants. */
export async function POST(request: Request) {
  const limit = await hitRateLimit(`oauth-token:${clientIp(request.headers)}`, 60, 600);
  if (!limit.allowed) return oauthJson({ error: "slow_down", error_description: "Too many token requests. Try again later." }, 429, { "Retry-After": String(limit.retryAfter) });
  const p = await readParams(request);
  try {
    if (p.grant_type === "authorization_code") return oauthJson(await exchangeCode(p));
    if (p.grant_type === "refresh_token") return oauthJson(await refreshTokens(p));
    return oauthJson({ error: "unsupported_grant_type", error_description: "Use authorization_code or refresh_token." }, 400);
  } catch (e) {
    if (e instanceof OAuthRequestError) return oauthJson(e.toJSON(), 400);
    throw e;
  }
}

export const OPTIONS = preflight;
