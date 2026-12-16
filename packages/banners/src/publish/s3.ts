import { AwsClient } from "aws4fetch";
import { type Publisher, type S3PublishConfig, joinUrl } from "./types.js";

export interface S3Credentials {
  accessKeyId: string;
  secretAccessKey: string;
  endpoint?: string;
}

const HASH_HEADER = "x-amz-meta-coopkit-sha256";

export function credentialsFromEnv(env: NodeJS.ProcessEnv = process.env): S3Credentials {
  const accessKeyId = env.BANNERS_S3_ACCESS_KEY_ID;
  const secretAccessKey = env.BANNERS_S3_SECRET_ACCESS_KEY;
  if (!accessKeyId || !secretAccessKey) {
    throw new Error(
      "Missing storage credentials. Set BANNERS_S3_ACCESS_KEY_ID and BANNERS_S3_SECRET_ACCESS_KEY in .env or the environment, or use --dry-run to render without uploading."
    );
  }
  return {
    accessKeyId,
    secretAccessKey,
    ...(env.BANNERS_S3_ENDPOINT ? { endpoint: env.BANNERS_S3_ENDPOINT } : {}),
  };
}

/**
 * The service's own reason, without the rest of its response: a signature error
 * echoes the access key ID, and this message ends up in public PR comments.
 */
function refusal(status: number, body: string): string {
  const [code, message] = ["Code", "Message"].map(
    (tag) => new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(body)?.[1]
  );
  return [`HTTP ${status}`, code, message].filter(Boolean).join(", ");
}

function encodeKey(key: string): string {
  return key.split("/").map(encodeURIComponent).join("/");
}

/**
 * Upload banners over the S3 REST API. Every S3-compatible service accepts
 * path-style requests, so one code path covers them all.
 */
export function s3Publisher(
  config: S3PublishConfig,
  getCredentials: () => S3Credentials = credentialsFromEnv
): Publisher {
  const region = config.region ?? "auto";
  const keyFor = (name: string): string => {
    const prefix = (config.prefix ?? "").replace(/^\/+|\/+$/g, "");
    return encodeKey(prefix === "" ? name : `${prefix}/${name}`);
  };

  let connection: { client: AwsClient; bucketUrl: string } | undefined;
  const connect = () => {
    if (connection) return connection;
    const credentials = getCredentials();
    const endpoint = credentials.endpoint ?? config.endpoint;
    if (!endpoint && region === "auto") {
      throw new Error(
        'No storage endpoint. Set BANNERS_S3_ENDPOINT or banners.publish.endpoint (for R2: https://<account-id>.r2.cloudflarestorage.com), or set banners.publish.region for AWS S3 (e.g. "eu-central-1").'
      );
    }
    const client = new AwsClient({
      accessKeyId: credentials.accessKeyId,
      secretAccessKey: credentials.secretAccessKey,
      service: "s3",
      region,
      retries: 3,
    });
    const base = endpoint ?? `https://s3.${region}.amazonaws.com`;
    connection = { client, bucketUrl: joinUrl(base, encodeURIComponent(config.bucket)) };
    return connection;
  };

  return {
    urlFor: (name) => joinUrl(config.publicBaseUrl, keyFor(name)),
    async publish(file) {
      const { client, bucketUrl } = connect();
      const url = `${bucketUrl}/${keyFor(file.name)}`;

      // Skipping an identical upload keeps its cache age, and tells the caller
      // nothing changed. Any other answer just means uploading.
      const head = await client.fetch(url, { method: "HEAD" }).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        throw new Error(`Could not reach the storage endpoint: ${msg}. Check BANNERS_S3_ENDPOINT.`);
      });
      if (head.ok && head.headers.get(HASH_HEADER) === file.sha256) return { changed: false };

      const response = await client.fetch(url, {
        method: "PUT",
        body: new Uint8Array(file.body),
        headers: {
          "content-type": file.contentType,
          "cache-control": config.cacheControl ?? "public, max-age=86400",
          [HASH_HEADER]: file.sha256,
        },
      });
      if (!response.ok) {
        throw new Error(
          `Upload of ${file.name} to bucket "${config.bucket}" failed: ${refusal(response.status, await response.text())}`
        );
      }
      return { changed: true };
    },
  };
}
