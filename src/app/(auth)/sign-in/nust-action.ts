"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { signInWithNust, type NustSignInResult } from "@/server/auth/nust-signin";

const schema = z.object({
  login: z.string().trim().min(3, "Enter your NUST email").max(150),
  password: z.string().min(1, "Enter your password").max(256),
  consent: z.literal("on", { message: "Allow Orbit to keep your login for background sync" }),
});

export async function nustSignInAction(_: NustSignInResult | null, fd: FormData): Promise<NustSignInResult> {
  const parsed = schema.safeParse({ login: fd.get("login"), password: fd.get("password"), consent: fd.get("consent") });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  return signInWithNust({ login: parsed.data.login, password: parsed.data.password, remember: fd.get("remember") === "on", headers: await headers() });
}
