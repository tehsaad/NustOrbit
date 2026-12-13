import { describe, expect, it } from "vitest";
import { fmtEventWhen } from "@/lib/format";

describe("fmtEventWhen", () => {
  const tz = "Asia/Karachi";
  // 2026-12-14 00:00 in Karachi
  const midnight = new Date("2026-12-13T19:00:00Z");

  it("shows only the date for an all-day (date-only) item, never 00:00", () => {
    expect(fmtEventWhen({ startsAt: midnight, allDay: true }, tz)).toBe("Mon 14 Dec");
  });

  it("shows date and time for a timed item", () => {
    expect(fmtEventWhen({ startsAt: new Date("2026-12-24T11:09:00Z"), allDay: false }, tz)).toBe("Thu 24 Dec, 16:09");
  });
});
