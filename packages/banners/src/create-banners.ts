import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { EventFrontmatter, NormalizedEvent } from "@coopkit/core";
import { frontmatterToNormalizedEvent } from "@coopkit/core";
import matter from "gray-matter";
import sharp from "sharp";
import { type LoadedBannersConfig, formatSuffix } from "./config.js";
import { type Fields, defaultFields, resolveFields, toText } from "./fields.js";
import { collectFonts } from "./fonts.js";
import { setFrontmatterKeys } from "./frontmatter-edit.js";
import { publisherFor } from "./publish/index.js";
import type { S3Credentials } from "./publish/s3.js";
import type { BannerFile, Publisher } from "./publish/types.js";
import { rendererFor } from "./render/index.js";
import { type TemplateSource, openTemplates } from "./templates.js";

/** Fields that name an image rather than text. */
const IMAGE_FIELDS = ["avatar"];

export interface Banner {
  url: string;
  width: number;
  height: number;
  sha256: string;
  /** False when the destination already had exactly this image. */
  changed: boolean;
  /** The local file, when publishing to the repo or on a dry run. */
  path?: string;
}

export interface CreateBannersOptions {
  event: NormalizedEvent;
  config: LoadedBannersConfig;
  /** Override or add banner fields. Wins over what is read from the event. */
  fields?: Fields;
  /** Render into this folder and stop: nothing is published. */
  dryRunDir?: string;
  /** Regenerate even if the event's `imageUrl` points at an image coopkit didn't make. */
  force?: boolean;
  credentials?: S3Credentials;
  log?: (message: string) => void;
  /** Called once after every format is published, to save the URLs in your source. */
  onPublished?: (info: {
    event: NormalizedEvent;
    banners: Record<string, Banner>;
  }) => Promise<void> | void;
}

export type CreateBannersResult =
  | { status: "skipped"; reason: string }
  | { status: "dry-run"; banners: Record<string, Banner> }
  /** `unchanged` means every image was already published exactly like this. */
  | { status: "published" | "unchanged"; banners: Record<string, Banner> };

function isPlaceholder(value: string): boolean {
  return value === "" || /^<.*>$/.test(value);
}

/** Get an image field as a local PNG, upright and at a sane size. */
async function prepareImage(
  name: string,
  source: string,
  baseDir: string,
  outDir: string
): Promise<string> {
  let data: Buffer;
  if (/^https?:\/\//i.test(source)) {
    const response = await fetch(source, {
      headers: { "user-agent": "coopkit-banners" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      throw new Error(`Could not download the ${name} image ${source}: HTTP ${response.status}`);
    }
    data = Buffer.from(await response.arrayBuffer());
  } else {
    // "/presenters/x.png" is how static sites write a path from the repo root.
    const candidates = [path.resolve(baseDir, source), path.join(baseDir, source)];
    const file = candidates.find((c) => fs.existsSync(c));
    if (!file) throw new Error(`The ${name} image was not found: ${candidates[0]}`);
    data = fs.readFileSync(file);
  }
  const dest = path.join(outDir, `${name}.png`);
  try {
    await sharp(data)
      .rotate()
      .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true })
      .png()
      .toFile(dest);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Could not read the ${name} image ${source}: ${msg}`);
  }
  return dest;
}

/** The event id becomes a file name, so it must not be able to leave the target folder. */
function assertSafeId(id: string): void {
  if (/[/\\\0]/.test(id) || id.startsWith(".")) {
    throw new Error(`Event id ${JSON.stringify(id)} can't be used as a file name.`);
  }
}

async function renderFormats(
  options: CreateBannersOptions,
  templates: TemplateSource,
  fields: Fields,
  log: (message: string) => void
): Promise<Record<string, BannerFile>> {
  const { config, event } = options;
  const fonts = [
    ...templates.fonts,
    ...collectFonts((config.fonts ?? []).map((f) => path.resolve(config.baseDir, f))),
  ];
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "coopkit-banners-"));
  try {
    const images: Record<string, string> = {};
    for (const name of IMAGE_FIELDS) {
      const source = toText(fields[name]);
      if (source) images[name] = await prepareImage(name, source, config.baseDir, work);
    }

    const files: Record<string, BannerFile> = {};
    for (const [name, format] of Object.entries(config.formats)) {
      const slots = { ...config.slots };
      for (const [slot, own] of Object.entries(format.slots ?? {})) {
        slots[slot] = { ...slots[slot], ...own };
      }
      const png = await rendererFor(format.template).render({
        name,
        format,
        slots,
        fields,
        images,
        templates,
        fonts,
        log,
      });
      const body = await sharp(png)
        .flatten({ background: "#ffffff" })
        .jpeg({ quality: config.jpegQuality ?? 85, progressive: true, mozjpeg: true })
        .toBuffer();
      files[name] = {
        name: `${event.id}${formatSuffix(name, format, config.primary)}.jpg`,
        body,
        contentType: "image/jpeg",
        sha256: crypto.createHash("sha256").update(body).digest("hex"),
      };
      log(`  ${name} ${format.width}x${format.height} (${Math.round(body.length / 1024)} KB)`);
    }
    return files;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

/**
 * Primary, platform-neutral entry point: render every configured format for a
 * `NormalizedEvent` from any source, and publish the images. `onPublished` is
 * where the adopter saves the URLs.
 */
export async function createBanners(options: CreateBannersOptions): Promise<CreateBannersResult> {
  const { event, config, dryRunDir } = options;
  const log = options.log ?? ((m) => console.error(m));
  assertSafeId(event.id);

  const publisher: Publisher = publisherFor(config.publish, config.baseDir, options.credentials);
  const primaryFormat = config.formats[config.primary];
  if (!primaryFormat) throw new Error(`Unknown primary format "${config.primary}".`);
  const ownUrl = publisher.urlFor(
    `${event.id}${formatSuffix(config.primary, primaryFormat, config.primary)}.jpg`
  );

  // Someone set this image by hand. Replacing it unasked could lose a partner's poster.
  const current = event.imageUrl?.trim() ?? "";
  if (!options.force && !isPlaceholder(current) && current !== ownUrl) {
    const reason = `imageUrl points at ${current}, which coopkit did not publish (that would be ${ownUrl}). Clear it or pass --force to replace it.`;
    log(`Skipping ${event.id}: ${reason}`);
    return { status: "skipped", reason };
  }

  if (config.unusedMeetupTimezone) {
    log(
      `[warn] meetup.timezone is ${config.unusedMeetupTimezone} but banners.timezone is not set, so the banner shows the UTC date. Set banners.timezone if that is wrong.`
    );
  }

  log(`Rendering banners for ${event.id}: ${event.title}`);
  const fields: Fields = {
    ...defaultFields(event, {
      ...(config.locale !== undefined ? { locale: config.locale } : {}),
      ...(config.timezone !== undefined ? { timezone: config.timezone } : {}),
    }),
    ...options.fields,
  };
  const templates = await openTemplates(config.templates, config.baseDir);

  // Render everything before publishing anything: a template mistake in the last
  // format must not leave a half-updated set online.
  const files = await renderFormats(options, templates, fields, log);

  const banners: Record<string, Banner> = {};
  for (const [name, file] of Object.entries(files)) {
    const format = config.formats[name];
    if (!format) continue;
    let published: { changed: boolean; path?: string };
    if (dryRunDir !== undefined) {
      const dest = path.join(dryRunDir, file.name);
      fs.mkdirSync(dryRunDir, { recursive: true });
      fs.writeFileSync(dest, file.body);
      published = { changed: true, path: dest };
    } else {
      published = await publisher.publish(file);
    }
    banners[name] = {
      url: publisher.urlFor(file.name),
      width: format.width,
      height: format.height,
      sha256: file.sha256,
      ...published,
    };
  }

  if (dryRunDir !== undefined) {
    log(`--- DRY RUN: wrote ${Object.keys(banners).length} image(s) to ${dryRunDir} ---`);
    return { status: "dry-run", banners };
  }
  await options.onPublished?.({ event, banners });
  const changed = Object.values(banners).some((b) => b.changed);
  log(changed ? "Banners published." : "Banners are already up to date.");
  return { status: changed ? "published" : "unchanged", banners };
}

/** What an `extractor` module's default export receives. */
export interface ExtractorInput {
  event: NormalizedEvent;
  frontmatter: Record<string, unknown>;
  body: string;
  file: string;
}

/** Compute banner fields in code. Return only the fields you want to set. */
export type Extractor = (
  input: ExtractorInput
) =>
  | Record<string, string | string[] | undefined>
  | Promise<Record<string, string | string[] | undefined>>;

async function runExtractor(config: LoadedBannersConfig, input: ExtractorInput): Promise<Fields> {
  if (!config.extractor) return {};
  const file = path.resolve(config.baseDir, config.extractor);
  if (!fs.existsSync(file)) {
    throw new Error(`banners.extractor not found: ${file}`);
  }
  const module = (await import(pathToFileURL(file).href)) as { default?: Extractor };
  if (typeof module.default !== "function") {
    throw new Error(`${file} must have a default export: a function returning banner fields.`);
  }
  const fields: Fields = {};
  for (const [name, value] of Object.entries(await module.default(input))) {
    if (value !== undefined) fields[name] = value;
  }
  return fields;
}

export interface CreateBannersFromFileOptions
  extends Omit<CreateBannersOptions, "event" | "fields" | "onPublished"> {
  /** Path to the event markdown file. */
  eventFile: string;
  /** Skip events that already have an image, without rendering them. */
  onlyMissing?: boolean;
  /** Skip events that start before this moment. */
  since?: Date;
}

export type CreateBannersFromFileResult = CreateBannersResult & {
  /** Files this run changed: the event file, and images published to the repo. */
  changedFiles: string[];
};

/**
 * Wrapper for the one-markdown-file-per-event pattern: reads the frontmatter,
 * applies `banners.fields` and the extractor, and writes the image URLs back
 * into the same file.
 */
export async function createBannersFromFile(
  options: CreateBannersFromFileOptions
): Promise<CreateBannersFromFileResult> {
  const { eventFile, config } = options;
  const log = options.log ?? ((m) => console.error(m));
  if (!fs.existsSync(eventFile)) throw new Error(`Event file not found: ${eventFile}`);

  const source = fs.readFileSync(eventFile, "utf8");
  const { data, content } = matter(source, {});
  const date = data.date instanceof Date ? data.date : new Date(String(data.date ?? ""));
  if (typeof data.title !== "string" || data.title.trim() === "") {
    throw new Error(`${eventFile} has no \`title\` in its frontmatter.`);
  }
  if (Number.isNaN(date.getTime())) {
    throw new Error(`${eventFile} has no valid \`date\` in its frontmatter.`);
  }
  const id = path.basename(eventFile, path.extname(eventFile));
  const event = frontmatterToNormalizedEvent(id, { ...data, date } as EventFrontmatter, content);

  const skip = (reason: string): CreateBannersFromFileResult => {
    log(`Skipping ${id}: ${reason}`);
    return { status: "skipped", reason, changedFiles: [] };
  };
  if (data.custom_banner === true) return skip("custom_banner is true.");
  if (options.onlyMissing && !isPlaceholder(event.imageUrl?.trim() ?? "")) {
    return skip("it already has an image.");
  }
  if (options.since && date < options.since) {
    return skip(`it starts before ${options.since.toISOString().slice(0, 10)}.`);
  }

  const fields = {
    ...resolveFields(config.fields, data, config.baseDir),
    ...(await runExtractor(config, { event, frontmatter: data, body: content, file: eventFile })),
  };

  const changedFiles: string[] = [];
  const { eventFile: _file, onlyMissing: _missing, since: _since, ...rest } = options;
  const result = await createBanners({
    ...rest,
    event,
    fields,
    log,
    onPublished: ({ banners }) => {
      const values: Record<string, string | number> = {};
      for (const [key, target] of Object.entries(config.writeback)) {
        const [format, prop] = target.split(".") as [string, "url" | "width" | "height"];
        const banner = banners[format];
        if (banner) values[key] = banner[prop];
      }
      const updated = setFrontmatterKeys(source, values);
      if (updated !== source) {
        fs.writeFileSync(eventFile, updated);
        changedFiles.push(eventFile);
        log(`Updated ${Object.keys(values).join(", ")} in ${eventFile}.`);
      }
    },
  });
  if (result.status === "published") {
    for (const banner of Object.values(result.banners)) {
      if (banner.changed && banner.path) changedFiles.push(banner.path);
    }
  }
  return { ...result, changedFiles };
}
