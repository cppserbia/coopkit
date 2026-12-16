import fs from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import { type Fields, fillText, isEmpty } from "../fields.js";
import { fontFamilies } from "../fonts.js";
import { splitName, wrapByChars, wrapByWidth } from "../wrap.js";
import type { BannerRenderer, RenderInput, SlotConfig } from "./renderer.js";
import {
  type SvgDocument,
  type SvgElement,
  ancestors,
  getFontSize,
  getHref,
  inheritedStyle,
  isElement,
  isHidden,
  parseSvg,
  setFontSize,
  setHref,
  setStyle,
  setText,
  textCarrier,
} from "./svg-dom.js";

/** Slots filled by name in any template that has an element for them. */
const CONVENTIONAL_SLOTS = ["title", "speaker", "date", "time", "venue"];

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

function list<T>(items: ArrayLike<T>): T[] {
  return Array.from(items);
}

/**
 * Measure one element in the drawing's root coordinates, with its ancestors'
 * transforms applied. Works on a copy holding only that element, which keeps
 * it fast and lets hidden guide boxes be measured too.
 */
function measure(
  el: SvgElement,
  fonts: string[],
  { text, fontFamily }: { text?: string; fontFamily?: string } = {}
): Box | undefined {
  const copy = el.cloneNode(true);
  if (text !== undefined) setText(copy, text);
  for (const node of [copy, ...list(copy.querySelectorAll("*"))]) {
    for (const attribute of ["mask", "clip-path", "filter"]) node.removeAttribute(attribute);
    setStyle(node, "display", "inline");
    setStyle(node, "visibility", "visible");
    setStyle(node, "fill", "#000");
    if (fontFamily !== undefined) setStyle(node, "font-family", `'${fontFamily}'`);
  }

  let markup = copy.toString();
  const chain = ancestors(el);
  for (const node of chain) {
    if (node.tagName.toLowerCase() === "svg") continue;
    const transform = node.getAttribute("transform");
    const style = [
      "font-family",
      "font-size",
      "font-weight",
      "font-style",
      "letter-spacing",
      "text-anchor",
    ]
      .map((p) => [p, inheritedStyle(node, p)])
      .filter(([, value]) => value !== undefined)
      .map(([p, value]) => `${p}:${value}`)
      .join(";")
      .replaceAll('"', "'");
    markup = `<g${transform ? ` transform="${transform}"` : ""} style="${style}">${markup}</g>`;
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" width="100" height="100">${markup}</svg>`;
  const box = new Resvg(svg, { font: { fontFiles: fonts, loadSystemFonts: false } }).getBBox();
  return box ? { x: box.x, y: box.y, width: box.width, height: box.height } : undefined;
}

function sameBox(a: Box | undefined, b: Box | undefined): boolean {
  return a?.x === b?.x && a?.y === b?.y && a?.width === b?.width && a?.height === b?.height;
}

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

class SvgBanner {
  readonly doc: SvgDocument;

  constructor(
    private readonly input: RenderInput,
    source: string
  ) {
    this.doc = parseSvg(source);
  }

  private fail(message: string): never {
    throw new Error(
      `Template "${this.input.format.template}" (format "${this.input.name}"): ${message}`
    );
  }

  private require(id: string, purpose: string): SvgElement {
    const el = this.doc.getElementById(id);
    if (el) return el;
    const ids = list(this.doc.querySelectorAll("text"))
      .map((text) => text.getAttribute("id"))
      .filter(Boolean);
    return this.fail(
      `no element with id="${id}" (${purpose}). Text elements in this template: ${ids.join(", ") || "(none)"}.`
    );
  }

  private measureWidth(el: SvgElement, text?: string): number {
    return measure(el, this.input.fonts, text !== undefined ? { text } : {})?.width ?? 0;
  }

  /** The text elements for a slot, in line order. Empty when the template has none. */
  private slotLines(name: string, slot: SlotConfig): SvgElement[] {
    if (slot.ids) return slot.ids.map((id) => this.require(id, `slot "${name}"`));
    const single = this.doc.getElementById(name);
    if (single) return [single];
    const lines: SvgElement[] = [];
    for (let i = 1; ; i++) {
      const el = this.doc.getElementById(`${name}_${i}`);
      if (!el) return lines;
      lines.push(el);
    }
  }

  fillSlots(): void {
    const { slots, fields } = this.input;
    for (const name of new Set([...CONVENTIONAL_SLOTS, ...Object.keys(slots)])) {
      const slot = slots[name] ?? {};
      const lines = this.slotLines(name, slot);
      if (lines.length > 0) {
        this.fillSlot(name, slot, lines, fields);
      } else if (name === "title" || slots[name]) {
        this.fail(
          `nowhere to put "${name}". Give a text element id="${name}" (or "${name}_1", "${name}_2", ... for several lines), or list the ids under slots.${name}.ids.`
        );
      }
    }
  }

  private fillSlot(name: string, slot: SlotConfig, lines: SvgElement[], fields: Fields): void {
    const { format } = this.input;
    const first = lines[0] as SvgElement;
    const template = slot.text ?? `{${name}}`;
    const where = `slots.${name}.text (format "${this.input.name}")`;

    // A list is the author's own line breaks, but only where there are lines to
    // break into; anywhere else it reads as one comma-separated text.
    const onlyField = /^\{(\w+)\}$/.exec(template)?.[1];
    const listed = onlyField !== undefined ? fields[onlyField] : undefined;
    const text =
      Array.isArray(listed) && lines.length > 1 ? listed : fillText(template, fields, where);

    const boxWidths = lines.map((el) => this.boxWidth(el, slot));
    const firstBox = boxWidths[0];
    const texts = isEmpty(text)
      ? []
      : slot.split === "name"
        ? lines.length > 1
          ? splitName(Array.isArray(text) ? text.join(" ") : text)
          : [String(text)]
        : slot.wrapAt !== undefined
          ? wrapByChars(text, slot.wrapAt, lines.length)
          : lines.length === 1
            ? [Array.isArray(text) ? text.join(" ") : text]
            : firstBox !== undefined
              ? wrapByWidth(text, firstBox, lines.length, (t) => this.measureWidth(first, t))
              : this.fail(
                  `slot "${name}" has ${lines.length} lines but no way to break them. Add a guide box with id="${first.getAttribute("id")}_box", or set slots.${name}.wrapAt to a number of characters.`
                );

    this.checkCharacters(name, first, texts.join(""));

    const sizes: number[] = [];
    texts.forEach((line, i) => {
      const el = lines[i] as SvgElement;
      const box = boxWidths[i];
      const size = getFontSize(el);
      if (size === undefined) {
        this.fail(`text id="${el.getAttribute("id")}" has no font-size in pixels.`);
      }
      // Text width grows in proportion to the font size, so one measurement
      // gives the exact size that fits.
      const width = this.measureWidth(el, line);
      const ratio = box !== undefined && width > 0 ? box / width : 1;
      sizes.push(
        slot.fit === "fill"
          ? Math.min(size * ratio, slot.maxFontSize ?? Number.POSITIVE_INFINITY)
          : size * Math.min(ratio, 1)
      );
    });

    // One size for all lines, so a long line doesn't make its neighbors look bigger.
    const size = Math.min(...sizes);
    lines.forEach((el, i) => {
      const line = texts[i];
      setText(el, line ?? "");
      if (line !== undefined) setFontSize(el, size);
    });
    if (texts.length > 0 && size < Math.min(format.width, format.height) * 0.01) {
      this.input.log(`[warn] ${this.input.name}: "${name}" had to shrink to ${size.toFixed(1)}px.`);
    }
  }

  /**
   * A character that none of the fonts have is drawn as an empty box, e.g. an
   * emoji, or Cyrillic in a Latin-only font. U+10FFFF never has a glyph, so
   * whatever measures exactly like it is missing too.
   */
  private checkCharacters(name: string, el: SvgElement, text: string): void {
    const { fonts } = this.input;
    const blank = measure(el, fonts, { text: "\u{10FFFF}" });
    const missing = [...new Set(text)].filter(
      (char) => !/[\s\p{C}\p{M}]/u.test(char) && sameBox(measure(el, fonts, { text: char }), blank)
    );
    // Nothing can be measured without the element's font; checkFonts() reports that.
    if (missing.length === 0 || measure(el, fonts, { text: "a" }) === undefined) return;
    this.fail(
      `the fonts have no character for ${missing.join(" ")} in "${name}". Take it out of the banner text, or add a font that has it to banners.fonts.`
    );
  }

  private boxWidth(el: SvgElement, slot: SlotConfig): number | undefined {
    const id = (slot.box ?? "{id}_box").replaceAll("{id}", el.getAttribute("id") ?? "");
    // A box named in the config must exist; the conventional one is optional.
    const box = slot.box ? this.require(id, "the guide box") : this.doc.getElementById(id);
    if (!box) return undefined;
    const width = this.measureWidth(box);
    if (!(width > 0)) this.fail(`the guide box id="${id}" has no width.`);
    return width;
  }

  /** Hide `<field>_group` for every empty field, so an icon doesn't stand next to nothing. */
  hideEmptyGroups(): void {
    for (const [name, value] of Object.entries(this.input.fields)) {
      const group = this.doc.getElementById(`${name}_group`);
      if (group && isEmpty(value)) setStyle(group, "display", "none");
    }
    // Guide boxes are for measuring; they must never show up in the result.
    for (const text of list(this.doc.querySelectorAll("text"))) {
      const box = this.doc.getElementById(`${text.getAttribute("id")}_box`);
      if (box) setStyle(box, "display", "none");
    }
  }

  /** Swap in image fields, and point every other image at its local file. */
  linkImages(): void {
    const { images, templates, log } = this.input;
    const used = new Set<string>();
    for (const image of list(this.doc.querySelectorAll("image"))) {
      const href = getHref(image);
      const embedded = href.startsWith("data:");
      const file = embedded ? "" : decodeURI(href);
      const field = [image.getAttribute("id") ?? "", path.parse(file).name].find((n) => images[n]);
      if (field) {
        used.add(field);
        setHref(image, images[field] as string);
        continue;
      }
      if (embedded) continue;
      if (/^[a-z]+:/i.test(file)) {
        this.fail(`image ${file} is a URL. Save it next to the template and link to the file.`);
      }
      const resolved =
        path.isAbsolute(file) && fs.existsSync(file) ? file : templates.resolve(file);
      if (!resolved) {
        this.fail(`image "${file}" was not found in ${templates.description}.`);
      }
      setHref(image, resolved);
    }
    for (const name of Object.keys(images)) {
      if (!used.has(name)) {
        log(
          `[warn] ${this.input.name}: the event has an image for "${name}", but the template has no <image id="${name}">.`
        );
      }
    }
  }

  /**
   * The renderer skips text whose font it doesn't have without reporting it, so
   * a missing font has to be an error here. Notes that the designer left next to
   * the artboard are never seen, so their font doesn't matter.
   */
  private checkFonts(area: Box): void {
    const available = new Set(this.input.fonts.flatMap(fontFamilies));
    const [standIn] = available;
    const known = new Set([...available].map((f) => f.toLowerCase()));
    for (const text of list(this.doc.querySelectorAll("text"))) {
      const carrier = textCarrier(text);
      if (carrier.textContent.trim() === "" || isHidden(text)) continue;
      const families = (inheritedStyle(carrier, "font-family") ?? "")
        .split(",")
        .map((f) => f.trim().replace(/^['"]|['"]$/g, ""))
        .filter(Boolean);
      if (!families.some((f) => known.has(f.toLowerCase()))) {
        const box = standIn && measure(text, this.input.fonts, { fontFamily: standIn });
        if (box && !overlaps(box, area)) continue;
        this.fail(
          `text id="${text.getAttribute("id")}" uses the font ${families.map((f) => `"${f}"`).join(", ") || "(none set)"}, which none of the font files provide. Available: ${[...available].join(", ") || "(no font files found)"}. Put the .ttf or .otf file next to the templates, or list it in banners.fonts.`
        );
      }
    }
  }

  /** Crop to the artboard and size the drawing to the requested pixels. */
  private frame(): Box {
    const { format, fonts } = this.input;
    const root = this.doc.documentElement;
    const viewBox = (root.getAttribute("viewBox") ?? "")
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    let area: Box | undefined;
    if (format.artboard) {
      area = measure(this.require(format.artboard, "the artboard"), fonts);
    } else if (viewBox.length === 4 && viewBox.every(Number.isFinite)) {
      const [x, y, width, height] = viewBox as [number, number, number, number];
      area = { x, y, width, height };
    } else {
      const width = Number.parseFloat(root.getAttribute("width") ?? "");
      const height = Number.parseFloat(root.getAttribute("height") ?? "");
      area = { x: 0, y: 0, width, height };
    }
    if (!area || !(area.width > 0) || !(area.height > 0)) {
      this.fail("could not tell how large the drawing is. Set a viewBox on the <svg>.");
    }

    const drawn = area.width / area.height;
    const wanted = format.width / format.height;
    if (Math.abs(drawn / wanted - 1) > 0.01) {
      this.fail(
        `the drawing is ${drawn.toFixed(2)}:1, but ${format.width}x${format.height} is ${wanted.toFixed(2)}:1. Fix the format's size, or point "artboard" at the right element.`
      );
    }
    root.setAttribute("viewBox", `${area.x} ${area.y} ${area.width} ${area.height}`);
    root.setAttribute("width", String(format.width));
    root.setAttribute("height", String(format.height));
    root.setAttribute("preserveAspectRatio", "none");
    return area;
  }

  /**
   * Inkscape saves masks in user space without saying how large they are. The
   * SVG default is the viewport plus 10%, so anything masked outside it, such as
   * a drawing cropped to an artboard elsewhere, would disappear.
   */
  private openMasks(): void {
    for (const mask of list(this.doc.querySelectorAll("mask"))) {
      if (mask.getAttribute("maskUnits") !== "userSpaceOnUse") continue;
      for (const [attribute, value] of [
        ["x", "-100000"],
        ["y", "-100000"],
        ["width", "200000"],
        ["height", "200000"],
      ] as const) {
        if (mask.getAttribute(attribute) === null) mask.setAttribute(attribute, value);
      }
    }
  }

  toPng(): Buffer {
    this.checkFonts(this.frame());
    this.openMasks();
    const resvg = new Resvg(this.doc.toString(), {
      font: { fontFiles: this.input.fonts, loadSystemFonts: false },
    });
    return resvg.render().asPng();
  }
}

/**
 * Renders SVG templates with resvg: no browser, no Inkscape, and the same
 * pixels on every machine. Inkscape stays useful for drawing the templates.
 */
export const svgRenderer: BannerRenderer = {
  async render(input) {
    const { templates, format } = input;
    const file = templates.resolve(format.template);
    if (!file) {
      const available = templates.names.filter((n) => n.toLowerCase().endsWith(".svg"));
      throw new Error(
        `Template "${format.template}" was not found in ${templates.description}. Available: ${available.join(", ") || "(none)"}.`
      );
    }
    const banner = new SvgBanner(input, fs.readFileSync(file, "utf8"));
    banner.fillSlots();
    banner.hideEmptyGroups();
    banner.linkImages();
    return banner.toPng();
  },
};
