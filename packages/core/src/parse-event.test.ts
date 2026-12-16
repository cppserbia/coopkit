import { describe, expect, it } from "bun:test";
import { parseNormalizedEvent } from "./parse-event.js";

describe("parseNormalizedEvent", () => {
  it("turns the ISO date string into a Date and keeps unknown keys", () => {
    const event = parseNormalizedEvent(
      JSON.stringify({ id: "a", title: "T", date: "2026-05-09T16:00:00Z", fields: { x: "y" } })
    );
    expect(event.date).toEqual(new Date("2026-05-09T16:00:00Z"));
    expect((event as unknown as { fields: unknown }).fields).toEqual({ x: "y" });
  });

  it("names the missing or invalid field", () => {
    expect(() => parseNormalizedEvent('{"title":"T","date":"2026-01-01"}')).toThrow("`id`");
    expect(() => parseNormalizedEvent('{"id":"a","date":"2026-01-01"}')).toThrow("`title`");
    expect(() => parseNormalizedEvent('{"id":"a","title":"T"}')).toThrow("`date`");
    expect(() => parseNormalizedEvent('{"id":"a","title":"T","date":"soon"}')).toThrow("soon");
  });
});
