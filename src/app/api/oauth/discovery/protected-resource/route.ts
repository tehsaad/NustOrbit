import { buildOAuthProtectedResourceMetadata } from "@modelcontextprotocol/server";
import { authorizationServerMetadata, insecureIssuerAllowed, MCP_SCOPES, mcpResourceUrl } from "@/server/oauth/config";
import { oauthJson, preflight } from "@/server/oauth/http";

/** RFC 9728 Protected Resource Metadata for /api/mcp (served at /.well-known/oauth-protected-resource[/api/mcp]). */
export function GET() {
  const doc = buildOAuthProtectedResourceMetadata({
    oauthMetadata: authorizationServerMetadata(),
    resourceServerUrl: mcpResourceUrl(),
    scopesSupported: [...MCP_SCOPES],
    resourceName: "Orbit",
    serviceDocumentationUrl: new URL("https://github.com/tehsaad/NustOrbit/blob/main/docs/mcp.md"),
    dangerouslyAllowInsecureIssuerUrl: insecureIssuerAllowed(),
  });
  return oauthJson(doc, 200, { "Cache-Control": "public, max-age=3600" });
}

export const OPTIONS = preflight;
