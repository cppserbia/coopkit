/** Commit banners to the repository. The caller (or the workflow) does the commit itself. */
export interface RepoPublishConfig {
  to: "repo";
  /** Folder for the images, relative to the config file. */
  dir: string;
  /** The URL that folder is served at, e.g. `https://example.org/assets/banners`. */
  publicBaseUrl: string;
}

/** Upload banners to S3-compatible storage: Cloudflare R2, AWS S3, Backblaze B2, MinIO. */
export interface S3PublishConfig {
  to: "s3";
  bucket: string;
  /** The URL the bucket is served at, without `prefix`. */
  publicBaseUrl: string;
  /** Put in front of every file name, e.g. `events/`. */
  prefix?: string;
  /** Region to sign for. Default `auto`, which is what R2 expects. */
  region?: string;
  /** API endpoint. `BANNERS_S3_ENDPOINT` wins; the default is AWS in `region`. */
  endpoint?: string;
  /** Default `public, max-age=86400`. */
  cacheControl?: string;
}

export type PublishConfig = RepoPublishConfig | S3PublishConfig;

export interface BannerFile {
  /** File name, e.g. `2026-05-09-my-event-story.jpg`. */
  name: string;
  body: Buffer;
  contentType: string;
  sha256: string;
}

export interface PublishedFile {
  /** False when the destination already had exactly this file. */
  changed: boolean;
  /** Where the file was written, for destinations inside the repo. */
  path?: string;
}

export interface Publisher {
  /** The public URL a file will have. Known before publishing. */
  urlFor(name: string): string;
  publish(file: BannerFile): Promise<PublishedFile>;
}

/** Join URL parts with exactly one slash between them. */
export function joinUrl(base: string, ...parts: string[]): string {
  const tail = parts.map((p) => p.replace(/^\/+|\/+$/g, "")).filter((p) => p !== "");
  return [base.replace(/\/+$/, ""), ...tail].join("/");
}
