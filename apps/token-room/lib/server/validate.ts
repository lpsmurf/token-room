import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { reportHash } from "../anchor";
import { type Brief, SECTION_TITLES } from "../brief";
import { renderNarrative, ungroundedNumbers } from "../grounding";
import { unapprovedSentences, unsupportedSentences } from "../templates";
import { isDate, isHash, isMint, isSignature } from "./store";

/**
 * Node-only. Checks every saved report before it can be committed (daily-brief workflow) and is also
 * what `saveReport` uses to refuse a non-finite figure. Nothing here repairs a report: it only says
 * what is wrong.
 */

const UNAVAILABLE = "Not available in this run.";
const iso = z.string().refine((s) => !Number.isNaN(Date.parse(s)), "not an ISO timestamp");
const callRef = z.object({
  callId: z.string().min(1),
  source: z.enum(["coingecko", "jupiter", "solana-rpc", "superteam", "cryptorefills"]),
  endpoint: z.string().min(1),
  asOf: iso,
});
const figureSchema = z.object({
  kind: z.literal("figure"),
  // z.number() rejects NaN and Infinity; JSON null (what Infinity serializes to) is not a number either.
  value: z.union([z.number().finite(), z.string()]),
  unit: z.string(),
  sources: z.array(callRef).min(1, "figure has no source refs"),
  asOf: iso,
  stale: z.boolean(),
});
const briefFigure = z.object({
  label: z.string(),
  format: z.enum(["usd", "pct", "count", "ratio", "text"]),
  figure: figureSchema,
  change: z.boolean().optional(),
});
const missingSchema = z.object({
  kind: z.literal("missing"),
  reason: z.enum([
    "no_price",
    "no_market",
    "upstream_error",
    "not_supported",
    "stale",
    "not_implemented",
  ]),
  detail: z.string().optional(),
  sources: z.array(callRef),
});
const section = z.object({
  id: z.enum(["price", "liquidity", "holders", "authorities", "trading"]),
  title: z.string(),
  status: z.enum(["ok", "unavailable"]),
  reason: z.string().optional(),
  figureIds: z.array(z.string()),
  summary: z.string(),
  watch: z.string().optional(),
  summaryTemplate: z.string().optional(),
  watchTemplate: z.string().optional(),
});
export const briefSchema = z.object({
  version: z.literal(1),
  mint: z.string().refine(isMint, "not a mint address"),
  name: z.string().optional(),
  symbol: z.string().optional(),
  asOf: iso,
  sections: z.array(section),
  figures: z.record(z.string(), briefFigure),
  missingFigures: z
    .record(z.string(), z.object({ label: z.string(), missing: missingSchema }))
    .optional(),
  narrativeTemplate: z.string(),
  narrative: z.string(),
  attribution: z.object({
    text: z.string().min(1),
    links: z.object({ coingecko: z.string(), geckoterminal: z.string() }),
  }),
  narrativeSource: z.enum(["template", "model"]),
  callLog: z.array(z.object({ id: z.string() }).passthrough()),
});

/** Problems with one parsed report, ignoring where it is stored. Empty means it passes. */
export function checkBrief(raw: unknown): string[] {
  const parsed = briefSchema.safeParse(raw);
  if (!parsed.success)
    return parsed.error.issues.map((i) => `schema: ${i.path.join(".") || "(root)"}: ${i.message}`);
  const brief = parsed.data as unknown as Brief;
  const problems: string[] = [];
  const logged = new Set(brief.callLog.map((c) => c.id));
  for (const [id, f] of Object.entries(brief.figures)) {
    const v = f.figure.value;
    if ((f.format === "text") !== (typeof v === "string"))
      problems.push(`figure ${id}: value ${JSON.stringify(v)} does not fit format ${f.format}`);
    const s = f.figure.sources;
    // Every figure is read from CoinGecko, except values read straight from the chain (authorities).
    if (!s.some((r) => r.source === "coingecko") && !s.every((r) => r.source === "solana-rpc"))
      problems.push(`figure ${id}: no CoinGecko source ref`);
    for (const r of s)
      if (!logged.has(r.callId))
        problems.push(`figure ${id}: source ${r.callId} is not in the call log`);
    if (brief.missingFigures && Object.hasOwn(brief.missingFigures, id))
      problems.push(`figure ${id}: also listed as missing`);
  }
  for (const s of brief.sections)
    for (const id of s.figureIds)
      if (!Object.hasOwn(brief.figures, id))
        problems.push(`section ${s.id}: figure ${id} does not exist`);
  for (const s of brief.sections) {
    if (!Object.hasOwn(SECTION_TITLES, s.id)) problems.push(`section ${s.id}: unknown section id`);
    else if (s.title !== SECTION_TITLES[s.id])
      problems.push(
        `section ${s.id}: title ${JSON.stringify(s.title)} is not the canonical title ${JSON.stringify(SECTION_TITLES[s.id])}`,
      );
    if (s.status === "unavailable") {
      if (s.summary !== UNAVAILABLE || s.watch !== undefined || s.summaryTemplate !== undefined)
        problems.push(`section ${s.id}: unavailable section carries prose`);
      continue;
    }
    for (const [field, text, template] of [
      ["summary", s.summary, s.summaryTemplate],
      ["watch", s.watch, s.watchTemplate],
    ] as const) {
      if (template === undefined && text === undefined) continue;
      if (template === undefined || text === undefined) {
        problems.push(`section ${s.id}: ${field} and its template must both be present`);
        continue;
      }
      const loose = ungroundedNumbers(template, brief.figures);
      const off = unapprovedSentences(template);
      if (loose.length > 0)
        problems.push(
          `section ${s.id}: ${field} is not grounded: ${[...new Set(loose)].slice(0, 5).join(", ")}`,
        );
      // Reported on its own too: the closed sentence set is the real gate, grounding the extra layer.
      if (off.length > 0)
        problems.push(
          `section ${s.id}: ${field} template is not an approved sentence: ${JSON.stringify(off[0])}`,
        );
      const contradicted = unsupportedSentences(template, brief.figures);
      if (contradicted.length > 0)
        problems.push(
          `section ${s.id}: ${field} states something its figures do not support: ${JSON.stringify(contradicted[0])}`,
        );
      if (
        loose.length === 0 &&
        off.length === 0 &&
        renderNarrative(template, brief.figures) !== text
      )
        problems.push(
          `section ${s.id}: ${field} does not match its template rendered from the figures`,
        );
    }
  }
  const bad = ungroundedNumbers(brief.narrativeTemplate, brief.figures);
  if (bad.length > 0)
    problems.push(`narrative is not grounded: ${[...new Set(bad)].slice(0, 5).join(", ")}`);
  const offNarrative = unapprovedSentences(brief.narrativeTemplate);
  if (offNarrative.length > 0)
    problems.push(`narrative is not an approved sentence: ${JSON.stringify(offNarrative[0])}`);
  const contradictedNarrative = unsupportedSentences(brief.narrativeTemplate, brief.figures);
  if (contradictedNarrative.length > 0)
    problems.push(
      `narrative states something its figures do not support: ${JSON.stringify(contradictedNarrative[0])}`,
    );
  if (
    bad.length === 0 &&
    offNarrative.length === 0 &&
    renderNarrative(brief.narrativeTemplate, brief.figures) !== brief.narrative
  )
    problems.push("narrative does not match its template rendered from the figures");
  return problems;
}

/** The first non-finite figure value in a brief, for the writer to refuse. */
export function nonFiniteFigure(brief: Brief): string | undefined {
  return Object.entries(brief.figures).find(
    ([, f]) => typeof f.figure.value === "number" && !Number.isFinite(f.figure.value),
  )?.[0];
}

function readJson(path: string): { ok: true; value: unknown } | { ok: false; error: string } {
  try {
    return { ok: true, value: JSON.parse(readFileSync(path, "utf8")) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export interface ValidationResult {
  reports: number;
  problems: string[];
}

/**
 * Validates the whole store: every report parses and matches the schema, has finite sourced
 * figures, a grounded narrative and the hash in its file name; every latest.json and anchor points
 * at a report that exists. Legacy single-file reports get the content checks (their hash is not in
 * their name).
 */
export function validateReports(dir: string): ValidationResult {
  const problems: string[] = [];
  let reports = 0;
  const rel = (p: string) => p.slice(dir.length + 1);
  const content = (path: string, mint: string, date: string, hash?: string): void => {
    reports++;
    const j = readJson(path);
    if (!j.ok) {
      problems.push(`${rel(path)}: malformed JSON (${j.error})`);
      return;
    }
    for (const p of checkBrief(j.value)) problems.push(`${rel(path)}: ${p}`);
    const b = j.value as Partial<Brief> | null;
    if (!b || typeof b !== "object" || typeof b.asOf !== "string") return;
    if (b.mint !== mint) problems.push(`${rel(path)}: mint ${String(b.mint)} is not in its folder`);
    if (b.asOf.slice(0, 10) !== date) problems.push(`${rel(path)}: asOf is not ${date}`);
    if (hash && reportHash(b as Brief) !== hash)
      problems.push(`${rel(path)}: stored hash does not match the recomputed hash`);
  };

  if (!existsSync(dir)) return { reports, problems: [`reports directory not found: ${dir}`] };
  for (const mint of readdirSync(dir).filter(isMint)) {
    for (const entry of readdirSync(join(dir, mint))) {
      const legacy = /^(\d{4}-\d{2}-\d{2})\.json$/.exec(entry)?.[1];
      if (legacy) {
        content(join(dir, mint, entry), mint, legacy);
        continue;
      }
      if (!isDate(entry)) continue;
      const dayDir = join(dir, mint, entry);
      const files = readdirSync(dayDir);
      const hashes = new Set<string>();
      for (const f of files) {
        const h = /^([0-9a-f]{64})\.json$/.exec(f)?.[1];
        if (h) {
          hashes.add(h);
          content(join(dayDir, f), mint, entry, h);
        }
        const a = /^([0-9a-f]{64})\.anchor\.json$/.exec(f)?.[1];
        if (a) {
          const j = readJson(join(dayDir, f));
          const v = j.ok ? (j.value as { signature?: string; reportHash?: string }) : undefined;
          if (!v || v.reportHash !== a || !v.signature || !isSignature(v.signature))
            problems.push(`${rel(join(dayDir, f))}: malformed anchor`);
        }
      }
      if (hashes.size === 0) continue;
      const latest = join(dayDir, "latest.json");
      if (!existsSync(latest)) {
        problems.push(`${rel(latest)}: missing latest pointer`);
        continue;
      }
      const j = readJson(latest);
      const h = j.ok ? (j.value as { hash?: unknown } | null)?.hash : undefined;
      if (typeof h !== "string" || !isHash(h))
        problems.push(`${rel(latest)}: malformed latest pointer`);
      else if (!hashes.has(h)) problems.push(`${rel(latest)}: points at missing report ${h}`);
    }
  }
  return { reports, problems };
}
