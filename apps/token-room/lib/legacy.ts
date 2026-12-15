import { ATTRIBUTION, type Attribution } from "./attribution";
import type { Brief } from "./brief";

/** What to render for a stored report. Reports saved before narrativeTemplate/attribution existed still show. */
export function viewOf(brief: Brief): {
  legacy: boolean;
  template: string | undefined;
  narrative: string;
  attribution: Attribution;
} {
  const b = brief as Partial<Brief>;
  return {
    legacy: typeof b.narrativeTemplate !== "string",
    template: b.narrativeTemplate,
    narrative: b.narrative ?? "",
    attribution: b.attribution ?? ATTRIBUTION,
  };
}
