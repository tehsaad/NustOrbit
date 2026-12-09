import { revokeToken } from "@/server/oauth/core";
import { oauthJson, preflight, readParams } from "@/server/oauth/http";

/** RFC 7009 token revocation. Always 200, whether or not the token was known. */
export async function POST(request: Request) {
  const p = await readParams(request);
  await revokeToken(p.token);
  return oauthJson({});
}

export const OPTIONS = preflight;
