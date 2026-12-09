"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/server/auth/session";
import { recordAudit } from "@/server/audit";
import { issueAuthorizationCode, validateAuthorizeRequest, type AuthorizeParams } from "@/server/oauth/core";

const FIELDS = ["response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "scope", "state", "resource"] as const;

/** The student's Allow / Deny on the connector consent screen. */
export async function decideAuthorization(fd: FormData): Promise<void> {
  const user = await requireUser();
  const params: AuthorizeParams = {};
  for (const f of FIELDS) {
    const v = fd.get(f);
    if (typeof v === "string" && v) params[f] = v;
  }
  const check = await validateAuthorizeRequest(params);
  if (!check.ok) redirect("redirect" in check ? check.redirect : "/settings");
  if (fd.get("decision") !== "allow") {
    const u = new URL(check.value.redirectUri);
    u.searchParams.set("error", "access_denied");
    u.searchParams.set("error_description", "The student declined access.");
    if (check.value.state) u.searchParams.set("state", check.value.state);
    redirect(u.toString());
  }
  await recordAudit({ userId: user.id, action: "oauth.connector_authorized", targetType: "oauth_client", targetId: check.value.client.id, metadata: { clientName: check.value.client.name } });
  redirect(await issueAuthorizationCode(user.id, check.value));
}
