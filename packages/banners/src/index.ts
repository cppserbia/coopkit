export { createBanners, createBannersFromFile } from "./create-banners.js";
export type {
  Banner,
  CreateBannersFromFileOptions,
  CreateBannersFromFileResult,
  CreateBannersOptions,
  CreateBannersResult,
  Extractor,
  ExtractorInput,
} from "./create-banners.js";

export { DEFAULT_CONFIG_FILENAME, loadBannersConfig } from "./config.js";
export type { BannersConfig, LoadedBannersConfig } from "./config.js";

export { dateFields, defaultFields, resolveFields } from "./fields.js";
export type { FieldSource, FieldValue, Fields } from "./fields.js";

export { setFrontmatterKeys } from "./frontmatter-edit.js";

export { initTemplates } from "./init.js";
export type { InitOptions } from "./init.js";

export type {
  BannerFile,
  PublishConfig,
  PublishedFile,
  Publisher,
  RepoPublishConfig,
  S3PublishConfig,
} from "./publish/types.js";
export type { S3Credentials } from "./publish/s3.js";

export type { BannerRenderer, FormatConfig, RenderInput, SlotConfig } from "./render/renderer.js";
export type { TemplatesConfig, TemplatesManifest } from "./templates.js";
