import "server-only";
import type { OAuthMetadata } from "@modelcontextprotocol/server";

/** Read the student's own Orbit data through the MCP connector (required). */
export const MCP_SCOPE = "orbit:read";
/** Add tasks and reminders and tick tasks off in Orbit. Never touches Qalam or the LMS. */
export const MCP_PLAN_SCOPE = "orbit:plan";
export const MCP_SCOPES = [MCP_SCOPE, MCP_PLAN_SCOPE] as const;

export const CODE_TTL_MS = 5 * 60_000;
export const ACCESS_TTL_MS = 60 * 60_000;
export const REFRESH_TTL_MS = 30 * 86400_000;

/** Orbit's public origin (also the OAuth issuer), from BETTER_AUTH_URL. */
export function orbitOrigin(): string {
  return new URL(process.env.BETTER_AUTH_URL ?? "http://localhost:3000").origin;
}

/** The MCP endpoint, which is also the RFC 8707 resource identifier tokens are issued for. */
export function mcpResourceUrl(): URL {
  return new URL("/api/mcp", orbitOrigin());
}

/** Plain http is allowed only for local development and tests. */
export function insecureIssuerAllowed(): boolean {
  const { protocol, hostname } = new URL(orbitOrigin());
  return protocol === "http:" && (hostname === "localhost" || hostname === "127.0.0.1");
}

/** RFC 8414 Authorization Server Metadata. */
export function authorizationServerMetadata(): OAuthMetadata {
  const o = orbitOrigin();
  return {
    issuer: o,
    authorization_endpoint: `${o}/oauth/authorize`,
    token_endpoint: `${o}/api/oauth/token`,
    registration_endpoint: `${o}/api/oauth/register`,
    revocation_endpoint: `${o}/api/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [...MCP_SCOPES],
    service_documentation: "https://github.com/tehsaad/NustOrbit/blob/main/docs/mcp.md",
  };
}

/** Permissive CORS: these endpoints use bearer tokens or PKCE, never cookies. */
export const OAUTH_CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};
