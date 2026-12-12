import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { OAuthError, OAuthErrorCode, type AuthInfo } from "@modelcontextprotocol/server";
import { db } from "@/server/db";
import { isAllowedRedirectUri, pkceMatches, sameResource } from "@/domain/oauth";
import { ACCESS_TTL_MS, CODE_TTL_MS, MCP_SCOPE, MCP_SCOPES, REFRESH_TTL_MS, mcpResourceUrl } from "./config";

/**
 * Orbit's minimal OAuth 2.1 authorization server for the MCP connector:
 * dynamic client registration (public clients), authorization code + PKCE
 * (S256), rotating refresh tokens and revocation. Codes and tokens are random
 * and stored only as SHA-256 hashes. Every token belongs to exactly one user,
 * the one who approved it while signed in to Orbit.
 */

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const secret = (prefix: string) => `${prefix}_${randomBytes(32).toString("base64url")}`;

export class OAuthRequestError extends Error {
  constructor(
    readonly code: "invalid_request" | "invalid_client" | "invalid_grant" | "unsupported_grant_type" | "invalid_client_metadata" | "invalid_redirect_uri" | "invalid_scope" | "invalid_target",
    message: string,
  ) {
    super(message);
  }
  toJSON() {
    return { error: this.code, error_description: this.message };
  }
}

// ── Dynamic client registration (RFC 7591) ────────────────

export type RegistrationInput = { client_name?: unknown; redirect_uris?: unknown; grant_types?: unknown; response_types?: unknown };

export async function registerClient(input: RegistrationInput) {
  const uris = Array.isArray(input.redirect_uris) ? input.redirect_uris : [];
  if (uris.length === 0 || uris.length > 10) throw new OAuthRequestError("invalid_redirect_uri", "Provide between 1 and 10 redirect_uris.");
  if (!uris.every((u): u is string => typeof u === "string" && u.length <= 500 && isAllowedRedirectUri(u))) {
    throw new OAuthRequestError("invalid_redirect_uri", "Redirect URIs must be https (or http on localhost) without a fragment.");
  }
  const grants = Array.isArray(input.grant_types) ? input.grant_types : ["authorization_code"];
  if (!grants.every((g) => g === "authorization_code" || g === "refresh_token")) throw new OAuthRequestError("invalid_client_metadata", "Only authorization_code and refresh_token grants are supported.");
  const name = typeof input.client_name === "string" && input.client_name.trim() ? input.client_name.trim().slice(0, 100) : "MCP client";
  const client = await db.oAuthClient.create({ data: { id: `orbit_client_${randomBytes(16).toString("base64url")}`, name, redirectUris: uris } });
  return {
    client_id: client.id,
    client_id_issued_at: Math.floor(client.createdAt.getTime() / 1000),
    client_name: client.name,
    redirect_uris: client.redirectUris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    scope: MCP_SCOPE,
  };
}

// ── Authorization request ──────────────────────────────────

export type AuthorizeParams = {
  response_type?: string;
  client_id?: string;
  redirect_uri?: string;
  code_challenge?: string;
  code_challenge_method?: string;
  scope?: string;
  state?: string;
  resource?: string;
};

export type ValidAuthorize = { client: { id: string; name: string }; redirectUri: string; codeChallenge: string; scope: string; resource: string; state?: string };

/**
 * Checks an authorization request. Problems with the client or redirect URI
 * are shown to the student (never redirected to an unverified URI); other
 * problems go back to the client as `error=` on its redirect URI.
 */
export async function validateAuthorizeRequest(p: AuthorizeParams): Promise<{ ok: true; value: ValidAuthorize } | { ok: false; show: string } | { ok: false; redirect: string }> {
  if (!p.client_id) return { ok: false, show: "The app didn't say who it is (no client_id)." };
  const client = await db.oAuthClient.findUnique({ where: { id: p.client_id } });
  if (!client) return { ok: false, show: "This app isn't registered with Orbit. Remove the connector in Claude and add it again." };
  const redirectUri = p.redirect_uri ?? (client.redirectUris.length === 1 ? client.redirectUris[0] : undefined);
  if (!redirectUri || !client.redirectUris.includes(redirectUri)) return { ok: false, show: "The app's return address doesn't match the one it registered." };
  const back = (error: string, description: string) => {
    const u = new URL(redirectUri);
    u.searchParams.set("error", error);
    u.searchParams.set("error_description", description);
    if (p.state) u.searchParams.set("state", p.state);
    return { ok: false as const, redirect: u.toString() };
  };
  if (p.response_type !== "code") return back("unsupported_response_type", "Only response_type=code is supported.");
  if (!p.code_challenge || p.code_challenge_method !== "S256") return back("invalid_request", "PKCE with code_challenge_method=S256 is required.");
  const asked = (p.scope ?? MCP_SCOPES.join(" ")).split(/\s+/).filter(Boolean);
  if (asked.some((s) => !(MCP_SCOPES as readonly string[]).includes(s))) return back("invalid_scope", `Only these scopes are available: ${MCP_SCOPES.join(", ")}.`);
  // Reading is always part of the grant; planning only when asked for.
  const scope = MCP_SCOPES.filter((s) => s === MCP_SCOPE || asked.includes(s)).join(" ");
  const resource = p.resource ?? mcpResourceUrl().toString();
  if (!sameResource(resource, mcpResourceUrl().toString())) return back("invalid_target", "Tokens can only be issued for Orbit's MCP endpoint.");
  return { ok: true, value: { client: { id: client.id, name: client.name }, redirectUri, codeChallenge: p.code_challenge, scope, resource: mcpResourceUrl().toString(), state: p.state } };
}

/** After the signed-in student clicks Allow: a one-time code for the client's redirect URI. */
export async function issueAuthorizationCode(userId: string, v: ValidAuthorize, now = new Date()): Promise<string> {
  const code = secret("orbit_code");
  await db.oAuthAuthCode.deleteMany({ where: { expiresAt: { lt: now } } });
  await db.oAuthAuthCode.create({
    data: { codeHash: hash(code), clientId: v.client.id, userId, redirectUri: v.redirectUri, codeChallenge: v.codeChallenge, scope: v.scope, resource: v.resource, expiresAt: new Date(now.getTime() + CODE_TTL_MS) },
  });
  const u = new URL(v.redirectUri);
  u.searchParams.set("code", code);
  if (v.state) u.searchParams.set("state", v.state);
  u.searchParams.set("iss", new URL(mcpResourceUrl()).origin);
  return u.toString();
}

// ── Token endpoint ─────────────────────────────────────────

export type TokenResponse = { access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string; scope: string };

function tokenPair(now: Date) {
  const access = secret("orbit_at");
  const refresh = secret("orbit_rt");
  return {
    access,
    refresh,
    data: { accessHash: hash(access), accessExpiresAt: new Date(now.getTime() + ACCESS_TTL_MS), refreshHash: hash(refresh), refreshExpiresAt: new Date(now.getTime() + REFRESH_TTL_MS) },
  };
}

const response = (access: string, refresh: string, scope: string): TokenResponse => ({ access_token: access, token_type: "Bearer", expires_in: Math.floor(ACCESS_TTL_MS / 1000), refresh_token: refresh, scope });

export async function exchangeCode(p: { code?: string; redirect_uri?: string; client_id?: string; code_verifier?: string; resource?: string }, now = new Date()): Promise<TokenResponse> {
  if (!p.code || !p.client_id || !p.code_verifier) throw new OAuthRequestError("invalid_request", "code, client_id and code_verifier are required.");
  // Single use: the code is deleted as it is read, so a replay finds nothing.
  const row = await db.oAuthAuthCode.delete({ where: { codeHash: hash(p.code) } }).catch(() => null);
  if (!row || row.expiresAt < now) throw new OAuthRequestError("invalid_grant", "The authorization code is invalid or has expired.");
  if (row.clientId !== p.client_id) throw new OAuthRequestError("invalid_grant", "The code was issued to another client.");
  if (p.redirect_uri && p.redirect_uri !== row.redirectUri) throw new OAuthRequestError("invalid_grant", "redirect_uri doesn't match the authorization request.");
  if (!pkceMatches(p.code_verifier, row.codeChallenge)) throw new OAuthRequestError("invalid_grant", "PKCE verification failed.");
  if (p.resource && !sameResource(p.resource, row.resource)) throw new OAuthRequestError("invalid_target", "The resource doesn't match the authorization request.");
  const t = tokenPair(now);
  await db.oAuthGrant.create({ data: { clientId: row.clientId, userId: row.userId, scope: row.scope, resource: row.resource, ...t.data } });
  return response(t.access, t.refresh, row.scope);
}

export async function refreshTokens(p: { refresh_token?: string; client_id?: string }, now = new Date()): Promise<TokenResponse> {
  if (!p.refresh_token || !p.client_id) throw new OAuthRequestError("invalid_request", "refresh_token and client_id are required.");
  const oldHash = hash(p.refresh_token);
  const grant = await db.oAuthGrant.findUnique({ where: { refreshHash: oldHash } });
  if (!grant || grant.refreshExpiresAt < now || grant.clientId !== p.client_id) throw new OAuthRequestError("invalid_grant", "The refresh token is invalid, expired or revoked.");
  const t = tokenPair(now);
  // Rotation: only the request holding the current refresh token wins.
  const r = await db.oAuthGrant.updateMany({ where: { id: grant.id, refreshHash: oldHash }, data: t.data });
  if (r.count === 0) throw new OAuthRequestError("invalid_grant", "The refresh token was already used.");
  return response(t.access, t.refresh, grant.scope);
}

/** RFC 7009: revoking either token ends the whole grant. Unknown tokens are not an error. */
export async function revokeToken(token: string | undefined): Promise<void> {
  if (!token) return;
  const h = hash(token);
  await db.oAuthGrant.deleteMany({ where: { OR: [{ accessHash: h }, { refreshHash: h }] } });
}

// ── Resource server side ───────────────────────────────────

/** Verifier for the MCP endpoint's bearer gate. The user comes only from the token. */
export async function verifyAccessToken(token: string, now = new Date()): Promise<AuthInfo> {
  const grant = await db.oAuthGrant.findUnique({ where: { accessHash: hash(token) }, select: { id: true, userId: true, clientId: true, scope: true, resource: true, accessExpiresAt: true, lastUsedAt: true } });
  if (!grant || grant.accessExpiresAt <= now) throw new OAuthError(OAuthErrorCode.InvalidToken, "The access token is invalid, expired or revoked.");
  if (!grant.lastUsedAt || now.getTime() - grant.lastUsedAt.getTime() > 5 * 60_000) {
    await db.oAuthGrant.update({ where: { id: grant.id }, data: { lastUsedAt: now } }).catch(() => {});
  }
  return {
    token,
    clientId: grant.clientId,
    scopes: grant.scope.split(" "),
    expiresAt: Math.floor(grant.accessExpiresAt.getTime() / 1000),
    resource: new URL(grant.resource),
    extra: { userId: grant.userId, grantId: grant.id },
  };
}

// ── Settings: connected apps ───────────────────────────────

export async function listConnectedApps(userId: string) {
  const grants = await db.oAuthGrant.findMany({ where: { userId }, include: { client: { select: { name: true } } }, orderBy: { createdAt: "desc" } });
  return grants.map((g) => ({ id: g.id, name: g.client.name, createdAt: g.createdAt, lastUsedAt: g.lastUsedAt }));
}

export async function disconnectApp(userId: string, grantId: string): Promise<boolean> {
  const r = await db.oAuthGrant.deleteMany({ where: { id: grantId, userId } });
  return r.count > 0;
}
