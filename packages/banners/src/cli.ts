#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { parseNormalizedEvent } from "@coopkit/core";
import { defineCommand, runMain } from "citty";
import { loadBannersConfig } from "./config.js";
import {
  type CreateBannersFromFileResult,
  createBanners,
  createBannersFromFile,
} from "./create-banners.js";
import type { Fields } from "./fields.js";
import { initTemplates } from "./init.js";

/** Bun reads .env by itself; Node has to be asked. Neither overwrites a set variable. */
function loadEnvFile(): void {
  if (!process.versions.bun && fs.existsSync(".env")) process.loadEnvFile(".env");
}

interface EventResult extends Partial<Omit<CreateBannersFromFileResult, "status">> {
  id: string;
  file?: string;
  status: CreateBannersFromFileResult["status"] | "failed";
  error?: string;
}

/**
 * Write the run result as JSON for callers such as GitHub Actions: one entry
 * per event, plus every file the caller should commit.
 */
function writeResultFile(outputPath: string | undefined, events: EventResult[]): void {
  if (!outputPath) return;
  const relative = (file: string): string => path.relative(process.cwd(), file);
  const payload = {
    events: events.map(({ changedFiles: _, ...event }) => ({
      ...event,
      ...("banners" in event && event.banners
        ? {
            banners: Object.fromEntries(
              Object.entries(event.banners).map(([name, banner]) => [
                name,
                { ...banner, ...(banner.path ? { path: relative(banner.path) } : {}) },
              ])
            ),
          }
        : {}),
    })),
    changedFiles: events.flatMap((e) => e.changedFiles ?? []).map(relative),
  };
  fs.writeFileSync(outputPath, `${JSON.stringify(payload, null, 2)}\n`);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function parseSince(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value === "today" ? new Date().toISOString().slice(0, 10) : value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`--since must be a date such as 2026-01-31, or "today" (got "${value}").`);
  }
  return date;
}

const sharedArgs = {
  config: {
    type: "string",
    description: "Path to coopkit.config.json (default: ./coopkit.config.json).",
  },
  "dry-run": {
    type: "boolean",
    default: false,
    description: "Render into --out and stop: no upload, no changes to event files.",
  },
  out: {
    type: "string",
    default: "banners-preview",
    description: "Folder for --dry-run images.",
  },
  force: {
    type: "boolean",
    default: false,
    description: "Replace an imageUrl that coopkit did not publish.",
  },
  output: {
    type: "string",
    description: "Write the result as JSON to this file (events, changedFiles).",
  },
} as const;

const createCmd = defineCommand({
  meta: {
    name: "create",
    description: "Generate and publish banners for one or more event markdown files.",
  },
  args: {
    eventFile: {
      type: "positional",
      required: true,
      description: "Path to an event markdown file. Repeat for several.",
    },
    "only-missing": {
      type: "boolean",
      default: false,
      description: "Skip events that already have an imageUrl.",
    },
    since: {
      type: "string",
      description: 'Skip events that start before this date (YYYY-MM-DD, or "today").',
    },
    ...sharedArgs,
  },
  async run({ args }) {
    loadEnvFile();
    const config = loadBannersConfig(args.config);
    const since = parseSince(args.since);
    const results: EventResult[] = [];
    for (const file of args._) {
      const id = path.basename(file, path.extname(file));
      try {
        const result = await createBannersFromFile({
          eventFile: file,
          config,
          force: args.force,
          onlyMissing: args["only-missing"],
          ...(since ? { since } : {}),
          ...(args["dry-run"] ? { dryRunDir: args.out } : {}),
        });
        results.push({ id, file, ...result });
      } catch (err) {
        // One broken event must not keep the others from getting a banner.
        console.error(`[error] ${file}: ${errorMessage(err)}`);
        results.push({ id, file, status: "failed", error: errorMessage(err) });
      }
    }
    writeResultFile(args.output, results);
    if (results.some((r) => r.status === "failed")) process.exitCode = 1;
  },
});

const createFromJsonCmd = defineCommand({
  meta: {
    name: "create-from-json",
    description:
      "Generate and publish banners for a NormalizedEvent JSON object on stdin or in a file. Prints the URLs as JSON.",
  },
  args: {
    file: {
      type: "positional",
      required: false,
      description: "Path to a JSON file. If omitted, reads JSON from stdin.",
    },
    ...sharedArgs,
  },
  async run({ args }) {
    loadEnvFile();
    const config = loadBannersConfig(args.config);
    const event = parseNormalizedEvent(fs.readFileSync(args.file ?? 0, "utf8"));
    const { fields } = event as unknown as { fields?: Fields };
    const result = await createBanners({
      event,
      config,
      force: args.force,
      ...(fields ? { fields } : {}),
      ...(args["dry-run"] ? { dryRunDir: args.out } : {}),
    });
    const images =
      "banners" in result && config.publish.to === "repo"
        ? Object.values(result.banners).flatMap((b) => (b.changed && b.path ? [b.path] : []))
        : [];
    writeResultFile(args.output, [
      { id: event.id, ...result, changedFiles: args["dry-run"] ? [] : images },
    ]);
    console.log(JSON.stringify("banners" in result ? result.banners : {}, null, 2));
  },
});

const initCmd = defineCommand({
  meta: {
    name: "init",
    description: "Create a starter set of SVG templates with your name, colors, logo and font.",
  },
  args: {
    dir: { type: "string", default: "banner-templates", description: "Folder to create." },
    name: { type: "string", description: "Community name shown on the banner." },
    background: { type: "string", description: 'Background color, e.g. "#0f172a".' },
    text: { type: "string", description: 'Text color, e.g. "#f8fafc".' },
    accent: { type: "string", description: 'Accent color, e.g. "#38bdf8".' },
    logo: { type: "string", description: "Logo image file (SVG or PNG)." },
    font: {
      type: "string",
      description: "Font files (.ttf or .otf), comma-separated: regular and semibold.",
    },
  },
  run({ args }) {
    const settings = initTemplates({
      dir: args.dir,
      ...(args.name ? { name: args.name } : {}),
      ...(args.background ? { background: args.background } : {}),
      ...(args.text ? { text: args.text } : {}),
      ...(args.accent ? { accent: args.accent } : {}),
      ...(args.logo ? { logo: args.logo } : {}),
      ...(args.font ? { fonts: args.font.split(",").map((f) => f.trim()) } : {}),
    });
    console.error(`Created ${args.dir}/. Edit the SVGs in any vector editor.`);
    console.error("\nAdd this to coopkit.config.json, then fill in `publish`:\n");
    const publish = {
      to: "repo",
      dir: "assets/banners",
      publicBaseUrl: "https://example.org/assets/banners",
    };
    console.log(JSON.stringify({ banners: { ...settings, publish } }, null, 2));
  },
});

const main = defineCommand({
  meta: { name: "coopkit-banners", description: "Event banner generation for coopkit." },
  subCommands: { create: createCmd, "create-from-json": createFromJsonCmd, init: initCmd },
});

// Exit explicitly: fetch keeps sockets alive for seconds after the last call,
// which reads as a hang on CI. No argument, so process.exitCode survives.
runMain(main).then(() => process.exit());
