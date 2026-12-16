import { describe, expect, it } from "bun:test";
import path from "node:path";
import type { Fields } from "../fields.js";
import { openTemplates } from "../templates.js";
import {
  FONT,
  type pixels as Pixels,
  SIMPLE,
  TITLE,
  pixels,
  project,
  solid,
  svg,
} from "../testing/fixtures.js";
import { rendererFor } from "./index.js";
import type { FormatConfig, SlotConfig } from "./renderer.js";

interface Options {
  fields?: Fields;
  slots?: Record<string, SlotConfig>;
  format?: Partial<FormatConfig>;
  images?: Record<string, string>;
  files?: Record<string, string | Buffer>;
  fonts?: string[];
}

async function render(
  template: string,
  options: Options = {}
): Promise<{ image: Awaited<ReturnType<typeof Pixels>>; logs: string[] }> {
  const dir = project({ "t.svg": template, ...options.files });
  const logs: string[] = [];
  const png = await rendererFor("t.svg").render({
    name: "wide",
    format: { template: "t.svg", width: 400, height: 200, ...options.format },
    slots: options.slots ?? {},
    fields: { title: "Hi", speaker: "", date: "", time: "", venue: "", ...options.fields },
    images: options.images ?? {},
    templates: await openTemplates({ dir }, "/"),
    fonts: options.fonts ?? [FONT],
    log: (m) => logs.push(m),
  });
  return { image: await pixels(png), logs };
}

const black = '<rect width="400" height="200" fill="#000"/>';

describe("text", () => {
  it("draws the title at the requested pixel size", async () => {
    const { image } = await render(SIMPLE, { format: { width: 800, height: 400 } });
    expect([image.width, image.height]).toEqual([800, 400]);
    expect(image.bright()).toBeDefined();
  });

  it("shrinks text to its guide box, and never draws the box", async () => {
    const template = svg(
      `${black}<rect id="title_box" x="10" y="0" width="100" height="90" fill="#fff"/>${TITLE}`
    );
    const { image } = await render(template, { fields: { title: "A title far too long for it" } });
    const box = image.bright();
    expect(box?.left).toBeGreaterThanOrEqual(10);
    expect(box?.right).toBeLessThanOrEqual(111);
    expect(box?.right).toBeGreaterThan(95);
    expect(image.at(50, 5)).toEqual([0, 0, 0]);
  });

  it("enlarges text only with fit: fill, up to maxFontSize", async () => {
    const template = svg(`${black}<rect id="title_box" x="10" width="300" height="9"/>${TITLE}`);
    const width = async (slot: SlotConfig): Promise<number> => {
      const box = (await render(template, { slots: { title: slot } })).image.bright();
      return (box?.right ?? 0) - (box?.left ?? 0);
    };
    const normal = await width({});
    expect(await width({ fit: "fill", maxFontSize: 40 })).toBeGreaterThan(normal * 1.8);
    expect(await width({ fit: "fill" })).toBeGreaterThan(280);
  });

  it("spreads a title over numbered lines and clears the unused ones", async () => {
    const line = (i: number): string =>
      `<text id="title_${i}" x="10" y="${i * 50}" font-family="IBM Plex Sans" font-size="20" fill="#fff">Old</text>`;
    const template = svg(
      `${black}<rect id="title_1_box" width="120" height="9"/>${line(1)}${line(2)}${line(3)}`
    );
    const { image } = await render(template, { fields: { title: "Two lines of text" } });
    const box = image.bright();
    expect(box?.top).toBeLessThan(50);
    expect(box?.bottom).toBeGreaterThan(80);
    expect(box?.bottom).toBeLessThan(110);
  });

  it("names characters the font doesn't have instead of drawing empty boxes", async () => {
    const title = (text: string) => render(SIMPLE, { fields: { title: text } });
    await expect(title("🎉 Five years 日")).rejects.toThrow(/no character for 🎉 日 in "title"/);
    const { image } = await title("Ћирилица, Čukić & <T> “ok”");
    expect(image.bright()).toBeDefined();
  });

  it("hides only guide boxes, not every id that ends in _box", async () => {
    const template = svg(
      `${black}${TITLE}<rect id="info_box" x="300" y="100" width="50" height="50" fill="#fff"/>`
    );
    expect((await render(template)).image.at(325, 125)).toEqual([255, 255, 255]);
  });

  it("explains a template with nowhere to put the title", async () => {
    await expect(render(svg(`${black}<text id="heading">x</text>`))).rejects.toThrow(
      /nowhere to put "title"/
    );
    await expect(render(SIMPLE, { slots: { title: { ids: ["nope"] } } })).rejects.toThrow(
      /no element with id="nope".*Text elements in this template: title/
    );
  });
});

describe("fonts", () => {
  const other = TITLE.replace("IBM Plex Sans", "Comic Sans MS").replace('id="title"', 'id="note"');

  it("fails for a font it doesn't have instead of drawing nothing", async () => {
    await expect(render(svg(`${black}${TITLE}${other}`))).rejects.toThrow(
      /id="note" uses the font "Comic Sans MS".*Available: IBM Plex Sans/
    );
    await expect(render(SIMPLE, { fonts: [] })).rejects.toThrow(/no font files found/);
  });

  it("ignores notes beside the artboard, and hidden text", async () => {
    const note = other.replace('x="10"', 'x="900"');
    const hidden = `<g style="display:none">${other.replace("note", "hidden")}</g>`;
    const { image } = await render(svg(`${black}${TITLE}${note}${hidden}`));
    expect(image.bright()).toBeDefined();
  });
});

describe("images", () => {
  const avatar = '<image id="avatar" x="300" y="100" width="50" height="50" xlink:href="a.png"/>';

  it("swaps in the avatar", async () => {
    const dir = project({ "red dot.png": await solid("#f00"), "blue.png": await solid("#00f") });
    const files = { "a.png": await solid("#00f") };
    const template = svg(`${black}${TITLE}${avatar}`);
    expect((await render(template, { files })).image.at(325, 125)).toEqual([0, 0, 255]);
    const images = { avatar: path.join(dir, "red dot.png") };
    expect((await render(template, { files, images })).image.at(325, 125)).toEqual([255, 0, 0]);
  });

  it("warns when the template has no place for the avatar", async () => {
    const { logs } = await render(SIMPLE, { images: { avatar: "/x.png" } });
    expect(logs.join()).toMatch(/template has no <image id="avatar">/);
  });

  it("fails for a missing or remote image", async () => {
    const image = (href: string): string => svg(`${black}${TITLE}<image href="${href}"/>`);
    await expect(render(image("logo.png"))).rejects.toThrow(/image "logo\.png" was not found/);
    await expect(render(image("https://x.org/a.png"))).rejects.toThrow(/is a URL/);
  });

  it("hides a field's group when the field is empty", async () => {
    const template = svg(
      `${black}<g id="avatar_group"><circle cx="325" cy="125" r="20" fill="#fff"/></g>${TITLE}`
    );
    const at = async (value: string) =>
      (await render(template, { fields: { avatar: value } })).image.at(325, 125);
    expect(await at("")).toEqual([0, 0, 0]);
    expect(await at("x.png")).toEqual([255, 255, 255]);
  });
});

describe("artboard", () => {
  it("exports only the marked area", async () => {
    const template = svg(
      `<rect x="1000" y="1000" width="400" height="200" fill="#0f0" id="board"/>${TITLE}`
    );
    const { image } = await render(template, { format: { artboard: "board" } });
    expect(image.at(0, 0)).toEqual([0, 255, 0]);
    expect(image.at(399, 199)).toEqual([0, 255, 0]);
  });

  it("refuses to stretch a drawing of another shape", async () => {
    await expect(render(SIMPLE, { format: { height: 400 } })).rejects.toThrow(
      /the drawing is 2\.00:1, but 400x400 is 1\.00:1/
    );
  });

  // Inkscape writes masks without a region, which hides anything far from the origin.
  it("keeps masked content that lies outside the original viewport", async () => {
    const template = svg(
      `<mask id="m" maskUnits="userSpaceOnUse"><rect x="2000" y="2000" width="400" height="200" fill="#fff"/></mask>
       <rect id="board" x="2000" y="2000" width="400" height="200" fill="#000"/>
       <g mask="url(#m)"><rect x="2100" y="2100" width="50" height="50" fill="#f00"/></g>${TITLE}`
    );
    const { image } = await render(template, { format: { artboard: "board" } });
    expect(image.at(125, 125)).toEqual([255, 0, 0]);
  });
});

describe("rendererFor", () => {
  it("says what is and isn't supported", () => {
    expect(() => rendererFor("a.html")).toThrow(/planned but not supported yet/);
    expect(() => rendererFor("a.psd")).toThrow(/unsupported template type "\.psd"/);
  });
});
