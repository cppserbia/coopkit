import { describe, expect, it } from "bun:test";
import { setFrontmatterKeys } from "./frontmatter-edit.js";
import { EVENT } from "./testing/fixtures.js";

describe("setFrontmatterKeys", () => {
  it("adds keys at the end and leaves every other line alone", () => {
    expect(setFrontmatterKeys(EVENT, { imageUrl: "https://x/a.jpg", imageWidth: 400 })).toBe(
      EVENT.replace("000Z\n---", '000Z\nimageUrl: "https://x/a.jpg"\nimageWidth: 400\n---')
    );
  });

  it("replaces a key in place", () => {
    const text = "---\na: 1\nimageUrl: <todo> # later\nb: 2\n---\nimageUrl: body\n";
    expect(setFrontmatterKeys(text, { imageUrl: "u" })).toBe(
      '---\na: 1\nimageUrl: "u"\nb: 2\n---\nimageUrl: body\n'
    );
  });

  it("replaces a value folded over several lines", () => {
    const text = "---\nimageUrl: >-\n  https://x\n  /y\nb: 2\n---\n";
    expect(setFrontmatterKeys(text, { imageUrl: "u" })).toBe('---\nimageUrl: "u"\nb: 2\n---\n');
  });

  it("returns the same text when nothing changes", () => {
    const text = "---\nimageUrl: 'u'\n---\n";
    expect(setFrontmatterKeys(text, { imageUrl: "u" })).toBe(text);
  });

  it("keeps Windows line endings and a byte order mark", () => {
    expect(setFrontmatterKeys("﻿---\r\na: 1\r\n---\r\nx\r\n", { b: 2 })).toBe(
      "﻿---\r\na: 1\r\nb: 2\r\n---\r\nx\r\n"
    );
  });

  it("refuses rather than corrupting a layout it can't edit", () => {
    expect(() => setFrontmatterKeys("no frontmatter\n", { a: 1 })).toThrow(/no YAML frontmatter/);
    expect(() => setFrontmatterKeys('---\n"imageUrl": x\n---\n', { imageUrl: "u" })).toThrow();
  });
});
