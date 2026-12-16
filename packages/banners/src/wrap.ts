/** Merge lines past `maxLines` into the last one; the font fitter shrinks the result. */
function collapseOverflow(lines: string[], maxLines: number): string[] {
  if (lines.length <= maxLines) return lines;
  return [...lines.slice(0, maxLines - 1), lines.slice(maxLines - 1).join(" ")];
}

function words(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean);
}

/** Greedily pack words into lines of at most `limit` characters. A longer word keeps its own line. */
function packWords(text: string, limit: number): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of words(text)) {
    if (current !== "" && current.length + 1 + word.length > limit) {
      lines.push(current);
      current = word;
    } else {
      current = current === "" ? word : `${current} ${word}`;
    }
  }
  if (current !== "") lines.push(current);
  return lines;
}

/**
 * Break text by character count. Lines the author chose are kept, and wrapped
 * again only where one is too long for this format.
 */
export function wrapByChars(text: string | string[], limit: number, maxLines: number): string[] {
  const chosen = Array.isArray(text) ? text : [text];
  return collapseOverflow(
    chosen.flatMap((line) => packWords(line, limit)),
    maxLines
  );
}

/**
 * Break text by measured width: the fewest lines that fit `boxWidth` at the
 * template's own font size, split so the widest line is as narrow as possible.
 * If even `maxLines` is too few, the most even split is returned and the font
 * fitter shrinks it.
 */
export function wrapByWidth(
  text: string | string[],
  boxWidth: number,
  maxLines: number,
  measure: (text: string) => number
): string[] {
  if (Array.isArray(text)) return collapseOverflow(text, maxLines);
  const all = words(text);
  if (all.length === 0) return [];

  // Word widths plus a constant space ignore kerning across the space, which is
  // far below the precision a line break needs.
  const widths = all.map(measure);
  const space = measure("x x") - 2 * measure("x");
  const lineWidth = (from: number, to: number): number =>
    widths.slice(from, to).reduce((sum, w) => sum + w, 0) + space * (to - from - 1);

  // best[i]: narrowest possible widest line for the words from i on, in k lines.
  let best = all.map((_, i) => ({ width: lineWidth(i, all.length), breaks: [] as number[] }));
  for (let k = 1; ; k++) {
    const whole = best[0];
    if (!whole) return [];
    if (whole.width <= boxWidth || k >= Math.min(maxLines, all.length)) {
      const edges = [0, ...whole.breaks, all.length];
      return edges.slice(1).map((to, i) => all.slice(edges[i], to).join(" "));
    }
    const previous = best;
    best = all.map((_, i) => {
      let choice = { width: Number.POSITIVE_INFINITY, breaks: [] as number[] };
      for (let j = i + 1; j < all.length; j++) {
        const rest = previous[j];
        if (!rest) continue;
        const width = Math.max(lineWidth(i, j), rest.width);
        if (width < choice.width) choice = { width, breaks: [j, ...rest.breaks] };
      }
      return choice;
    });
  }
}

/** Split a name before its last word: `"Ivan Čukić"` becomes `["Ivan", "Čukić"]`. */
export function splitName(name: string): string[] {
  const all = words(name);
  const last = all.pop();
  if (last === undefined) return [];
  return all.length === 0 ? [last] : [all.join(" "), last];
}
