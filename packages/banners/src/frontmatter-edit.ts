import { isDeepStrictEqual } from "node:util";
import matter from "gray-matter";

type Scalar = string | number;

/** Parse frontmatter. The options object opts out of gray-matter's shared cache. */
function parse(text: string): Record<string, unknown> {
  return matter(text, {}).data;
}

/**
 * Set top-level keys in a file's YAML frontmatter, touching only those lines.
 *
 * Re-serializing the whole block would drop the author's comments and reformat
 * their dates and quotes, which turns a one-line change into a noisy diff. The
 * result is parsed again before it is returned, so an unusual layout fails
 * loudly instead of corrupting the file.
 */
export function setFrontmatterKeys(text: string, values: Record<string, Scalar>): string {
  const before = parse(text);
  const changes = Object.entries(values).filter(([key, value]) => before[key] !== value);
  if (changes.length === 0) return text;

  const lines = text.split("\n");
  const cr = lines[0]?.endsWith("\r") ? "\r" : "";
  let end = lines.findIndex((line, i) => i > 0 && /^---\s*$/.test(line));
  if (!/^\uFEFF?---\s*$/.test(lines[0] ?? "") || end === -1) {
    throw new Error("The file has no YAML frontmatter block (--- ... ---) to update.");
  }

  for (const [key, value] of changes) {
    const line = `${key}: ${typeof value === "string" ? JSON.stringify(value) : value}${cr}`;
    const start = lines.findIndex((l, i) => i > 0 && i < end && l.startsWith(`${key}:`));
    if (start === -1) {
      lines.splice(end, 0, line);
      end += 1;
      continue;
    }
    // A folded or nested value continues on indented lines.
    let next = start + 1;
    while (next < end && /^\s+\S/.test(lines[next] ?? "")) next++;
    lines.splice(start, next - start, line);
    end -= next - start - 1;
  }

  const result = lines.join("\n");
  if (!isDeepStrictEqual(parse(result), { ...before, ...values })) {
    throw new Error(
      `Could not update ${changes.map(([key]) => key).join(", ")} in the frontmatter without changing other fields. Set them by hand: ${JSON.stringify(values)}`
    );
  }
  return result;
}
