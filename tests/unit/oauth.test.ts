import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { isAllowedRedirectUri, pkceMatches, sameResource } from "@/domain/oauth";
import { afterSignInPath, twoFactorPath } from "@/lib/next-path";

describe("connector OAuth helpers", () => {
  it("verifies PKCE S256", () => {
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    expect(challenge).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"); // RFC 7636 appendix B
    expect(pkceMatches(verifier, challenge)).toBe(true);
    expect(pkceMatches(`${verifier}x`, challenge)).toBe(false);
    expect(pkceMatches("short", createHash("sha256").update("short").digest("base64url"))).toBe(false);
  });

  it("accepts only safe redirect URIs", () => {
    expect(isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(isAllowedRedirectUri("http://localhost:6274/oauth/callback")).toBe(true);
    expect(isAllowedRedirectUri("http://127.0.0.1:33418/cb")).toBe(true);
    expect(isAllowedRedirectUri("http://example.com/cb")).toBe(false);
    expect(isAllowedRedirectUri("https://example.com/cb#x")).toBe(false);
    expect(isAllowedRedirectUri("https://user:pw@example.com/cb")).toBe(false);
    expect(isAllowedRedirectUri("javascript:alert(1)")).toBe(false);
    expect(isAllowedRedirectUri("not a url")).toBe(false);
  });

  it("compares resource identifiers", () => {
    expect(sameResource("https://nustorbit.vercel.app/api/mcp", "https://nustorbit.vercel.app/api/mcp/")).toBe(true);
    expect(sameResource("https://nustorbit.vercel.app/api/mcp#x", "https://nustorbit.vercel.app/api/mcp")).toBe(true);
    expect(sameResource("https://evil.example/api/mcp", "https://nustorbit.vercel.app/api/mcp")).toBe(false);
  });

  it("returns to the authorize page after sign-in, and nowhere else", () => {
    const next = "/oauth/authorize?client_id=abc&state=1";
    expect(afterSignInPath(`?next=${encodeURIComponent(next)}`)).toBe(next);
    expect(twoFactorPath(`?next=${encodeURIComponent(next)}`)).toBe(`/sign-in/two-factor?next=${encodeURIComponent(next)}`);
    expect(afterSignInPath("?next=https://evil.example")).toBe("/dashboard");
    expect(afterSignInPath("?next=//evil.example/oauth/authorize?x")).toBe("/dashboard");
    expect(afterSignInPath("?next=/settings")).toBe("/dashboard");
    expect(afterSignInPath("")).toBe("/dashboard");
    expect(twoFactorPath("")).toBe("/sign-in/two-factor");
  });
});
