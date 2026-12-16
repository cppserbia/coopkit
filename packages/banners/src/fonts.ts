import fs from "node:fs";
import path from "node:path";

/** Formats the SVG renderer can read. It does not support WOFF or WOFF2. */
const FONT_EXTENSIONS = [".ttf", ".otf", ".ttc"];

export function isFontFile(file: string): boolean {
  return FONT_EXTENSIONS.includes(path.extname(file).toLowerCase());
}

/** Expand a list of font files and folders into font files. */
export function collectFonts(entries: string[]): string[] {
  return entries.flatMap((entry) => {
    if (!fs.existsSync(entry)) {
      throw new Error(`Font path not found: ${entry}. Check banners.fonts in your config.`);
    }
    if (fs.statSync(entry).isDirectory()) {
      return fs
        .readdirSync(entry, { recursive: true, encoding: "utf8" })
        .filter(isFontFile)
        .sort()
        .map((name) => path.join(entry, name));
    }
    if (!isFontFile(entry)) {
      throw new Error(
        `Unsupported font file: ${entry}. Use .ttf or .otf; convert .woff and .woff2 files first.`
      );
    }
    return [entry];
  });
}

/**
 * Read the family names a font file provides, from its `name` table. The
 * renderer draws nothing, without an error, for a family it doesn't have, so
 * this is what lets us catch that case.
 */
export function fontFamilies(file: string): string[] {
  const buf = fs.readFileSync(file);
  const families = new Set<string>();
  try {
    // A .ttc collection starts with a list of fonts; they share a family in practice.
    const start = buf.toString("latin1", 0, 4) === "ttcf" ? buf.readUInt32BE(12) : 0;
    const tableCount = buf.readUInt16BE(start + 4);
    for (let i = 0; i < tableCount; i++) {
      const record = start + 12 + i * 16;
      if (buf.toString("latin1", record, record + 4) !== "name") continue;
      const table = buf.readUInt32BE(record + 8);
      const strings = table + buf.readUInt16BE(table + 4);
      for (let n = 0; n < buf.readUInt16BE(table + 2); n++) {
        const entry = table + 6 + n * 12;
        const nameId = buf.readUInt16BE(entry + 6);
        // 1 = family, 16 = typographic family.
        if (nameId !== 1 && nameId !== 16) continue;
        const from = strings + buf.readUInt16BE(entry + 10);
        const raw = buf.subarray(from, from + buf.readUInt16BE(entry + 8));
        const isMac = buf.readUInt16BE(entry) === 1;
        families.add(
          isMac ? raw.toString("latin1") : Buffer.from(raw).swap16().toString("utf16le")
        );
      }
    }
  } catch {
    // Offsets that point outside the file: reported below like any other non-font.
    families.clear();
  }
  if (families.size === 0) {
    throw new Error(
      `Could not read ${file} as a TrueType or OpenType font. If it is stored in Git LFS, check that the checkout downloads LFS files.`
    );
  }
  return [...families];
}
