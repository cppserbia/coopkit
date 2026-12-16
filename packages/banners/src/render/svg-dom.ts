import { DOMParser } from "linkedom";

/** The slice of the DOM this package uses. linkedom's own types are incomplete. */
export interface SvgElement {
  readonly tagName: string;
  readonly parentNode: SvgElement | null;
  readonly childNodes: ArrayLike<SvgElement>;
  textContent: string;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  querySelector(selector: string): SvgElement | null;
  querySelectorAll(selector: string): ArrayLike<SvgElement>;
  cloneNode(deep: boolean): SvgElement;
  toString(): string;
}

export interface SvgDocument {
  readonly documentElement: SvgElement;
  getElementById(id: string): SvgElement | null;
  querySelectorAll(selector: string): ArrayLike<SvgElement>;
  toString(): string;
}

export function parseSvg(text: string): SvgDocument {
  const doc = new DOMParser().parseFromString(text, "image/svg+xml") as unknown as SvgDocument;
  if (doc.documentElement?.tagName?.toLowerCase() !== "svg") {
    throw new Error("The template is not an SVG document.");
  }
  return doc;
}

export function isElement(node: SvgElement | null): node is SvgElement {
  return node !== null && typeof node.getAttribute === "function";
}

export function ancestors(el: SvgElement): SvgElement[] {
  const chain: SvgElement[] = [];
  for (let p = el.parentNode; isElement(p); p = p.parentNode) chain.push(p);
  return chain;
}

/** Read a property from the `style` attribute, then from the presentation attribute. */
export function getStyle(el: SvgElement, property: string): string | undefined {
  const style = el.getAttribute("style") ?? "";
  for (const declaration of style.split(";")) {
    const colon = declaration.indexOf(":");
    if (colon !== -1 && declaration.slice(0, colon).trim() === property) {
      return declaration.slice(colon + 1).trim();
    }
  }
  return el.getAttribute(property) ?? undefined;
}

/** Set a property in the `style` attribute, where it wins over any presentation attribute. */
export function setStyle(el: SvgElement, property: string, value: string): void {
  const kept = (el.getAttribute("style") ?? "")
    .split(";")
    .filter((d) => d.trim() !== "" && d.slice(0, d.indexOf(":")).trim() !== property);
  el.setAttribute("style", [...kept, `${property}:${value}`].join(";"));
}

/** The element's own value, or the nearest ancestor's. */
export function inheritedStyle(el: SvgElement, property: string): string | undefined {
  for (const node of [el, ...ancestors(el)]) {
    const value = getStyle(node, property);
    if (value !== undefined && value !== "inherit") return value;
  }
  return undefined;
}

export function isHidden(el: SvgElement): boolean {
  return [el, ...ancestors(el)].some((node) => getStyle(node, "display") === "none");
}

/**
 * The element that carries a text slot's visible characters. Editors such as
 * Inkscape wrap them in a `<tspan>` with its own style, which beats the
 * `<text>` element's.
 */
export function textCarrier(text: SvgElement): SvgElement {
  return text.querySelector("tspan") ?? text;
}

export function setText(text: SvgElement, value: string): void {
  textCarrier(text).textContent = value;
}

export function getFontSize(text: SvgElement): number | undefined {
  const size = Number.parseFloat(inheritedStyle(textCarrier(text), "font-size") ?? "");
  return Number.isFinite(size) && size > 0 ? size : undefined;
}

export function setFontSize(text: SvgElement, size: number): void {
  const value = `${Number(size.toFixed(3))}px`;
  setStyle(text, "font-size", value);
  const carrier = textCarrier(text);
  if (carrier !== text) setStyle(carrier, "font-size", value);
}

export function getHref(image: SvgElement): string {
  return image.getAttribute("xlink:href") ?? image.getAttribute("href") ?? "";
}

export function setHref(image: SvgElement, href: string): void {
  const hasLegacy = image.getAttribute("xlink:href") !== null;
  image.setAttribute(hasLegacy ? "xlink:href" : "href", href);
}
