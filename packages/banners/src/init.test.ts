import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { loadBannersConfig } from "./config.js";
import { createBannersFromFile } from "./create-banners.js";
import { initTemplates } from "./init.js";
import { EVENT, PUBLISH, project, scratch, solid } from "./testing/fixtures.js";

describe("initTemplates", () => {
  it("creates a set that renders every format as is", async () => {
    const dir = project({ "events/2026-05-09-a.md": EVENT, "brand.PNG": await solid("#f00") });
    const settings = initTemplates({
      dir: path.join(dir, "banner-templates"),
      name: "C++ & <friends>",
      background: "#FFF",
      text: "#111111",
      logo: path.join(dir, "brand.PNG"),
    });
    fs.writeFileSync(
      path.join(dir, "coopkit.config.json"),
      JSON.stringify({ banners: { ...settings, publish: PUBLISH } })
    );
    const logs: string[] = [];
    const result = await createBannersFromFile({
      eventFile: path.join(dir, "events", "2026-05-09-a.md"),
      config: loadBannersConfig(path.join(dir, "coopkit.config.json")),
      log: (m) => logs.push(m),
    });
    expect(result.status).toBe("published");
    expect(fs.readdirSync(path.join(dir, "out"))).toHaveLength(5);
    expect(logs.filter((l) => l.includes("[warn]"))).toEqual([]);

    const wide = fs.readFileSync(path.join(dir, "banner-templates", "wide.svg"), "utf8");
    expect(wide).toContain("C++ &amp; &lt;friends&gt;");
    expect(wide).toContain('"logo.png"');
    expect(wide).not.toContain("#0f172a");
    // The font's licence has to travel with it.
    expect(fs.readdirSync(path.join(dir, "banner-templates", "fonts"))).toContain(
      "IBMPlexSans-LICENSE.txt"
    );
  });

  it("refuses a folder with files in it, and bad colors", () => {
    const dir = project({ "a.txt": "" });
    expect(() => initTemplates({ dir })).toThrow(/not empty/);
    expect(() => initTemplates({ dir: path.join(scratch(), "x"), accent: "red" })).toThrow(
      /--accent must be a hex color/
    );
  });
});
