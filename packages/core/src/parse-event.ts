import type { NormalizedEvent } from "./normalized-event.js";

/**
 * Parse a `NormalizedEvent` from JSON, where `date` is necessarily a string.
 * This is the input side for adopters whose extractor is not written in
 * JavaScript: anything that can print JSON can feed coopkit's CLIs.
 *
 * Unknown keys are kept, so a package can read its own extras from the result.
 */
export function parseNormalizedEvent(json: string): NormalizedEvent {
  const obj = JSON.parse(json) as Partial<NormalizedEvent> & { date?: string | Date };
  if (!obj.id || typeof obj.id !== "string") {
    throw new Error("JSON input is missing required `id` field (string).");
  }
  if (!obj.title || typeof obj.title !== "string") {
    throw new Error("JSON input is missing required `title` field (string).");
  }
  if (!obj.date) {
    throw new Error("JSON input is missing required `date` field (ISO string or Date).");
  }
  const date = obj.date instanceof Date ? obj.date : new Date(obj.date);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`JSON input has invalid \`date\`: ${String(obj.date)}`);
  }
  return { ...obj, date } as NormalizedEvent;
}
