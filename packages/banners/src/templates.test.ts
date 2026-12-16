import { afterEach, describe, expect, it } from "bun:test";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { openTemplates } from "./templates.js";
import { project, scratch } from "./testing/fixtures.js";

const sha = (text: string): string => crypto.createHash("sha256").update(text).digest("hex");

let server: ReturnType<typeof Bun.serve> | undefined;
afterEach(() => server?.stop(true));

/** A local stand-in for the bucket that holds the templates. */
function serve(files: Record<string, string>): { url: string; hits: string[] } {
  const hits: string[] = [];
  server = Bun.serve({
    port: 0,
    fetch(request) {
      const name = decodeURIComponent(new URL(request.url).pathname.slice(1));
      hits.push(name);
      const body = files[name];
      return body === undefined ? new Response("", { status: 404 }) : new Response(body);
    },
  });
  return { url: `http://localhost:${server.port}`, hits };
}

function manifest(publicBaseUrl: string, files: Record<string, string>): string {
  const entries = Object.entries(files).map(([name, sha256]) => ({ name, sha256 }));
  return project({ "m.json": JSON.stringify({ version: 1, publicBaseUrl, files: entries }) });
}

describe("openTemplates", () => {
  it("opens a folder and finds its fonts", async () => {
    const dir = project({ "t/wide.svg": "<svg/>", "t/fonts/a.ttf": "" });
    const source = await openTemplates({ dir: "t" }, dir);
    expect(source.resolve("wide.svg")).toBe(path.join(dir, "t", "wide.svg"));
    expect(source.resolve("nope.svg")).toBeUndefined();
    expect(source.fonts).toEqual([path.join(dir, "t", "fonts", "a.ttf")]);
    await expect(openTemplates({ dir: "nope" }, dir)).rejects.toThrow(/folder not found.*init/);
  });

  it("downloads manifest files once and then uses the cache", async () => {
    const { url, hits } = serve({ "a b.svg": "<svg/>" });
    const dir = manifest(url, { "a b.svg": sha("<svg/>") });
    const cache = scratch();
    for (let i = 0; i < 2; i++) {
      const source = await openTemplates({ manifest: "m.json" }, dir, cache);
      expect(fs.readFileSync(source.resolve("./a b.svg") ?? "", "utf8")).toBe("<svg/>");
    }
    expect(hits).toEqual(["a b.svg"]);
  });

  it("replaces a damaged cache entry", async () => {
    const { url } = serve({ "a.svg": "<svg/>" });
    const dir = manifest(url, { "a.svg": sha("<svg/>") });
    const cache = scratch();
    fs.writeFileSync(path.join(cache, `${sha("<svg/>")}.svg`), "broken");
    const source = await openTemplates({ manifest: "m.json" }, dir, cache);
    expect(fs.readFileSync(source.resolve("a.svg") ?? "", "utf8")).toBe("<svg/>");
  });

  it("rejects a download that does not match its hash", async () => {
    const { url } = serve({ "a.svg": "tampered" });
    const cache = scratch();
    await expect(
      openTemplates({ manifest: "m.json" }, manifest(url, { "a.svg": sha("<svg/>") }), cache)
    ).rejects.toThrow(/Hash mismatch/);
    expect(fs.readdirSync(cache)).toEqual([]);
  });

  it("reports a missing file by URL", async () => {
    const { url } = serve({});
    await expect(
      openTemplates({ manifest: "m.json" }, manifest(url, { "a.svg": sha("") }), scratch())
    ).rejects.toThrow(/Failed to download .*a\.svg: HTTP 404/);
  });
});
