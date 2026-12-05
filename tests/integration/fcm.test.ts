import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { _resetFcmTokenCache, sendFcm } from "@/server/notify/fcm";
import { makeUser } from "./helpers";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const SA = JSON.stringify({ project_id: "orbit-test", client_email: "fcm@orbit-test.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString() });

function fakeGoogle(opts: { gone?: string[] } = {}) {
  const sent: { token: string; title: string; url: string; channel: string }[] = [];
  let auths = 0;
  const fetcher = (async (input: URL | string, init: RequestInit = {}) => {
    const url = String(input);
    if (url === "https://oauth2.googleapis.com/token") {
      auths++;
      expect(new URLSearchParams(String(init.body)).get("grant_type")).toBe("urn:ietf:params:oauth:grant-type:jwt-bearer");
      return new Response(JSON.stringify({ access_token: "ya29.test", expires_in: 3600 }), { status: 200 });
    }
    expect(url).toBe("https://fcm.googleapis.com/v1/projects/orbit-test/messages:send");
    expect(new Headers(init.headers).get("authorization")).toBe("Bearer ya29.test");
    const m = JSON.parse(String(init.body)).message;
    if (opts.gone?.includes(m.token)) return new Response(JSON.stringify({ error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }), { status: 404 });
    sent.push({ token: m.token, title: m.notification.title, url: m.data.url, channel: m.android.notification.channel_id });
    return new Response(JSON.stringify({ name: "projects/orbit-test/messages/1" }), { status: 200 });
  }) as unknown as typeof fetch;
  return { fetcher, sent, auths: () => auths };
}

beforeEach(() => {
  process.env.FIREBASE_SERVICE_ACCOUNT = SA;
  _resetFcmTokenCache();
});
afterEach(() => {
  delete process.env.FIREBASE_SERVICE_ACCOUNT;
});

describe("Firebase background notifications", () => {
  it("is a no-op until a service account is configured", async () => {
    delete process.env.FIREBASE_SERVICE_ACCOUNT;
    const userId = await makeUser("fcm-off");
    expect(await sendFcm(userId, { title: "x" })).toEqual({ delivered: 0, error: "Firebase is not configured" });
  });

  it("sends to every registered phone with the update channel and tap URL, reusing the access token", async () => {
    const userId = await makeUser("fcm-send");
    await db.deviceToken.createMany({ data: [{ userId, token: "phone-token-aaaaaaaaaaaaaaaaaaaa" }, { userId, token: "phone-token-bbbbbbbbbbbbbbbbbbbb" }] });
    const g = fakeGoogle();
    expect(await sendFcm(userId, { title: "Orbit: something new", body: "CS-212 · New mark: Quiz 3", url: "/marks" }, g.fetcher)).toEqual({ delivered: 2 });
    expect(g.sent.map((s) => [s.title, s.url, s.channel])).toEqual([
      ["Orbit: something new", "/marks", "orbit-updates"],
      ["Orbit: something new", "/marks", "orbit-updates"],
    ]);
    await sendFcm(userId, { title: "again" }, g.fetcher);
    expect(g.auths()).toBe(1);
  });

  it("removes tokens Firebase reports as unregistered and never sends off-site URLs", async () => {
    const userId = await makeUser("fcm-prune");
    await db.deviceToken.createMany({ data: [{ userId, token: "old-token-cccccccccccccccccccccc" }, { userId, token: "new-token-dddddddddddddddddddddd" }] });
    const g = fakeGoogle({ gone: ["old-token-cccccccccccccccccccccc"] });
    expect(await sendFcm(userId, { title: "t", url: "https://evil.example" }, g.fetcher)).toEqual({ delivered: 1 });
    expect(g.sent[0].url).toBe("/");
    expect((await db.deviceToken.findMany({ where: { userId } })).map((d) => d.token)).toEqual(["new-token-dddddddddddddddddddddd"]);
  });
});
