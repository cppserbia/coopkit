import path from "node:path";
import type { BannerRenderer } from "./renderer.js";
import { svgRenderer } from "./svg.js";

/** Pick the renderer for a template by its file extension. */
export function rendererFor(template: string): BannerRenderer {
  const ext = path.extname(template).toLowerCase();
  if (ext === ".svg") return svgRenderer;
  if (ext === ".html" || ext === ".htm") {
    throw new Error(
      `${template}: HTML templates are planned but not supported yet. Use an SVG template for now.`
    );
  }
  throw new Error(
    `${template}: unsupported template type ${JSON.stringify(ext)}. Use a .svg file.`
  );
}
