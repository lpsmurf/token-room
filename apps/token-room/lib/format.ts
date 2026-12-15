export type Format = "usd" | "pct" | "count" | "ratio" | "text";

/** One formatter for display and for the grounding check, so both see the same strings. */
export function fmt(value: number | string, format: Format): string {
  if (typeof value === "string" || format === "text") return String(value);
  switch (format) {
    case "usd":
      return usd(value);
    case "pct":
      return `${value.toFixed(1)}%`;
    case "count":
      return Math.round(value).toLocaleString("en-US");
    case "ratio":
      return `${value.toFixed(2)}x`;
  }
}

function usd(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  if (a >= 1e3) return `$${(v / 1e3).toFixed(1)}K`;
  if (a >= 1) return `$${v.toFixed(2)}`;
  return `$${v.toPrecision(3)}`;
}
