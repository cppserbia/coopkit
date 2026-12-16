import type { Fields } from "../fields.js";
import type { TemplateSource } from "../templates.js";

/** How one field is laid out in a template. Every setting is optional. */
export interface SlotConfig {
  /**
   * Text to show, with `{field}` placeholders and `[optional parts]` that vanish
   * when a field inside them is empty. Default: `{<slot name>}`.
   */
  text?: string;
  /**
   * Ids of the template's text elements, one per line. Default: the element
   * named after the slot, or `<slot>_1`, `<slot>_2`, and so on.
   */
  ids?: string[];
  /** Id of the element whose width the text must fit. `{id}` is the text's id. Default `{id}_box`. */
  box?: string;
  /**
   * `shrink` (default) keeps the template's font size and only reduces it when
   * the text is too wide. `fill` also enlarges it to use the whole box.
   */
  fit?: "shrink" | "fill";
  /** Upper limit for `fill`, in the template's own units. */
  maxFontSize?: number;
  /** Break lines after this many characters, instead of by measured width. */
  wrapAt?: number;
  /** `name` puts the last word on the second line, for first name / surname layouts. */
  split?: "words" | "name";
}

export interface FormatConfig {
  /** Template file name, relative to the templates folder. Its extension picks the renderer. */
  template: string;
  width: number;
  height: number;
  /** Added to the file name. Default: nothing for the primary format, `-<name>` for the rest. */
  suffix?: string;
  /** Id of the element that marks the area to export. Default: the whole drawing. */
  artboard?: string;
  slots?: Record<string, SlotConfig>;
}

export interface RenderInput {
  /** Key of the format in the config, for messages. */
  name: string;
  format: FormatConfig;
  /** Shared slots with the format's own merged over them. */
  slots: Record<string, SlotConfig>;
  fields: Fields;
  /** Image fields as local files, e.g. `avatar`. */
  images: Record<string, string>;
  templates: TemplateSource;
  fonts: string[];
  log: (message: string) => void;
}

/**
 * Turns one template into pixels. Implementations return a PNG at exactly
 * `format.width` x `format.height`; JPEG encoding and publishing are shared, so
 * a new template language only has to implement this.
 */
export interface BannerRenderer {
  render(input: RenderInput): Promise<Buffer>;
}
