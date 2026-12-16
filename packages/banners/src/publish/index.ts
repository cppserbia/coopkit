import { repoPublisher } from "./repo.js";
import { type S3Credentials, s3Publisher } from "./s3.js";
import type { PublishConfig, Publisher } from "./types.js";

export function publisherFor(
  config: PublishConfig,
  baseDir: string,
  credentials?: S3Credentials
): Publisher {
  return config.to === "repo"
    ? repoPublisher(config, baseDir)
    : s3Publisher(config, credentials ? () => credentials : undefined);
}
