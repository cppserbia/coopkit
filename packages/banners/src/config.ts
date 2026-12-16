import fs from "node:fs";
import path from "node:path";
import type { FieldSource } from "./fields.js";
import type { PublishConfig } from "./publish/types.js";
import type { FormatConfig, SlotConfig } from "./render/renderer.js";
import type { TemplatesConfig } from "./templates.js";

export interface BannersConfig {
  /** Where the templates live: a folder in the repo, or a manifest of remote files. */
  templates: TemplatesConfig;
  /**
   * Extra font files, or folders of them. `.ttf` and `.otf` files that sit with
   * the templates are always loaded. System fonts never are, so a banner looks
   * the same on a laptop and in CI.
   */
  fonts?: string[];
  /** One entry per image to produce, keyed by a name of your choice. */
  formats: Record<string, FormatConfig>;
  /** The format `imageUrl` points at. Defaults to the first entry in `formats`. */
  primary?: string;
  /** Slot settings shared by every format. A format's own `slots` win. */
  slots?: Record<string, SlotConfig>;
  /**
   * Where each banner field comes from in your frontmatter. A field listed here
   * replaces coopkit's default for it entirely.
   */
  fields?: Record<string, FieldSource | FieldSource[]>;
  /**
   * Path to a JavaScript or TypeScript module whose default export computes
   * banner fields, for sources a lookup in `fields` can't express.
   */
  extractor?: string;
  /** BCP 47 locale for weekday and month names. Default "en-US". */
  locale?: string;
  /**
   * IANA timezone the banner prints the date in. The same two readings as
   * `meetup.timezone`: set it when event dates are true instants; leave it out
   * when the UTC clock reading already is the local time.
   */
  timezone?: string;
  /** Where finished banners go. There is deliberately no default. */
  publish: PublishConfig;
  /**
   * Frontmatter keys to fill in after publishing, each naming
   * `<format>.<url|width|height>`. Defaults to `imageUrl`, `imageWidth` and
   * `imageHeight` from the primary format.
   */
  writeback?: Record<string, string>;
  /** JPEG quality, 1-100. Default 85. */
  jpegQuality?: number;
}

/** A validated config: defaults applied, relative paths anchored at `baseDir`. */
export interface LoadedBannersConfig extends BannersConfig {
  /** Folder of the config file. Every relative path in the config starts here. */
  baseDir: string;
  primary: string;
  writeback: Record<string, string>;
  /** Set when `meetup.timezone` is configured but `banners.timezone` is not. */
  unusedMeetupTimezone?: string;
}

export const DEFAULT_CONFIG_FILENAME = "coopkit.config.json";
const WRITEBACK_PROPS = ["url", "width", "height"];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertTimezone(where: string, timezone: unknown): void {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: String(timezone) });
  } catch {
    throw new Error(
      `${where} must be an IANA timezone such as "Europe/Belgrade" (got ${JSON.stringify(timezone)}).`
    );
  }
}

function validateSlots(where: string, slots: unknown): void {
  if (slots === undefined) return;
  if (!isObject(slots)) throw new Error(`${where} must be an object keyed by slot name.`);
  for (const [name, slot] of Object.entries(slots)) {
    const at = `${where}.${name}`;
    if (!isObject(slot)) throw new Error(`${at} must be an object.`);
    const { ids, wrapAt, fit, split, maxFontSize } = slot;
    if (
      ids !== undefined &&
      (!Array.isArray(ids) || ids.length === 0 || ids.some((id) => typeof id !== "string"))
    ) {
      throw new Error(`${at}.ids must be a non-empty array of element ids.`);
    }
    if (wrapAt !== undefined && !(typeof wrapAt === "number" && wrapAt > 0)) {
      throw new Error(`${at}.wrapAt must be a positive number of characters.`);
    }
    if (maxFontSize !== undefined && !(typeof maxFontSize === "number" && maxFontSize > 0)) {
      throw new Error(`${at}.maxFontSize must be a positive number.`);
    }
    if (fit !== undefined && fit !== "shrink" && fit !== "fill") {
      throw new Error(`${at}.fit must be "shrink" or "fill" (got ${JSON.stringify(fit)}).`);
    }
    if (split !== undefined && split !== "words" && split !== "name") {
      throw new Error(`${at}.split must be "words" or "name" (got ${JSON.stringify(split)}).`);
    }
  }
}

function validateFormats(at: string, formats: unknown, primary: string | undefined): void {
  if (!isObject(formats) || Object.keys(formats).length === 0) {
    throw new Error(
      `${at}.formats must list at least one image to produce, e.g. {"wide": {"template": "wide.svg", "width": 1920, "height": 1080}}.`
    );
  }
  const suffixes = new Map<string, string>();
  for (const [name, format] of Object.entries(formats)) {
    const where = `${at}.formats.${name}`;
    if (!isObject(format)) throw new Error(`${where} must be an object.`);
    if (typeof format.template !== "string" || format.template === "") {
      throw new Error(`${where}.template must name a template file.`);
    }
    for (const side of ["width", "height"]) {
      const value = format[side];
      if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
        throw new Error(
          `${where}.${side} must be a positive whole number of pixels (got ${JSON.stringify(value)}).`
        );
      }
    }
    if (format.suffix !== undefined && !/^[\w.-]*$/.test(String(format.suffix))) {
      throw new Error(`${where}.suffix may only contain letters, digits, ".", "_" and "-".`);
    }
    validateSlots(`${where}.slots`, format.slots);

    // Two formats with one suffix would overwrite each other's file.
    const suffix = formatSuffix(name, format as unknown as FormatConfig, primary ?? name);
    const clash = suffixes.get(suffix);
    if (clash !== undefined) {
      throw new Error(
        `${where} and ${at}.formats.${clash} both use the file suffix ${JSON.stringify(suffix)}. Give one of them a different "suffix".`
      );
    }
    suffixes.set(suffix, name);
  }
}

function validatePublish(at: string, publish: unknown): void {
  const options =
    'Use {"to": "repo", "dir": "assets/banners", "publicBaseUrl": "https://..."} to commit them, ' +
    'or {"to": "s3", "bucket": "...", "publicBaseUrl": "https://..."} for R2, S3, B2 or MinIO.';
  if (!isObject(publish)) {
    throw new Error(`${at}.publish is required: say where the banners should go. ${options}`);
  }
  if (publish.to !== "repo" && publish.to !== "s3") {
    throw new Error(
      `${at}.publish.to must be "repo" or "s3" (got ${JSON.stringify(publish.to)}). ${options}`
    );
  }
  const required = publish.to === "repo" ? ["dir", "publicBaseUrl"] : ["bucket", "publicBaseUrl"];
  for (const key of required) {
    if (typeof publish[key] !== "string" || publish[key] === "") {
      throw new Error(`${at}.publish.${key} must be a non-empty string. ${options}`);
    }
  }
}

/** File-name suffix for a format: `""` for the primary one, `-<name>` otherwise. */
export function formatSuffix(name: string, format: FormatConfig, primary: string): string {
  return format.suffix ?? (name === primary ? "" : `-${name}`);
}

/**
 * Load and validate the `banners` block of `coopkit.config.json`. Mistakes are
 * reported here, before anything is rendered or uploaded.
 */
export function loadBannersConfig(configPath?: string): LoadedBannersConfig {
  const resolved = path.resolve(configPath ?? DEFAULT_CONFIG_FILENAME);
  if (!fs.existsSync(resolved)) {
    throw new Error(
      `coopkit config not found at ${resolved}. Create a coopkit.config.json with a \`banners\` block (\`coopkit-banners init\` prints one), or pass --config <path>.`
    );
  }

  let parsed: { banners?: BannersConfig; meetup?: { timezone?: string } };
  try {
    parsed = JSON.parse(fs.readFileSync(resolved, "utf8"));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to parse ${resolved}: ${msg}`);
  }

  const banners = parsed.banners;
  if (!isObject(banners)) {
    throw new Error(
      `${resolved} is missing a "banners" block. \`coopkit-banners init\` prints one to start from.`
    );
  }
  const at = `${resolved}: banners`;
  const config = banners as unknown as BannersConfig;

  const templates: unknown = config.templates;
  const hasDir = isObject(templates) && typeof templates.dir === "string";
  const hasManifest = isObject(templates) && typeof templates.manifest === "string";
  if (hasDir === hasManifest) {
    throw new Error(`${at}.templates must be {"dir": "<folder>"} or {"manifest": "<file>"}.`);
  }

  const names = isObject(config.formats) ? Object.keys(config.formats) : [];
  const primary = config.primary ?? names[0];
  validateFormats(at, config.formats, primary);
  if (primary === undefined || !names.includes(primary)) {
    throw new Error(
      `${at}.primary is ${JSON.stringify(primary)}, which is not one of the formats: ${names.join(", ")}.`
    );
  }
  validateSlots(`${at}.slots`, config.slots);
  validatePublish(at, config.publish);
  if (config.timezone !== undefined) assertTimezone(`${at}.timezone`, config.timezone);
  if (config.jpegQuality !== undefined && !(config.jpegQuality >= 1 && config.jpegQuality <= 100)) {
    throw new Error(`${at}.jpegQuality must be between 1 and 100.`);
  }

  const writeback = config.writeback ?? {
    imageUrl: `${primary}.url`,
    imageWidth: `${primary}.width`,
    imageHeight: `${primary}.height`,
  };
  for (const [key, target] of Object.entries(writeback)) {
    const [format, prop, ...rest] = String(target).split(".");
    if (!names.includes(format ?? "") || !WRITEBACK_PROPS.includes(prop ?? "") || rest.length) {
      throw new Error(
        `${at}.writeback.${key} is ${JSON.stringify(target)}; expected "<format>.<url|width|height>" with a format from: ${names.join(", ")}.`
      );
    }
  }

  const meetupTimezone = parsed.meetup?.timezone;
  return {
    ...config,
    baseDir: path.dirname(resolved),
    primary,
    writeback,
    ...(meetupTimezone !== undefined && config.timezone === undefined
      ? { unusedMeetupTimezone: meetupTimezone }
      : {}),
  };
}
