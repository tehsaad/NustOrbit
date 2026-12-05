import { createVerify, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { parseServiceAccount, serviceAccountJwt } from "@/server/notify/fcm";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const sa = { project_id: "orbit-test", client_email: "fcm@orbit-test.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString() };

describe("Firebase service account", () => {
  it("accepts raw or base64 JSON and rejects incomplete keys", () => {
    expect(parseServiceAccount(JSON.stringify(sa))?.project_id).toBe("orbit-test");
    expect(parseServiceAccount(Buffer.from(JSON.stringify(sa)).toString("base64"))?.client_email).toBe(sa.client_email);
    expect(parseServiceAccount(JSON.stringify({ project_id: "x" }))).toBeNull();
    expect(parseServiceAccount("not json")).toBeNull();
    expect(parseServiceAccount("")).toBeNull();
  });

  it("signs a valid RS256 JWT for the FCM scope", () => {
    const jwt = serviceAccountJwt(sa, 1_800_000_000);
    const [h, c, sig] = jwt.split(".");
    const claims = JSON.parse(Buffer.from(c, "base64url").toString());
    expect(JSON.parse(Buffer.from(h, "base64url").toString())).toEqual({ alg: "RS256", typ: "JWT" });
    expect(claims).toEqual({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: 1_800_000_000, exp: 1_800_003_600 });
    const v = createVerify("RSA-SHA256");
    v.update(`${h}.${c}`);
    expect(v.verify(publicKey, Buffer.from(sig, "base64url"))).toBe(true);
  });
});
