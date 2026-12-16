import { describe, expect, it } from "bun:test";
import path from "node:path";
import { collectFonts, fontFamilies } from "./fonts.js";
import { FONT, FONT_DIR, project } from "./testing/fixtures.js";

describe("fonts", () => {
  it("reads family names from the font file", () => {
    expect(fontFamilies(FONT)).toContain("IBM Plex Sans");
    // A weight other than regular names the shared family as its typographic family.
    expect(fontFamilies(path.join(FONT_DIR, "IBMPlexSans-SemiBold.ttf"))).toContain(
      "IBM Plex Sans"
    );
  });

  it("names the file when it is not a font", () => {
    const dir = project({ "a.ttf": "not a font" });
    expect(() => fontFamilies(path.join(dir, "a.ttf"))).toThrow(/Could not read .*a\.ttf/);
  });

  it("expands folders and rejects web fonts", () => {
    expect(collectFonts([FONT_DIR]).map((f) => path.basename(f))).toEqual([
      "IBMPlexSans-Regular.ttf",
      "IBMPlexSans-SemiBold.ttf",
    ]);
    const dir = project({ "a.woff2": "" });
    expect(() => collectFonts([path.join(dir, "a.woff2")])).toThrow(/convert .woff/);
    expect(() => collectFonts([path.join(dir, "nope")])).toThrow(/Font path not found/);
  });
});
