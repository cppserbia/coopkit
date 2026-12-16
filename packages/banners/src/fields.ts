import fs from "node:fs";
import path from "node:path";
import type { NormalizedEvent } from "@coopkit/core";

/** A banner field: one string, or a list when the author chose the line breaks. */
export type FieldValue = string | string[];
export type Fields = Record<string, FieldValue>;

/**
 * Where a field comes from:
 * - `"banner_title"` or `"speaker.name"`: a (dotted) frontmatter key;
 * - `{"file": "presenters/{presenter}.*"}`: an image in the repo, with
 *   `{placeholders}` filled from the frontmatter and `.*` matching any image
 *   extension.
 */
export type FieldSource = string | { file: string };

const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".webp", ".avif", ".gif", ".svg"];

function toFieldValue(value: unknown): FieldValue {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) {
    return value
      .filter((v) => typeof v === "string" || typeof v === "number")
      .map((v) => String(v).trim())
      .filter((v) => v !== "");
  }
  return "";
}

export function isEmpty(value: FieldValue | undefined): boolean {
  return value === undefined || value.length === 0;
}

/** Flatten a field to one line of text. */
export function toText(value: FieldValue | undefined): string {
  return Array.isArray(value) ? value.join(", ") : (value ?? "");
}

function lookup(source: unknown, dottedPath: string): unknown {
  let current = source;
  for (const key of dottedPath.split(".")) {
    if (typeof current !== "object" || current === null) return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return current;
}

function findFile(pattern: string, frontmatter: unknown, baseDir: string): string {
  let complete = true;
  const filled = pattern.replace(/\{([\w.]+)\}/g, (_, key: string) => {
    const value = toText(toFieldValue(lookup(frontmatter, key)));
    if (value === "") complete = false;
    return value;
  });
  if (!complete) return "";

  const full = path.resolve(baseDir, filled);
  if (!full.endsWith(".*")) return fs.existsSync(full) ? full : "";

  const dir = path.dirname(full);
  if (!fs.existsSync(dir)) return "";
  const stem = path.basename(full).slice(0, -2);
  const match = fs
    .readdirSync(dir)
    .sort()
    .find((name) => {
      const ext = path.extname(name);
      return IMAGE_EXTENSIONS.includes(ext.toLowerCase()) && name.slice(0, -ext.length) === stem;
    });
  return match ? path.join(dir, match) : "";
}

/**
 * Read banner fields out of an adopter's frontmatter, as `banners.fields` maps
 * them. The first source with a value wins. A mapped field that finds nothing
 * comes back empty rather than missing, so it doesn't fall back to coopkit's
 * default: `"venue": "banner_venue"` means "only ever banner_venue".
 */
export function resolveFields(
  mapping: Record<string, FieldSource | FieldSource[]> | undefined,
  frontmatter: unknown,
  baseDir: string
): Fields {
  const fields: Fields = {};
  for (const [name, sources] of Object.entries(mapping ?? {})) {
    let value: FieldValue = "";
    for (const source of Array.isArray(sources) ? sources : [sources]) {
      value =
        typeof source === "string"
          ? toFieldValue(lookup(frontmatter, source))
          : findFile(source.file, frontmatter, baseDir);
      if (!isEmpty(value)) break;
    }
    fields[name] = value;
  }
  return fields;
}

/**
 * Date fields for the banner. Without a timezone, the UTC clock reading is
 * printed as is, the same convention `@coopkit/meetup` uses for `startDateTime`.
 */
export function dateFields(date: Date, locale = "en-US", timezone?: string): Fields {
  const timeZone = timezone ?? "UTC";
  const part = (
    options: Intl.DateTimeFormatOptions,
    type: Intl.DateTimeFormatPartTypes,
    lang = locale
  ): string =>
    new Intl.DateTimeFormat(lang, { ...options, timeZone })
      .formatToParts(date)
      .find((p) => p.type === type)?.value ?? "";
  const clock = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" } as const;
  const hour = part(clock, "hour", "en-US").padStart(2, "0");
  const minute = part(clock, "minute", "en-US").padStart(2, "0");

  return {
    date: new Intl.DateTimeFormat(locale, { dateStyle: "full", timeZone }).format(date),
    weekday: part({ weekday: "long" }, "weekday"),
    weekdayShort: part({ weekday: "short" }, "weekday"),
    day: part({ day: "numeric" }, "day", "en-US"),
    month: part({ month: "numeric" }, "month", "en-US"),
    // With a day next to it, so inflected languages give the form a date uses.
    monthName: part({ month: "long", day: "numeric" }, "month"),
    monthShort: part({ month: "short", day: "numeric" }, "month"),
    year: part({ year: "numeric" }, "year", "en-US"),
    time: `${hour}:${minute}`,
    hour,
    minute,
    // Unknown when the date is already wall time: printing "UTC" would be wrong.
    timezoneName: timezone ? part({ timeZoneName: "short" }, "timeZoneName") : "",
  };
}

/** Every field coopkit knows about, read from a `NormalizedEvent`. */
export function defaultFields(
  event: NormalizedEvent,
  options: { locale?: string; timezone?: string } = {}
): Fields {
  return {
    ...dateFields(event.date, options.locale, options.timezone),
    title: event.title.trim(),
    speaker: event.speaker?.name.trim() ?? "",
    venue: event.venueKey?.trim() ?? "",
    avatar: event.speaker?.avatarUrl?.trim() ?? "",
  };
}

const PLACEHOLDER = /\{(\w+)\}/g;

/**
 * Fill a slot's text: `{field}` becomes its value, and a `[bracketed part]`
 * disappears when any field inside it is empty, so `{date}[ @ {venue}]` reads
 * correctly with and without a venue.
 */
export function fillText(text: string, fields: Fields, where: string): string {
  const value = (name: string): string => {
    if (!Object.hasOwn(fields, name)) {
      throw new Error(
        `${where} uses {${name}}, which is not a banner field. Known fields: ${Object.keys(fields).sort().join(", ")}. Add it under banners.fields.`
      );
    }
    return toText(fields[name]);
  };
  return text
    .replace(/\[([^[\]]*)\]/g, (_, part: string) => {
      const names = [...part.matchAll(PLACEHOLDER)].map((m) => m[1] as string);
      return names.some((name) => value(name) === "") ? "" : part;
    })
    .replace(PLACEHOLDER, (_, name: string) => value(name))
    .trim();
}
