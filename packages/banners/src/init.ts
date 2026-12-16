import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { BannersConfig } from "./config.js";
import { fontFamilies, isFontFile } from "./fonts.js";

/** The starter set sits next to `src/` and `dist/` in the package. */
const STARTER_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "starter");

/** What the starter templates are drawn with, and so what `init` replaces. */
const STARTER = {
  name: "Your Community",
  font: "IBM Plex Sans",
  logo: "logo.svg",
  background: "#0f172a",
  text: "#f8fafc",
  muted: "#a3b1c6",
  accent: "#38bdf8",
};

/** The starter's formats and the places each shape is meant for. */
const FORMATS: BannersConfig["formats"] = {
  // Meetup, LinkedIn events, X, YouTube.
  wide: { template: "wide.svg", width: 1920, height: 1080 },
  // Link previews (og:image), Facebook events.
  link: { template: "link.svg", width: 1200, height: 630 },
  // Luma.
  square: { template: "square.svg", width: 1080, height: 1080 },
  // Instagram and Threads feed. 4:5 is the tallest feed ratio Instagram's API takes.
  feed: { template: "feed.svg", width: 1080, height: 1350 },
  // Instagram and Facebook stories.
  story: { template: "story.svg", width: 1080, height: 1920 },
};

export interface InitOptions {
  /** Folder to create. */
  dir: string;
  /** Community name printed next to the logo. */
  name?: string;
  background?: string;
  text?: string;
  accent?: string;
  /** An image file to use as the logo. */
  logo?: string;
  /** Font files (.ttf or .otf) to use instead of IBM Plex Sans. */
  fonts?: string[];
}

function parseColor(option: string, value: string): string {
  const hex = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(hex)) return hex;
  if (/^#[0-9a-f]{3}$/.test(hex)) return `#${[...hex.slice(1)].map((c) => c + c).join("")}`;
  throw new Error(
    `--${option} must be a hex color such as "#38bdf8" (got ${JSON.stringify(value)}).`
  );
}

/** Blend text into the background for secondary text. */
function mix(text: string, background: string, amount: number): string {
  const channel = (hex: string, i: number): number => Number.parseInt(hex.slice(i, i + 2), 16);
  return `#${[1, 3, 5]
    .map((i) => Math.round(channel(text, i) * amount + channel(background, i) * (1 - amount)))
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")}`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Copy the starter templates into an adopter's repo with their name, colors,
 * logo and font filled in. The result is plain SVG files the adopter owns and
 * can keep editing; nothing is themed at render time.
 *
 * Returns the `banners` settings that go with them.
 */
export function initTemplates(
  options: InitOptions
): Pick<BannersConfig, "templates" | "formats" | "primary"> {
  const { dir } = options;
  if (fs.existsSync(dir) && fs.readdirSync(dir).length > 0) {
    throw new Error(`${dir} already exists and is not empty. Pick another folder with --dir.`);
  }

  const background = parseColor("background", options.background ?? STARTER.background);
  const text = parseColor("text", options.text ?? STARTER.text);
  const accent = parseColor("accent", options.accent ?? STARTER.accent);
  const usesDefaults = background === STARTER.background && text === STARTER.text;
  const colors: Record<string, string> = {
    [STARTER.background]: background,
    [STARTER.text]: text,
    [STARTER.accent]: accent,
    [STARTER.muted]: usesDefaults ? STARTER.muted : mix(text, background, 0.7),
  };

  const fonts = options.fonts ?? [];
  for (const font of fonts) {
    if (!fs.existsSync(font)) throw new Error(`Font file not found: ${font}`);
    if (!isFontFile(font)) throw new Error(`${font} is not a .ttf or .otf font.`);
  }
  // The typographic family comes last when a font has one; that is the name
  // all weights share.
  const family = fonts[0] ? fontFamilies(fonts[0]).at(-1) : undefined;
  if (fonts.length > 0 && !family) throw new Error(`${fonts[0]} does not name a font family.`);

  if (options.logo && !fs.existsSync(options.logo)) {
    throw new Error(`Logo not found: ${options.logo}`);
  }
  const logo = options.logo ? `logo${path.extname(options.logo).toLowerCase()}` : STARTER.logo;

  fs.mkdirSync(path.join(dir, "fonts"), { recursive: true });
  for (const file of fs.readdirSync(STARTER_DIR).filter((f) => f.endsWith(".svg"))) {
    if (file === STARTER.logo && options.logo) continue;
    const svg = fs
      .readFileSync(path.join(STARTER_DIR, file), "utf8")
      .replace(/#[0-9a-f]{6}/g, (color) => colors[color] ?? color)
      .replaceAll(STARTER.name, escapeXml(options.name ?? STARTER.name))
      .replaceAll(`"${STARTER.font}"`, `"${escapeXml(family ?? STARTER.font)}"`)
      .replaceAll(`"${STARTER.logo}"`, `"${logo}"`);
    fs.writeFileSync(path.join(dir, file), svg);
  }
  if (options.logo) fs.copyFileSync(options.logo, path.join(dir, logo));

  const starterFonts = path.join(STARTER_DIR, "fonts");
  const fontFiles =
    fonts.length > 0 ? fonts : fs.readdirSync(starterFonts).map((f) => path.join(starterFonts, f));
  for (const file of fontFiles) {
    fs.copyFileSync(file, path.join(dir, "fonts", path.basename(file)));
  }

  return { templates: { dir }, formats: FORMATS, primary: "wide" };
}
