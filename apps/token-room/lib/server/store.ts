import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { reportHash } from "../anchor";
import type { Brief } from "../brief";

/**
 * Node-only (fs). Used by the Next server routes, the CLI and the MCP server.
 * Reports are immutable files keyed by content hash:
 *   reports/<mint>/<YYYY-MM-DD>/<sha256>.json         the report (never overwritten)
 *   reports/<mint>/<YYYY-MM-DD>/<sha256>.anchor.json  { signature, reportHash }, written once after on-chain check
 *   reports/<mint>/<YYYY-MM-DD>/latest.json           { hash } pointer to the newest report of that day
 * Legacy layout (read-only, never rewritten): reports/<mint>/<YYYY-MM-DD>.json. Its hash is computed
 * over the JSON exactly as stored.
 */
// turbopackIgnore: reports are shipped explicitly via outputFileTracingIncludes in next.config.ts.
// REPORTS_DIR (absolute path) points the app at another store; the e2e run uses it so real reports never mix in.
export const REPORTS_DIR =
  process.env.REPORTS_DIR || join(/* turbopackIgnore: true */ process.cwd(), "reports");

export const MINT = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const HASH = /^[0-9a-f]{64}$/;
const SIGNATURE = /^[1-9A-HJ-NP-Za-km-z]{64,90}$/;

export interface Anchor {
  signature: string;
  reportHash: string;
}

export const isMint = (s: string) => MINT.test(s);
export const isDate = (s: string) => DATE.test(s);
export const isHash = (s: string) => HASH.test(s);
export const isSignature = (s: string) => SIGNATURE.test(s);

export function listMints(dir = REPORTS_DIR): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((m) => MINT.test(m));
}

function legacyPath(mint: string, date: string, dir: string): string {
  return join(dir, mint, `${date}.json`);
}

function readLegacy(mint: string, date: string, dir: string): Brief | undefined {
  const p = legacyPath(mint, date, dir);
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as Brief) : undefined;
}

export function listDates(mint: string, dir = REPORTS_DIR): string[] {
  if (!MINT.test(mint)) return [];
  const d = join(dir, mint);
  if (!existsSync(d)) return [];
  const dates = new Set<string>();
  for (const x of readdirSync(d)) {
    if (DATE.test(x) && latestHash(mint, x, dir)) dates.add(x);
    const legacy = /^(\d{4}-\d{2}-\d{2})\.json$/.exec(x)?.[1];
    if (legacy) dates.add(legacy);
  }
  return [...dates].sort().reverse();
}

/** Hash of the newest report saved for that day. */
export function latestHash(mint: string, date: string, dir = REPORTS_DIR): string | undefined {
  if (!MINT.test(mint) || !DATE.test(date)) return undefined;
  const p = join(dir, mint, date, "latest.json");
  if (!existsSync(p)) return undefined;
  const h = (JSON.parse(readFileSync(p, "utf8")) as { hash?: string }).hash;
  return h && HASH.test(h) ? h : undefined;
}

/** `hash` omitted means the day's latest report. */
export function readReport(
  mint: string,
  date: string,
  hash?: string,
  dir = REPORTS_DIR,
): Brief | undefined {
  if (!MINT.test(mint) || !DATE.test(date)) return undefined;
  const h = hash ?? latestHash(mint, date, dir);
  if (h !== undefined && !HASH.test(h)) return undefined;
  if (h) {
    const p = join(dir, mint, date, `${h}.json`);
    if (existsSync(p)) return JSON.parse(readFileSync(p, "utf8")) as Brief;
  }
  // Old layout: one file per day, no hash in the name.
  const legacy = readLegacy(mint, date, dir);
  return legacy && (!h || reportHash(legacy) === h) ? legacy : undefined;
}

/** The stored signature for exactly this report hash; ignored if its recorded hash does not match. */
export function readAnchor(
  mint: string,
  date: string,
  hash: string,
  dir = REPORTS_DIR,
): Anchor | undefined {
  if (!MINT.test(mint) || !DATE.test(date) || !HASH.test(hash)) return undefined;
  const p = join(dir, mint, date, `${hash}.anchor.json`);
  if (!existsSync(p)) return undefined;
  const a = JSON.parse(readFileSync(p, "utf8")) as Partial<Anchor>;
  return a.reportHash === hash && a.signature && SIGNATURE.test(a.signature)
    ? { signature: a.signature, reportHash: hash }
    : undefined;
}

/** Persists the signature next to its report. Write-once: an existing anchor is kept. Caller must have verified it on chain. */
export function writeAnchor(
  mint: string,
  date: string,
  hash: string,
  signature: string,
  dir = REPORTS_DIR,
): Anchor {
  if (!MINT.test(mint) || !DATE.test(date) || !HASH.test(hash) || !SIGNATURE.test(signature))
    throw new Error("Bad anchor input.");
  const existing = readAnchor(mint, date, hash, dir);
  if (existing) return existing;
  const anchor: Anchor = { signature, reportHash: hash };
  writeFileSync(
    join(dir, mint, date, `${hash}.anchor.json`),
    `${JSON.stringify(anchor, null, 2)}\n`,
    { flag: "wx" },
  );
  return anchor;
}

const UNWRITABLE = new Set(["EROFS", "EACCES", "EPERM", "ENOENT"]);

/**
 * writeAnchor, but a read-only filesystem (Vercel) is not an error: the signature then lives only in
 * the shareable verify URL. `persisted:false` says so.
 */
export function tryWriteAnchor(
  mint: string,
  date: string,
  hash: string,
  signature: string,
  dir = REPORTS_DIR,
): { anchor: Anchor; persisted: boolean } {
  try {
    return { anchor: writeAnchor(mint, date, hash, signature, dir), persisted: true };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code && UNWRITABLE.has(code))
      return { anchor: { signature, reportHash: hash }, persisted: false };
    throw err;
  }
}

/** Points latest.json at `hash` (atomic rename). The only mutable file in the store. */
export function setLatest(mint: string, date: string, hash: string, dir = REPORTS_DIR): void {
  const p = join(dir, mint, date, "latest.json");
  const tmp = `${p}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ hash })}\n`);
  renameSync(tmp, p);
}

/** Latest report date for `mint`, or the given one if it exists. */
export function resolveDate(mint: string, date?: string, dir = REPORTS_DIR): string | undefined {
  const dates = listDates(mint, dir);
  return date ? (dates.includes(date) ? date : undefined) : dates[0];
}
