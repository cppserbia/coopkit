import { describe, expect, it } from "bun:test";
import path from "node:path";
import { type LoadedBannersConfig, loadBannersConfig } from "./config.js";
import { PUBLISH, configJson, project } from "./testing/fixtures.js";

function load(overrides: Record<string, unknown> = {}, meetup?: unknown): LoadedBannersConfig {
  const dir = project({ "coopkit.config.json": configJson(overrides, meetup) });
  return loadBannersConfig(path.join(dir, "coopkit.config.json"));
}

const wide = { template: "wide.svg", width: 400, height: 200 };

describe("loadBannersConfig", () => {
  it("defaults the primary format and the writeback keys", () => {
    const config = load({ formats: { wide, story: { ...wide, height: 800 } } });
    expect(config.primary).toBe("wide");
    expect(config.writeback).toEqual({
      imageUrl: "wide.url",
      imageWidth: "wide.width",
      imageHeight: "wide.height",
    });
  });

  it("anchors relative paths at the config file, not the working directory", () => {
    const dir = project({ "nested/coopkit.config.json": configJson() });
    const config = loadBannersConfig(path.join(dir, "nested", "coopkit.config.json"));
    expect(config.baseDir).toBe(path.join(dir, "nested"));
  });

  it("has no default destination, and explains both choices", () => {
    expect(() => load({ publish: undefined })).toThrow(/publish is required.*"repo".*"s3"/s);
    expect(() => load({ publish: { to: "ftp" } })).toThrow(/must be "repo" or "s3" \(got "ftp"\)/);
    expect(() => load({ publish: { to: "s3", publicBaseUrl: "https://x" } })).toThrow(
      /publish\.bucket/
    );
  });

  it("flags a meetup timezone the banner does not use", () => {
    const meetup = { timezone: "America/Chicago" };
    expect(load({}, meetup).unusedMeetupTimezone).toBe("America/Chicago");
    expect(load({ timezone: "UTC" }, meetup).unusedMeetupTimezone).toBeUndefined();
  });

  it("rejects two formats that would write the same file", () => {
    expect(() =>
      load({ formats: { wide, link: { ...wide, suffix: "-a" }, feed: { ...wide, suffix: "-a" } } })
    ).toThrow(/both use the file suffix "-a"/);
  });

  it.each([
    [{ templates: {} }, /templates must be/],
    [{ templates: { dir: "a", manifest: "b" } }, /templates must be/],
    [{ formats: {} }, /formats must list at least one/],
    [{ formats: { wide: { ...wide, width: "400" } } }, /wide\.width must be a positive whole/],
    [{ formats: { wide: { ...wide, suffix: "/../x" } } }, /suffix may only contain/],
    [{ primary: "tall" }, /primary is "tall".*not one of the formats: wide/],
    [{ timezone: "Belgrade" }, /must be an IANA timezone/],
    [{ writeback: { imageUrl: "tall.url" } }, /writeback\.imageUrl is "tall\.url"/],
    [{ writeback: { imageUrl: "wide.size" } }, /expected "<format>\.<url\|width\|height>"/],
    [{ slots: { title: { fit: "stretch" } } }, /slots\.title\.fit must be/],
    [{ slots: { title: { ids: [] } } }, /slots\.title\.ids must be/],
    [{ jpegQuality: 0 }, /jpegQuality must be between/],
    [{ publish: { ...PUBLISH, dir: "" } }, /publish\.dir must be/],
  ])("rejects %j", (overrides, message) => {
    expect(() => load(overrides)).toThrow(message);
  });

  it("points at init when the block or the file is missing", () => {
    const dir = project({ "coopkit.config.json": '{"meetup": {}}' });
    expect(() => loadBannersConfig(path.join(dir, "coopkit.config.json"))).toThrow(
      /missing a "banners" block.*init/
    );
    expect(() => loadBannersConfig(path.join(dir, "nope.json"))).toThrow(/not found.*init/);
  });
});
