import { describe, expect, it } from "bun:test";
import path from "node:path";
import { dateFields, defaultFields, fillText, resolveFields } from "./fields.js";
import { project } from "./testing/fixtures.js";

describe("resolveFields", () => {
  it("takes the first source with a value, and reads dotted keys", () => {
    const mapping = { title: ["banner_title", "title"], speaker: "speaker.name" };
    const data = { title: " Talk ", speaker: { name: "Ana" } };
    expect(resolveFields(mapping, data, "/")).toEqual({ title: "Talk", speaker: "Ana" });
    expect(resolveFields(mapping, { ...data, banner_title: ["A", "B"] }, "/").title).toEqual([
      "A",
      "B",
    ]);
  });

  it("returns an empty field, not a missing one, so it replaces the default", () => {
    expect(resolveFields({ venue: "banner_venue" }, { venue: "Hall" }, "/")).toEqual({ venue: "" });
  });

  it("finds an image whatever its extension", () => {
    const dir = project({ "presenters/ana.JPG": "x", "presenters/ana.md": "x" });
    const mapping = { avatar: { file: "presenters/{presenter}.*" } };
    expect(resolveFields(mapping, { presenter: "ana" }, dir).avatar).toBe(
      path.join(dir, "presenters", "ana.JPG")
    );
    expect(resolveFields(mapping, { presenter: "bob" }, dir).avatar).toBe("");
    expect(resolveFields(mapping, {}, dir).avatar).toBe("");
  });
});

describe("dateFields", () => {
  const late = new Date("2026-05-09T23:30:00Z");

  it("prints the UTC clock reading when there is no timezone", () => {
    const fields = dateFields(late);
    expect(fields).toMatchObject({ weekday: "Saturday", day: "9", month: "5", time: "23:30" });
    expect(fields.timezoneName).toBe("");
  });

  it("converts to the timezone when there is one, across midnight", () => {
    expect(dateFields(late, "en-US", "Europe/Belgrade")).toMatchObject({
      weekday: "Sunday",
      day: "10",
      time: "01:30",
    });
  });

  it("prints midnight as 00, not 24", () => {
    expect(dateFields(new Date("2026-05-09T00:05:00Z")).time).toBe("00:05");
  });

  it("uses the locale for names, in the form a date uses", () => {
    const fields = dateFields(late, "sr-Latn");
    expect(fields.weekday).toBe("subota");
    expect(dateFields(late, "pl").monthName).toBe("maja");
  });
});

describe("defaultFields", () => {
  it("leaves unknown fields empty", () => {
    const event = { id: "x", title: "T", date: new Date(0), description: "" };
    expect(defaultFields(event as Parameters<typeof defaultFields>[0])).toMatchObject({
      title: "T",
      speaker: "",
      venue: "",
      avatar: "",
    });
  });
});

describe("fillText", () => {
  it("drops an optional part when a field in it is empty", () => {
    const text = "{day}. {month}.[ @ {venue}]";
    expect(fillText(text, { day: "9", month: "5", venue: "Hall" }, "x")).toBe("9. 5. @ Hall");
    expect(fillText(text, { day: "9", month: "5", venue: "" }, "x")).toBe("9. 5.");
  });

  it("does not treat a value as another placeholder", () => {
    expect(fillText("{title}", { title: "{day} [x]", day: "9" }, "x")).toBe("{day} [x]");
  });

  it("lists the known fields when one is misspelled", () => {
    expect(() => fillText("{place}", { venue: "" }, "slots.date.text")).toThrow(
      /slots\.date\.text uses \{place\}.*Known fields: venue/
    );
  });
});
