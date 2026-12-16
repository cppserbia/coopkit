import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isFontFile } from "./fonts.js";

/**
 * `dir`: a folder in the repo. `manifest`: a JSON file listing remote files and
 * their hashes, for templates too large to commit.
 */
export type TemplatesConfig = { dir: string } | { manifest: string };

export interface TemplatesManifest {
  version: number;
  /** URL prefix the file names are appended to. */
  publicBaseUrl: string;
  files: Array<{ name: string; sha256: string; bytes?: number }>;
}

export interface TemplateSource {
  /** Local path of a template file or an asset next to it; undefined if there is none. */
  resolve(name: string): string | undefined;
  /** Font files that ship with the templates. */
  fonts: string[];
  /** For error messages: where these templates come from. */
  description: string;
  names: string[];
}

function cacheRoot(): string {
  const base = process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache");
  return path.join(base, "coopkit", "banner-templates");
}

function sha256(data: Buffer): string {
  return crypto.createHash("sha256").update(data).digest("hex");
}

async function fetchVerified(url: string, dest: string, expected: string): Promise<void> {
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`Failed to download ${url}: HTTP ${response.status}`);
  const body = Buffer.from(await response.arrayBuffer());
  const actual = sha256(body);
  if (actual !== expected) {
    throw new Error(
      `Hash mismatch for ${url}: expected ${expected}, got ${actual}. The file changed without the manifest being updated, or the server has a stale copy.`
    );
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  // Write then rename, so an interrupted download never looks like a cached file.
  const partial = `${dest}.${process.pid}.partial`;
  fs.writeFileSync(partial, body);
  fs.renameSync(partial, dest);
}

function openDir(dir: string): TemplateSource {
  if (!fs.existsSync(dir)) {
    throw new Error(
      `Templates folder not found: ${dir}. Run \`coopkit-banners init\` to create a starter set, or fix banners.templates.dir.`
    );
  }
  const names = fs
    .readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((name) => fs.statSync(path.join(dir, name)).isFile())
    .sort();
  return {
    resolve: (name) => {
      const full = path.resolve(dir, name);
      return fs.existsSync(full) ? full : undefined;
    },
    fonts: names.filter(isFontFile).map((name) => path.join(dir, name)),
    description: dir,
    names,
  };
}

async function openManifest(manifestPath: string, cacheDir: string): Promise<TemplateSource> {
  let manifest: TemplatesManifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as TemplatesManifest;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to read the templates manifest ${manifestPath}: ${msg}`);
  }
  if (typeof manifest.publicBaseUrl !== "string" || !Array.isArray(manifest.files)) {
    throw new Error(`${manifestPath} must have "publicBaseUrl" and a "files" array.`);
  }

  // Cached under the hash, so a changed template is a new file and projects can
  // share one cache folder.
  const cached = new Map<string, string>();
  for (const file of manifest.files) {
    const dest = path.join(cacheDir, `${file.sha256}${path.extname(file.name)}`);
    if (!fs.existsSync(dest) || sha256(fs.readFileSync(dest)) !== file.sha256) {
      const base = manifest.publicBaseUrl.replace(/\/*$/, "/");
      await fetchVerified(`${base}${encodeURI(file.name)}`, dest, file.sha256);
    }
    cached.set(file.name, dest);
  }
  return {
    resolve: (name) => cached.get(path.posix.normalize(name)),
    fonts: [...cached.values()].filter(isFontFile),
    description: manifestPath,
    names: [...cached.keys()],
  };
}

export async function openTemplates(
  config: TemplatesConfig,
  baseDir: string,
  cacheDir = cacheRoot()
): Promise<TemplateSource> {
  return "dir" in config
    ? openDir(path.resolve(baseDir, config.dir))
    : openManifest(path.resolve(baseDir, config.manifest), cacheDir);
}
