# @coopkit/banners

> Draw the template once. Every event gets its banner in every size.

Library + CLI that fills your SVG templates from an event's frontmatter, renders them, and publishes the images to your repo or to S3-compatible storage. Part of the [coopkit](https://github.com/cppserbia/coopkit) toolkit.

- **Your design.** Templates are plain SVG files you draw in Inkscape, Figma, Illustrator or by hand.
- **Same image everywhere.** No browser and no Inkscape at render time, and system fonts are never used. A laptop and CI produce the same file.
- **Mistakes stop the run.** A missing font, image or text element is an error, and so is an emoji your font doesn't have. You never get a banner with a hole in it.

## Quick start

```bash
bunx coopkit-banners init --name "Your Community" --accent "#38bdf8" --logo logo.svg
```

This creates `banner-templates/` with five sizes and prints a config block. Paste it into `coopkit.config.json` and fill in [`publish`](#where-banners-go):

```json
{
  "banners": {
    "templates": { "dir": "banner-templates" },
    "formats": {
      "wide": { "template": "wide.svg", "width": 1920, "height": 1080 },
      "story": { "template": "story.svg", "width": 1080, "height": 1920 }
    },
    "publish": {
      "to": "repo",
      "dir": "assets/banners",
      "publicBaseUrl": "https://example.org/assets/banners"
    }
  }
}
```

Look at the result before anything is published, then run it for real:

```bash
bunx coopkit-banners create events/2026-05-09-my-event.md --dry-run   # writes to banners-preview/
bunx coopkit-banners create events/2026-05-09-my-event.md
```

The second command publishes the images and adds three lines to the event file. The rest of the file stays exactly as it was:

```yaml
imageUrl: "https://example.org/assets/banners/2026-05-09-my-event.jpg"
imageWidth: 1920
imageHeight: 1080
```

To run it on every pull request that adds an event, use the [`_event-banners.yml`](../../workflows/README.md#_event-bannersyml--banners-for-new-events) workflow.

> Works under **Bun 1.3+** and **Node 20.12+**. A TypeScript [extractor](#fields-that-need-code) needs Bun.

## Sizes

The starter set covers these. Remove the ones you don't use from `formats`.

| Format | Size | For |
|---|---|---|
| `wide` | 1920×1080 (16:9) | Meetup, LinkedIn events, X, YouTube |
| `link` | 1200×630 (1.91:1) | Link previews (`og:image`), Facebook events |
| `square` | 1080×1080 (1:1) | Luma |
| `feed` | 1080×1350 (4:5) | Instagram and Threads feed |
| `story` | 1080×1920 (9:16) | Instagram and Facebook stories |

Instagram's API accepts feed images between 4:5 and 1.91:1, and only as JPEG. A 3:4 image is too tall for it.

Every image is a JPEG named after the event file. The `primary` format (the first one, unless you set it) gets the plain name, and the others get `-<format>`, or the `suffix` you choose.

## Templates

coopkit finds things in a template by their `id`. In Inkscape, set it under *Object → Object Properties*.

| `id` | What happens |
|---|---|
| `title`, `speaker`, `date`, `time`, `venue` | The text is replaced. Only `title` is required. |
| `title_1`, `title_2`, … | The text is broken over these lines. Unused ones are cleared. |
| `title_box`, `title_1_box` | A rectangle that marks how wide the text may be. Text that is too wide shrinks to fit. Never drawn. |
| `avatar` | On an `<image>`: replaced with the speaker's photo. Add `preserveAspectRatio="xMidYMid slice"` to crop the photo to the frame. |
| `avatar_group`, `venue_group`, … | Hidden when that field is empty, so an icon doesn't stand next to nothing. |

Keep text as text; don't convert it to paths. In Figma, that means exporting with "Include id attribute" on and "Outline text" off. Figma also exports pictures as pattern fills, so add the avatar's `<image>` to the file by hand. Put the fonts (`.ttf` or `.otf`) and linked images in the templates folder, or list fonts elsewhere under `fonts`.

### Slots

`slots` changes how a field is laid out, for all formats or for one:

```json
{
  "slots": {
    "date": { "text": "{weekday}, {day}. {month}. {year}.[ @ {venue}]" }
  },
  "formats": {
    "story": {
      "template": "story.svg",
      "width": 1080,
      "height": 1920,
      "slots": { "speaker": { "split": "name" } }
    }
  }
}
```

| Key | Purpose |
|---|---|
| `text` | The text to show. `{field}` is replaced, and a `[part in brackets]` disappears when a field in it is empty. |
| `ids` | The text elements to fill, if they don't follow the naming above. |
| `box` | The `id` of the guide box. `{id}` stands for the text's own `id`. Default `{id}_box`. A box you name here is not hidden for you. |
| `fit` | `shrink` (default) only makes text smaller. `fill` also enlarges it to use the whole box. |
| `maxFontSize` | Upper limit for `fill`. |
| `wrapAt` | Break lines after this many characters, instead of by measured width. |
| `split` | `name` puts the last word on the second line. |

You can add slots of your own: any field works, as long as the template has a text element for it.

### Templates you already have

You don't have to rename anything in an existing file. Point `ids` and `box` at what is there, and set `artboard` on a format to the `id` of the element that marks the area to export, if that isn't the whole page.

Templates too large for the repo can stay online. List them in a manifest; downloads are checked against the hash and cached:

```json
{ "templates": { "manifest": "banners.manifest.json" } }
```

```json
{
  "version": 1,
  "publicBaseUrl": "https://images.example.org/banner-templates/v1/",
  "files": [{ "name": "wide.svg", "sha256": "…" }]
}
```

### HTML templates

Planned, not supported yet. The renderer is chosen by the template's extension, so `.html` files can be added later without changing the rest of your config.

## Fields

By default a banner uses `title`, the event's first venue, and its date. Map your own frontmatter with `fields`:

```json
{
  "fields": {
    "title": ["banner_title", "title"],
    "speaker": "speaker.name",
    "avatar": { "file": "presenters/{presenter}.*" }
  }
}
```

- A list means "the first one that has a value".
- `{"file": …}` finds an image in the repo. `{presenter}` comes from the frontmatter, and `.*` matches any image extension. `avatar` can also be a path or a URL.
- A field you map never falls back to the default. If `banner_venue` is empty, the venue is empty.
- A YAML list as the title sets the line breaks yourself.

The date gives you `date`, `weekday`, `weekdayShort`, `day`, `month`, `monthName`, `monthShort`, `year`, `time`, `hour`, `minute` and `timezoneName`. Set `locale` (e.g. `sr-Latn`) to translate the names.

> **`timezone`** works as it does for [`@coopkit/meetup`](../meetup/README.md#timezones--read-this-if-your-dates-are-utc). Set it if your dates are true UTC. Leave it out if `18:00Z` in your files really means 18:00 local time.

### Fields that need code

Set `extractor` to a module with a default export. What it returns wins over `fields`:

```ts
// scripts/banner-fields.ts
export default ({ event, frontmatter, body, file }) => ({
  speaker: lookUpSpeaker(frontmatter.speaker_id).name,
});
```

The workflow doesn't install your repo's packages, so import only your own files and built-in modules.

## Where banners go

There is no default; you choose one.

**In the repo.** The images are written to `dir` and committed with the event file.

```json
{ "publish": { "to": "repo", "dir": "assets/banners", "publicBaseUrl": "https://example.org/assets/banners" } }
```

Nothing to set up, but the URL only works once the pull request is merged and the site is deployed. If you also use the Meetup workflow, create the draft after that, because Meetup needs to download the image. Images stay in git history: at about 150 KB each, five sizes for 50 events add roughly 40 MB a year.

**S3-compatible storage**, such as Cloudflare R2, AWS S3, Backblaze B2 or MinIO. The URL works right away.

```json
{
  "publish": {
    "to": "s3",
    "bucket": "my-images",
    "prefix": "events/",
    "publicBaseUrl": "https://images.example.org"
  }
}
```

| Variable | Purpose |
|---|---|
| `BANNERS_S3_ACCESS_KEY_ID` | Access key ID |
| `BANNERS_S3_SECRET_ACCESS_KEY` | Secret access key |
| `BANNERS_S3_ENDPOINT` | API endpoint, e.g. `https://<account-id>.r2.cloudflarestorage.com`. Can also be `publish.endpoint`. Not needed for AWS. |

The variables are read from the environment or `.env`. For AWS, set `publish.region`. `publish.cacheControl` defaults to one day: a regenerated banner keeps its URL, so caches may show the old one until then.

## When a banner is made again

Running `create` again is safe. It renders the event, and publishes only what changed. It leaves an event alone when:

- `custom_banner: true` is set. Use it for a banner you made yourself.
- `imageUrl` points somewhere coopkit doesn't publish to. `--force` replaces it.

To fill in older events:

```bash
bunx coopkit-banners create events/*.md --only-missing --since 2026-01-01
```

## Config reference

| Key | Required | Purpose |
|---|---|---|
| `templates` | yes | `{"dir": …}` or `{"manifest": …}`. |
| `formats` | yes | The images to make: `template`, `width`, `height`, and optionally `suffix`, `artboard`, `slots`. |
| `publish` | yes | [Where banners go](#where-banners-go). |
| `primary` | no | The format `imageUrl` points at. Default: the first one. |
| `fonts` | no | Extra font files or folders. |
| `slots`, `fields`, `extractor` | no | See above. |
| `locale`, `timezone` | no | How dates are printed. Default `en-US`, and the UTC clock reading. |
| `writeback` | no | Frontmatter keys to fill in, e.g. `{"imageUrl": "wide.url", "storyUrl": "story.url"}`. |
| `jpegQuality` | no | 1–100. Default 85. |

Paths are relative to the config file.

## Events that aren't Markdown files

Pipe a [`NormalizedEvent`](../core/README.md) as JSON. The URLs are printed to stdout:

```bash
my-extractor | bunx coopkit-banners create-from-json
```

Add a `fields` object to the JSON to set banner fields directly. Or use the library:

```ts
import { createBanners, loadBannersConfig } from "@coopkit/banners";

await createBanners({
  event,
  config: loadBannersConfig(),
  onPublished: ({ banners }) => save(event.id, banners.wide.url),
});
```

## License

MIT. The starter set includes [IBM Plex Sans](https://github.com/IBM/plex), under the SIL Open Font License 1.1.
