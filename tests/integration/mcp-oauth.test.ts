import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { exchangeCode, issueAuthorizationCode, refreshTokens, registerClient, revokeToken, validateAuthorizeRequest, verifyAccessToken, disconnectApp, listConnectedApps } from "@/server/oauth/core";
import { makeUser } from "./helpers";

const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const RESOURCE = "http://localhost:3100/api/mcp";

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

async function authorize(userId: string, clientId: string, challenge: string) {
  const check = await validateAuthorizeRequest({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, code_challenge: challenge, code_challenge_method: "S256", state: "xyz", resource: RESOURCE });
  if (!check.ok) throw new Error(JSON.stringify(check));
  const url = new URL(await issueAuthorizationCode(userId, check.value));
  expect(url.origin + url.pathname).toBe(REDIRECT);
  expect(url.searchParams.get("state")).toBe("xyz");
  return url.searchParams.get("code")!;
}

describe("connector OAuth (registration, PKCE, tokens)", () => {
  it("registers public clients and refuses unsafe redirect URIs", async () => {
    const c = await registerClient({ client_name: "Claude", redirect_uris: [REDIRECT] });
    expect(c).toMatchObject({ client_name: "Claude", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"] });
    expect(c.client_id).toMatch(/^orbit_client_/);
    await expect(registerClient({ redirect_uris: ["http://evil.example/cb"] })).rejects.toMatchObject({ code: "invalid_redirect_uri" });
    await expect(registerClient({ redirect_uris: ["https://ok.example/cb#frag"] })).rejects.toMatchObject({ code: "invalid_redirect_uri" });
    await expect(registerClient({ redirect_uris: [] })).rejects.toMatchObject({ code: "invalid_redirect_uri" });
    expect((await registerClient({ redirect_uris: ["http://localhost:6274/callback"] })).client_name).toBe("MCP client");
  });

  it("checks authorization requests before showing the consent screen", async () => {
    const { client_id } = await registerClient({ client_name: "Claude", redirect_uris: [REDIRECT] });
    const base = { response_type: "code", client_id, redirect_uri: REDIRECT, code_challenge: pkce().challenge, code_challenge_method: "S256" };
    expect(await validateAuthorizeRequest({ ...base, client_id: "nope" })).toMatchObject({ ok: false, show: expect.stringContaining("isn't registered") });
    expect(await validateAuthorizeRequest({ ...base, redirect_uri: "https://evil.example/cb" })).toMatchObject({ ok: false, show: expect.stringContaining("return address") });
    expect(await validateAuthorizeRequest({ ...base, code_challenge_method: "plain" })).toMatchObject({ ok: false, redirect: expect.stringContaining("error=invalid_request") });
    expect(await validateAuthorizeRequest({ ...base, scope: "orbit:write" })).toMatchObject({ ok: false, redirect: expect.stringContaining("error=invalid_scope") });
    expect(await validateAuthorizeRequest({ ...base, resource: "https://other.example/mcp" })).toMatchObject({ ok: false, redirect: expect.stringContaining("error=invalid_target") });
    // No scope asked: read plus planning (tasks and reminders). Asking for read only grants only read.
    expect(await validateAuthorizeRequest(base)).toMatchObject({ ok: true, value: { scope: "orbit:read orbit:plan", resource: RESOURCE } });
    expect(await validateAuthorizeRequest({ ...base, scope: "orbit:read" })).toMatchObject({ ok: true, value: { scope: "orbit:read" } });
    expect(await validateAuthorizeRequest({ ...base, scope: "orbit:plan" })).toMatchObject({ ok: true, value: { scope: "orbit:read orbit:plan" } });
  });

  it("exchanges a code once with the right PKCE verifier, rotates refresh tokens and revokes", async () => {
    const userId = await makeUser("oauth-owner");
    const { client_id } = await registerClient({ client_name: "Claude", redirect_uris: [REDIRECT] });
    const { verifier, challenge } = pkce();

    const badCode = await authorize(userId, client_id, challenge);
    await expect(exchangeCode({ code: badCode, client_id, redirect_uri: REDIRECT, code_verifier: pkce().verifier })).rejects.toMatchObject({ code: "invalid_grant" });
    // A failed attempt still used up that code.
    await expect(exchangeCode({ code: badCode, client_id, redirect_uri: REDIRECT, code_verifier: verifier })).rejects.toMatchObject({ code: "invalid_grant" });

    const code = await authorize(userId, client_id, challenge);
    const t = await exchangeCode({ code, client_id, redirect_uri: REDIRECT, code_verifier: verifier, resource: RESOURCE });
    expect(t).toMatchObject({ token_type: "Bearer", expires_in: 3600, scope: expect.stringMatching(/^orbit:read/) });
    await expect(exchangeCode({ code, client_id, redirect_uri: REDIRECT, code_verifier: verifier })).rejects.toMatchObject({ code: "invalid_grant" });

    const info = await verifyAccessToken(t.access_token);
    expect(info).toMatchObject({ clientId: client_id, scopes: expect.arrayContaining(["orbit:read"]), extra: { userId } });
    expect(info.resource?.toString()).toBe(RESOURCE);
    // Tokens are stored hashed, never as issued.
    const grant = await db.oAuthGrant.findFirstOrThrow({ where: { userId } });
    expect(JSON.stringify(grant)).not.toContain(t.access_token);
    expect(JSON.stringify(grant)).not.toContain(t.refresh_token);

    const t2 = await refreshTokens({ refresh_token: t.refresh_token, client_id });
    expect(t2.access_token).not.toBe(t.access_token);
    await expect(verifyAccessToken(t.access_token)).rejects.toThrow(/invalid/);
    await expect(refreshTokens({ refresh_token: t.refresh_token, client_id })).rejects.toMatchObject({ code: "invalid_grant" });
    await expect(refreshTokens({ refresh_token: t2.refresh_token, client_id: "someone-else" })).rejects.toMatchObject({ code: "invalid_grant" });
    expect((await verifyAccessToken(t2.access_token)).extra?.userId).toBe(userId);

    // Expired access tokens are refused.
    await expect(verifyAccessToken(t2.access_token, new Date(Date.now() + 2 * 3600_000))).rejects.toThrow(/expired/);

    await revokeToken(t2.refresh_token);
    await expect(verifyAccessToken(t2.access_token)).rejects.toThrow(/invalid/);
  });

  it("lists connected apps and disconnects only the owner's", async () => {
    const owner = await makeUser("oauth-apps");
    const other = await makeUser("oauth-other");
    const { client_id } = await registerClient({ client_name: "Claude", redirect_uris: [REDIRECT] });
    const { verifier, challenge } = pkce();
    const t = await exchangeCode({ code: await authorize(owner, client_id, challenge), client_id, code_verifier: verifier });
    const [app] = await listConnectedApps(owner);
    expect(app).toMatchObject({ name: "Claude" });
    expect(await listConnectedApps(other)).toEqual([]);
    expect(await disconnectApp(other, app.id)).toBe(false);
    expect((await verifyAccessToken(t.access_token)).extra?.userId).toBe(owner);
    expect(await disconnectApp(owner, app.id)).toBe(true);
    await expect(verifyAccessToken(t.access_token)).rejects.toThrow(/invalid/);
  });
});
