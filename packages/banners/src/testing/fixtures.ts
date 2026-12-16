import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

/** The starter set's font, so tests measure and draw with a real one. */
export const FONT_DIR = path.join(import.meta.dir, "..", "..", "starter", "fonts");
export const FONT = path.join(FONT_DIR, "IBMPlexSans-Regular.ttf");

export function scratch(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "coopkit-banners-test-"));
}

/** Write files into a fresh folder. Keys are relative paths. */
export function project(files: Record<string, string | Buffer>): string {
  const dir = scratch();
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  return dir;
}

export function svg(body: string, attributes = 'viewBox="0 0 400 200"'): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${attributes}>${body}</svg>`;
}

export const TITLE =
  '<text id="title" x="10" y="60" font-family="IBM Plex Sans" font-size="20" fill="#fff">Title</text>';

/** A black 400x200 template with one white line of text. */
export const SIMPLE = svg(`<rect width="400" height="200" fill="#000"/>${TITLE}`);

export const EVENT = `---
# Keep this comment
title: "Hello, C++"
date: 2026-05-09T16:00:00.000Z
---

# Hello

Body.
`;

export const PUBLISH = { to: "repo", dir: "out", publicBaseUrl: "https://example.org/out" };

/** `coopkit.config.json` contents for one 400x200 format, with overrides. */
export function configJson(overrides: Record<string, unknown> = {}, meetup?: unknown): string {
  return JSON.stringify({
    ...(meetup ? { meetup } : {}),
    banners: {
      templates: { dir: "templates" },
      fonts: [FONT_DIR],
      formats: { wide: { template: "wide.svg", width: 400, height: 200 } },
      publish: PUBLISH,
      ...overrides,
    },
  });
}

export async function solid(color: string, width = 50, height = 50): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: color } })
    .png()
    .toBuffer();
}

export interface Pixels {
  width: number;
  height: number;
  at(x: number, y: number): [number, number, number];
  /** Bounding box of everything brighter than mid-grey. */
  bright(): { left: number; top: number; right: number; bottom: number } | undefined;
}

export async function pixels(image: Buffer | string): Promise<Pixels> {
  const { data, info } = await sharp(image)
    .flatten({ background: "#000" })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number): [number, number, number] => {
    const i = (y * info.width + x) * 3;
    return [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0];
  };
  return {
    width: info.width,
    height: info.height,
    at,
    bright() {
      let box: { left: number; top: number; right: number; bottom: number } | undefined;
      for (let y = 0; y < info.height; y++) {
        for (let x = 0; x < info.width; x++) {
          if (Math.max(...at(x, y)) < 128) continue;
          box = box
            ? {
                left: Math.min(box.left, x),
                top: Math.min(box.top, y),
                right: Math.max(box.right, x),
                bottom: Math.max(box.bottom, y),
              }
            : { left: x, top: y, right: x, bottom: y };
        }
      }
      return box;
    },
  };
}
