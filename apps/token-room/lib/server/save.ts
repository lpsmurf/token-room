import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { reportHash } from "../anchor";
import type { Brief } from "../brief";
import { MINT, REPORTS_DIR, setLatest } from "./store";
import { nonFiniteFigure } from "./validate";

// Write side of the report store: CLI and MCP only, kept out of the Next server bundle.
/**
 * Writes `brief` as reports/<mint>/<date of asOf>/<hash>.json and returns the path. Never overwrites
 * a report file: an identical report is already there, a changed one gets its own hash. latest.json
 * for the day then points at this report.
 */
export function saveReport(brief: Brief, dir = REPORTS_DIR): string {
  if (!MINT.test(brief.mint)) throw new Error("Not a mint address.");
  const bad = nonFiniteFigure(brief);
  if (bad) throw new Error(`Refusing to save: figure ${bad} is not a finite number.`);
  const date = brief.asOf.slice(0, 10);
  const hash = reportHash(brief);
  const dayDir = join(dir, brief.mint, date);
  mkdirSync(dayDir, { recursive: true });
  const p = join(dayDir, `${hash}.json`);
  if (!existsSync(p)) writeFileSync(p, `${JSON.stringify(brief, null, 2)}\n`, { flag: "wx" });
  setLatest(brief.mint, date, hash, dir);
  return p;
}
