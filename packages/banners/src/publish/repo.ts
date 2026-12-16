import fs from "node:fs";
import path from "node:path";
import { type Publisher, type RepoPublishConfig, joinUrl } from "./types.js";

/** Write banners into the working tree, ready to be committed. */
export function repoPublisher(config: RepoPublishConfig, baseDir: string): Publisher {
  const dir = path.resolve(baseDir, config.dir);
  return {
    urlFor: (name) => joinUrl(config.publicBaseUrl, encodeURIComponent(name)),
    async publish(file) {
      const dest = path.join(dir, file.name);
      if (fs.existsSync(dest) && fs.readFileSync(dest).equals(file.body)) {
        return { changed: false, path: dest };
      }
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(dest, file.body);
      return { changed: true, path: dest };
    },
  };
}
