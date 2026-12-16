import { describe, expect, it } from "vitest";
import { shouldOfferApk } from "@/components/native/get-app-prompt";

const pixel = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const tablet = "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const desktop = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

describe("shouldOfferApk", () => {
  it("offers the APK in an Android phone browser only", () => {
    expect(shouldOfferApk(pixel, false)).toBe(true);
    expect(shouldOfferApk(pixel, true)).toBe(false); // already inside the Orbit app
    expect(shouldOfferApk(tablet, false)).toBe(false);
    expect(shouldOfferApk(iphone, false)).toBe(false);
    expect(shouldOfferApk(desktop, false)).toBe(false);
  });
});
