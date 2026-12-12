import { createMcpHandler, getOAuthProtectedResourceMetadataUrl, requireBearerAuth } from "@modelcontextprotocol/server";
import { createOrbitMcpServer } from "@/server/mcp/server";
import { verifyAccessToken } from "@/server/oauth/core";
import { MCP_SCOPE, mcpResourceUrl } from "@/server/oauth/config";
import { hitRateLimit } from "@/server/rate-limit";

/**
 * Orbit's remote MCP server (Streamable HTTP), for Claude's custom connector.
 * Every request needs an OAuth access token issued by Orbit for this endpoint;
 * the student it belongs to is the only one whose data the tools can read.
 */

export const maxDuration = 30;
export const dynamic = "force-dynamic";

const MCP_CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

/** Requests per user per minute (initialize, list and each tool call all count). */
const PER_MINUTE = 120;

function withCors(res: Response): Response {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(MCP_CORS)) headers.set(k, v);
  headers.set("Cache-Control", "no-store");
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

let gate: ((request: Request) => ReturnType<ReturnType<typeof requireBearerAuth>>) | null = null;
const bearer = () =>
  (gate ??= requireBearerAuth({
    verifier: { verifyAccessToken: (token) => verifyAccessToken(token) },
    requiredScopes: [MCP_SCOPE],
    expectedResource: mcpResourceUrl(),
    resourceMetadataUrl: getOAuthProtectedResourceMetadataUrl(mcpResourceUrl()),
  }));

const handler = createMcpHandler(
  (ctx) => {
    const userId = ctx.authInfo?.extra?.userId;
    if (typeof userId !== "string") throw new Error("No authenticated user");
    return createOrbitMcpServer(userId, ctx.authInfo?.scopes ?? []);
  },
  { legacy: "stateless", maxRequestBodySize: 256 * 1024 },
);

async function serve(request: Request): Promise<Response> {
  const auth = await bearer()(request);
  if (auth instanceof Response) return withCors(auth);
  const userId = auth.extra?.userId as string;
  const limit = await hitRateLimit(`mcp:${userId}`, PER_MINUTE, 60);
  if (!limit.allowed) {
    return withCors(Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "Too many requests. Wait a minute and try again." } }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } }));
  }
  return withCors(await handler.fetch(request, { authInfo: auth }));
}

export const GET = serve;
export const POST = serve;
export const DELETE = serve;
export function OPTIONS() {
  return new Response(null, { status: 204, headers: MCP_CORS });
}
