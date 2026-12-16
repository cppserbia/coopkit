import { describe, expect, it } from "bun:test";
import { splitName, wrapByChars, wrapByWidth } from "./wrap.js";

const byLength = (text: string): number => text.length;

describe("wrapByChars", () => {
  it("packs words up to the limit", () => {
    expect(wrapByChars("one two three four", 9, 5)).toEqual(["one two", "three", "four"]);
  });

  it("merges what does not fit into the last line", () => {
    expect(wrapByChars("one two three four", 5, 2)).toEqual(["one", "two three four"]);
  });

  it("keeps the author's line breaks", () => {
    expect(wrapByChars(["Beer Wednesday", "Votes"], 28, 3)).toEqual(["Beer Wednesday", "Votes"]);
  });
});

describe("wrapByWidth", () => {
  it("uses one line when it fits", () => {
    expect(wrapByWidth("one two", 10, 3, byLength)).toEqual(["one two"]);
  });

  it("balances lines instead of leaving one word alone", () => {
    expect(wrapByWidth("aaaa bbbb cccc dddd", 15, 3, byLength)).toEqual(["aaaa bbbb", "cccc dddd"]);
  });

  it("never exceeds the number of lines, even when the text is too long", () => {
    const lines = wrapByWidth("aaaa bbbb cccc dddd eeee ffff", 5, 2, byLength);
    expect(lines).toEqual(["aaaa bbbb cccc", "dddd eeee ffff"]);
  });

  it("handles a single long word and empty text", () => {
    expect(wrapByWidth("Metaheuristics", 5, 3, byLength)).toEqual(["Metaheuristics"]);
    expect(wrapByWidth("  ", 5, 3, byLength)).toEqual([]);
  });
});

describe("splitName", () => {
  it("puts the last word on its own line", () => {
    expect(splitName("Ivan Čukić")).toEqual(["Ivan", "Čukić"]);
    expect(splitName("Ana Maria Petrović")).toEqual(["Ana Maria", "Petrović"]);
    expect(splitName("Cher")).toEqual(["Cher"]);
    expect(splitName("")).toEqual([]);
  });
});
