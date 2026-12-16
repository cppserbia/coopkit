// CLI-level tests that spawn the real bin. They publish into a scratch folder
// or run dry: no credentials, no network.
import { describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { EVENT, SIMPLE, configJson, project } from "./testing/fixtures.js";

const CLI = path.join(import.meta.dir, "cli.ts");

async function run(
  cwd: string,
  args: string[],
  stdin = ""
): Promise<{ code: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn(["bun", CLI, ...args], {
    cwd,
    stdin: new Blob([stdin]),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { code: await proc.exited, stdout, stderr };
}

const repo = (config?: Record<string, unknown>): string =>
  project({
    "coopkit.config.json": configJson(config),
    "templates/wide.svg": SIMPLE,
    "events/a.md": EVENT,
    "events/b.md": EVENT,
    "events/broken.md": "---\ntitle: No date\n---\n",
  });

describe("coopkit-banners create", () => {
  it("handles several events and lists the files to commit, relative to the repo", async () => {
    const dir = repo();
    const { code } = await run(dir, ["create", "events/a.md", "events/b.md", "--output", "r.json"]);
    expect(code).toBe(0);
    const result = JSON.parse(fs.readFileSync(path.join(dir, "r.json"), "utf8"));
    expect(result.changedFiles.sort()).toEqual([
      "events/a.md",
      "events/b.md",
      "out/a.jpg",
      "out/b.jpg",
    ]);
    expect(result.events[0]).toMatchObject({
      id: "a",
      status: "published",
      banners: { wide: { url: "https://example.org/out/a.jpg", path: "out/a.jpg", width: 400 } },
    });
  });

  it("finishes the other events when one fails, and still exits with an error", async () => {
    const dir = repo();
    const args = ["create", "events/broken.md", "events/a.md", "--output", "r.json"];
    const { code, stderr } = await run(dir, args);
    expect(code).toBe(1);
    expect(stderr).toMatch(/\[error\] events\/broken\.md: .*no valid `date`/);
    const { events } = JSON.parse(fs.readFileSync(path.join(dir, "r.json"), "utf8"));
    expect(events.map((e: { status: string }) => e.status)).toEqual(["failed", "published"]);
  });

  it("--dry-run needs no credentials", async () => {
    const dir = repo({ publish: { to: "s3", bucket: "b", publicBaseUrl: "https://i.example" } });
    const { code } = await run(dir, ["create", "events/a.md", "--dry-run", "--out", "preview"]);
    expect(code).toBe(0);
    expect(fs.readdirSync(path.join(dir, "preview"))).toEqual(["a.jpg"]);
    expect(fs.readFileSync(path.join(dir, "events/a.md"), "utf8")).toBe(EVENT);
  });

  it("rejects a --since it can't read", async () => {
    const { code, stderr } = await run(repo(), ["create", "events/a.md", "--since", "soon"]);
    expect(code).toBe(1);
    expect(stderr).toMatch(/--since must be a date/);
  });
});

describe("coopkit-banners create-from-json", () => {
  it("reads an event from stdin and prints the URLs on stdout", async () => {
    const dir = repo();
    const event = {
      id: "cms",
      title: "T",
      date: "2026-05-09T16:00:00Z",
      fields: { venue: "Hall" },
    };
    const { code, stdout } = await run(dir, ["create-from-json"], JSON.stringify(event));
    expect(code).toBe(0);
    expect(JSON.parse(stdout).wide.url).toBe("https://example.org/out/cms.jpg");
    expect(fs.existsSync(path.join(dir, "out", "cms.jpg"))).toBe(true);
  });
});

describe("coopkit-banners init", () => {
  it("prints a config block that is ready to paste", async () => {
    const dir = project({});
    const { code, stdout } = await run(dir, ["init", "--name", "C++ Serbia"]);
    expect(code).toBe(0);
    expect(Object.keys(JSON.parse(stdout).banners)).toEqual([
      "templates",
      "formats",
      "primary",
      "publish",
    ]);
    expect(fs.existsSync(path.join(dir, "banner-templates", "wide.svg"))).toBe(true);
  });
});
