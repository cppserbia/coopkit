import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { loadBannersConfig } from "./config.js";
import {
  type CreateBannersFromFileOptions,
  createBanners,
  createBannersFromFile,
} from "./create-banners.js";
import { EVENT, SIMPLE, configJson, pixels, project, solid, svg } from "./testing/fixtures.js";

const ID = "2026-05-09-hello";
const URL_ = `https://example.org/out/${ID}.jpg`;
const story = { template: "wide.svg", width: 800, height: 400 };

interface Setup {
  event?: string;
  config?: Record<string, unknown>;
  files?: Record<string, string | Buffer>;
}

function setup({ event = EVENT, config, files }: Setup = {}) {
  const dir = project({
    "coopkit.config.json": configJson(config),
    "templates/wide.svg": SIMPLE,
    [`events/${ID}.md`]: event,
    ...files,
  });
  const eventFile = path.join(dir, "events", `${ID}.md`);
  const logs: string[] = [];
  return {
    dir,
    eventFile,
    logs,
    read: () => fs.readFileSync(eventFile, "utf8"),
    run: (options: Partial<CreateBannersFromFileOptions> = {}) =>
      createBannersFromFile({
        eventFile,
        config: loadBannersConfig(path.join(dir, "coopkit.config.json")),
        log: (m) => logs.push(m),
        ...options,
      }),
  };
}

const withImage = (url: string): string => EVENT.replace("000Z\n", `000Z\nimageUrl: ${url}\n`);

describe("createBannersFromFile", () => {
  it("publishes every format and writes the primary one back", async () => {
    const s = setup({
      config: { formats: { wide: { ...story, width: 400, height: 200 }, story } },
    });
    const result = await s.run();
    expect(result.status).toBe("published");
    const out = path.join(s.dir, "out");
    expect(fs.readdirSync(out).sort()).toEqual([`${ID}-story.jpg`, `${ID}.jpg`]);
    expect((await pixels(path.join(out, `${ID}-story.jpg`))).width).toBe(800);
    expect(s.read()).toBe(
      EVENT.replace(
        "000Z\n---",
        `000Z\nimageUrl: "${URL_}"\nimageWidth: 400\nimageHeight: 200\n---`
      )
    );
    expect(result.changedFiles.sort()).toEqual(
      [s.eventFile, path.join(out, `${ID}.jpg`), path.join(out, `${ID}-story.jpg`)].sort()
    );
  });

  it("changes nothing on a second run, and only the image after a title edit", async () => {
    const s = setup();
    await s.run();
    const again = await s.run();
    expect(again).toMatchObject({ status: "unchanged", changedFiles: [] });

    fs.writeFileSync(s.eventFile, s.read().replace("Hello, C++", "Another title"));
    const edited = await s.run();
    expect(edited.status).toBe("published");
    expect(edited.changedFiles).toEqual([path.join(s.dir, "out", `${ID}.jpg`)]);
  });

  it("never touches a banner someone made by hand", async () => {
    const custom = setup({ event: EVENT.replace("---\n\n#", "custom_banner: true\n---\n\n#") });
    expect(await custom.run({ force: true })).toMatchObject({ status: "skipped" });

    const foreign = setup({ event: withImage("https://partner.example/poster.png") });
    expect(await foreign.run()).toMatchObject({ status: "skipped", changedFiles: [] });
    expect(foreign.logs.join()).toMatch(/partner\.example\/poster\.png.*--force/);
    expect(fs.existsSync(path.join(foreign.dir, "out"))).toBe(false);
    expect(await foreign.run({ force: true })).toMatchObject({ status: "published" });
  });

  it("treats a <placeholder> as no image yet", async () => {
    const s = setup({ event: withImage('"<to be generated>"') });
    expect(await s.run({ onlyMissing: true })).toMatchObject({ status: "published" });
  });

  it("onlyMissing and since limit a catch-up run", async () => {
    const done = setup({ event: withImage(URL_) });
    expect(await done.run({ onlyMissing: true })).toMatchObject({ status: "skipped" });
    const old = setup();
    expect(await old.run({ since: new Date("2026-06-01") })).toMatchObject({ status: "skipped" });
    expect(await old.run({ since: new Date("2026-05-09") })).toMatchObject({ status: "published" });
  });

  it("a dry run writes previews and leaves the repo alone", async () => {
    const s = setup();
    const dryRunDir = path.join(s.dir, "preview");
    const result = await s.run({ dryRunDir });
    expect(result).toMatchObject({ status: "dry-run", changedFiles: [] });
    expect(fs.readdirSync(dryRunDir)).toEqual([`${ID}.jpg`]);
    expect(s.read()).toBe(EVENT);
    expect(fs.existsSync(path.join(s.dir, "out"))).toBe(false);
  });

  it("publishes nothing when one of the formats can't be rendered", async () => {
    const config = { formats: { wide: story, bad: { ...story, template: "bad.svg" } } };
    const s = setup({ config, files: { "templates/bad.svg": svg("<rect/>") } });
    await expect(s.run()).rejects.toThrow(/bad\.svg.*nowhere to put "title"/);
    expect(fs.existsSync(path.join(s.dir, "out"))).toBe(false);
    expect(s.read()).toBe(EVENT);
  });

  it("maps frontmatter fields, and lets the extractor win", async () => {
    const template = SIMPLE.replace(
      "</svg>",
      '<image id="avatar" x="300" y="100" width="50" height="50" href="none.png"/></svg>'
    );
    const files = {
      "templates/wide.svg": template,
      "red.png": await solid("#f00"),
      "blue.png": await solid("#00f"),
      "fields.mjs":
        "export default ({ frontmatter }) => frontmatter.team ? { avatar: `${frontmatter.team}.png` } : {};",
    };
    const config = { fields: { avatar: "photo" }, extractor: "fields.mjs" };
    const color = async (event: string) => {
      const s = setup({ event, config, files });
      await s.run();
      const [r, , b] = (await pixels(path.join(s.dir, "out", `${ID}.jpg`))).at(325, 125);
      return r > b ? "red" : "blue";
    };
    const mapped = EVENT.replace("title:", "photo: red.png\ntitle:");
    expect(await color(mapped)).toBe("red");
    expect(await color(mapped.replace("title:", "team: blue\ntitle:"))).toBe("blue");
  });

  it("rejects an extractor without a default export", async () => {
    const s = setup({ config: { extractor: "x.mjs" }, files: { "x.mjs": "export const a = 1;" } });
    await expect(s.run()).rejects.toThrow(/must have a default export/);
  });

  it("draws an avatar found in the repo, and names a missing one", async () => {
    const template = SIMPLE.replace(
      "</svg>",
      '<image id="avatar" x="300" y="100" width="50" height="50" href="none.png"/></svg>'
    );
    const config = { fields: { avatar: "photo" } };
    const files = { "templates/wide.svg": template, "p/ana.png": await solid("#f00") };
    const event = EVENT.replace("title:", "photo: /p/ana.png\ntitle:");
    const s = setup({ event, config, files });
    await s.run();
    const [r, g] = (await pixels(path.join(s.dir, "out", `${ID}.jpg`))).at(325, 125);
    expect(r).toBeGreaterThan(240);
    expect(g).toBeLessThan(15);

    const missing = setup({ event, config, files: { "templates/wide.svg": template } });
    await expect(missing.run()).rejects.toThrow(/avatar image was not found/);
  });

  it("warns when the banner date ignores the meetup timezone", async () => {
    const s = setup();
    fs.writeFileSync(
      path.join(s.dir, "coopkit.config.json"),
      configJson({}, { timezone: "America/Chicago" })
    );
    await s.run();
    expect(s.logs.join()).toMatch(/banners\.timezone is not set/);
  });
});

describe("createBanners", () => {
  it("hands the published URLs to the caller", async () => {
    const s = setup();
    const config = loadBannersConfig(path.join(s.dir, "coopkit.config.json"));
    const event = { id: "from-cms", title: "Talk", date: new Date(), description: "" };
    let url = "";
    await createBanners({
      event: event as Parameters<typeof createBanners>[0]["event"],
      config,
      log: () => {},
      onPublished: ({ banners }) => {
        url = banners.wide?.url ?? "";
      },
    });
    expect(url).toBe("https://example.org/out/from-cms.jpg");
    const outside = { ...event, id: "../x" } as Parameters<typeof createBanners>[0]["event"];
    await expect(createBanners({ event: outside, config })).rejects.toThrow(/can't be used/);
  });
});
