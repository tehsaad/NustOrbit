import { authorizationServerMetadata } from "@/server/oauth/config";
import { oauthJson, preflight } from "@/server/oauth/http";

/** RFC 8414 Authorization Server Metadata (served at /.well-known/oauth-authorization-server). */
export function GET() {
  return oauthJson(authorizationServerMetadata(), 200, { "Cache-Control": "public, max-age=3600" });
}

export const OPTIONS = preflight;
