import { afterEach, describe, expect, it } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import { scratch } from "../testing/fixtures.js";
import { publisherFor } from "./index.js";
import { credentialsFromEnv } from "./s3.js";
import { type BannerFile, type S3PublishConfig, joinUrl } from "./types.js";

const file: BannerFile = {
  name: "2026-05-09-c++ talk.jpg",
  body: Buffer.from("image"),
  contentType: "image/jpeg",
  sha256: "abc",
};

describe("repo", () => {
  it("writes the image once and reports where", async () => {
    const dir = scratch();
    const config = { to: "repo", dir: "a/b", publicBaseUrl: "https://example.org/b/" } as const;
    const publisher = publisherFor(config, dir);
    const dest = path.join(dir, "a", "b", file.name);
    expect(await publisher.publish(file)).toEqual({ changed: true, path: dest });
    expect(fs.readFileSync(dest, "utf8")).toBe("image");
    expect(await publisher.publish(file)).toEqual({ changed: false, path: dest });
    expect(publisher.urlFor(file.name)).toBe("https://example.org/b/2026-05-09-c%2B%2B%20talk.jpg");
  });
});

interface Stored {
  body: string;
  headers: Headers;
}

const REFUSAL =
  "<Error><Code>SignatureDoesNotMatch</Code><Message>Check your key.</Message><AWSAccessKeyId>id</AWSAccessKeyId></Error>";

let server: ReturnType<typeof Bun.serve> | undefined;
afterEach(() => server?.stop(true));

/** A local stand-in for an S3 bucket, good enough for HEAD and PUT. */
function fakeS3(status?: number) {
  const objects = new Map<string, Stored>();
  const requests: string[] = [];
  server = Bun.serve({
    port: 0,
    async fetch(request) {
      const key = new URL(request.url).pathname;
      requests.push(`${request.method} ${key}`);
      if (request.method === "HEAD") {
        const stored = objects.get(key);
        if (!stored) return new Response(null, { status: 404 });
        const hash = stored.headers.get("x-amz-meta-coopkit-sha256") ?? "";
        return new Response(null, { headers: { "x-amz-meta-coopkit-sha256": hash } });
      }
      if (status) return new Response(REFUSAL, { status });
      objects.set(key, { body: await request.text(), headers: request.headers });
      return new Response("");
    },
  });
  return { endpoint: `http://localhost:${server.port}`, objects, requests };
}

const s3: S3PublishConfig = {
  to: "s3",
  bucket: "images",
  prefix: "/events/",
  publicBaseUrl: "https://images.example.org/",
};
const keys = { accessKeyId: "id", secretAccessKey: "secret" };

describe("s3", () => {
  it("uploads with a signature, type and cache header, then skips an identical file", async () => {
    const { endpoint, objects, requests } = fakeS3();
    const publisher = publisherFor(s3, "/", { ...keys, endpoint });
    expect(await publisher.publish(file)).toEqual({ changed: true });

    const key = "/images/events/2026-05-09-c%2B%2B%20talk.jpg";
    const stored = objects.get(key);
    expect(stored?.body).toBe("image");
    expect(stored?.headers.get("content-type")).toBe("image/jpeg");
    expect(stored?.headers.get("cache-control")).toBe("public, max-age=86400");
    expect(stored?.headers.get("authorization")).toContain("/auto/s3/aws4_request");

    expect(await publisher.publish(file)).toEqual({ changed: false });
    expect(await publisher.publish({ ...file, sha256: "def" })).toEqual({ changed: true });
    expect(requests.filter((r) => r.startsWith("PUT"))).toHaveLength(2);
    expect(publisher.urlFor(file.name)).toBe(
      "https://images.example.org/events/2026-05-09-c%2B%2B%20talk.jpg"
    );
  });

  it("reports a refused upload with the service's reason", async () => {
    const { endpoint } = fakeS3(403);
    await expect(publisherFor(s3, "/", { ...keys, endpoint }).publish(file)).rejects.toThrow(
      /bucket "images" failed: HTTP 403, SignatureDoesNotMatch, Check your key\.$/
    );
  });

  it("asks for an endpoint when it has neither that nor a region", async () => {
    await expect(publisherFor(s3, "/", keys).publish(file)).rejects.toThrow(/No storage endpoint/);
  });

  it("reads credentials from the environment", () => {
    const env = { BANNERS_S3_ACCESS_KEY_ID: "id", BANNERS_S3_SECRET_ACCESS_KEY: "secret" };
    expect(credentialsFromEnv(env)).toEqual(keys);
    expect(credentialsFromEnv({ ...env, BANNERS_S3_ENDPOINT: "https://e" }).endpoint).toBe(
      "https://e"
    );
    expect(() => credentialsFromEnv({})).toThrow(/Set BANNERS_S3_ACCESS_KEY_ID/);
  });
});

describe("joinUrl", () => {
  it("puts exactly one slash between parts", () => {
    expect(joinUrl("https://x/", "/a/", "", "b.jpg")).toBe("https://x/a/b.jpg");
  });
});
