import { describe, expect, it } from "vitest";
import { olderThan } from "@/components/sync/sync-now-bar";

describe("extension version check", () => {
  it("compares dotted versions", () => {
    expect(olderThan("1.2.0", "1.4.0")).toBe(true);
    expect(olderThan("1.4.0", "1.4.0")).toBe(false);
    expect(olderThan("1.10.0", "1.4.0")).toBe(false);
    expect(olderThan("1.4", "1.4.1")).toBe(true);
  });
});
