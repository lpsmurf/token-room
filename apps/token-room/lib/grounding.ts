import type { BriefFigure } from "./brief";
import { fmt } from "./format";

/**
 * Prose never carries numbers. It references a figure as {{fig:<id>}} and code renders the value
 * and unit from the figure table (FR-002). A change is {{chg:<id>}}: code renders direction and
 * size from the figure's own value ("rose 12.4%", "fell 3.1%", "was flat"), so prose never states
 * magnitude or direction itself. The check rejects every other numeric token.
 */
const PLACEHOLDER = /\{\{(fig|chg):([A-Za-z0-9_]+)\}\}/g;

/**
 * Closed vocabulary for narrative prose outside {{fig:}} / {{chg:}} placeholders. Movement is not
 * "blocked", it is simply not speakable: any word outside this set is rejected, so a word nobody
 * thought to list ("skyrocketed", "went parabolic") cannot pass. It holds the words of the shipped
 * brief templates plus neutral function and domain nouns, and no direction or movement word.
 * Matching is lowercase, with a plural or third-person "s" / "es" / "ies" stripped.
 */
export const LEXICON: ReadonlySet<string> = new Set(
  `a an the and or but nor of in on at by for from to with within without across between over per as
  is are was were be been being has have had it its this that these those there their they them
  we you your no not none nothing all both most some any only each every which who whom what when
  while if once so also than then too very about into onto against among through under
  will would can could may might should must do does did cannot together
  price prices change gap gaps pool pools holder holders holds hold held wallet wallets
  liquidity volume supply share top token tokens trade trades traded trading market
  deep deeper deepest thin wide single largest large latest recent last day daily month minute minutes
  count counts history figure figures table number numbers sourced source sources
  brief watch unusual today run available unavailable still set remaining renounced fixed
  mint freeze frozen authority authorities account accounts investors investor ask
  majority sits bought sold came repeated equal size sizes pattern seen indicate indicates wash
  check before drawing conclusions arbitrage involved enough compare see
  differ differs range ranges detail details listed below
  fully diluted value dex venue venues chain
  view show shown reads read report data coingecko geckoterminal`.split(/\s+/),
);

/** Number, magnitude, currency and unit words (singular; plurals are matched by stripping s/es). */
const WORDS = new Set([
  "zero",
  "nil",
  "nought",
  "naught",
  "zilch",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "dozen",
  "gross",
  "myriad",
  "lakh",
  "crore",
  "score",
  "couple",
  "pair",
  "hundred",
  "thousand",
  "million",
  "billion",
  "trillion",
  "digit",
  "half",
  "halve",
  "halved",
  "halving",
  "quarter",
  "third",
  "twice",
  "thrice",
  "double",
  "doubled",
  "doubling",
  "triple",
  "tripled",
  "tripling",
  "quadruple",
  "quadrupled",
  "quintuple",
  "sextuple",
  "septuple",
  "octuple",
  "nonuple",
  "decuple",
  "centuple",
  "percent",
  "percentage",
  "pct",
  "bps",
  "dollar",
  "usd",
  "euro",
  "eur",
  "cent",
  "k",
  "m",
  "mm",
  "b",
  "bn",
  "t",
  "x",
  // Ordinals are numeric claims too ("second-largest").
  "first",
  "second",
  "fourth",
  "fifth",
  "sixth",
  "seventh",
  "eighth",
  "ninth",
  "tenth",
  "eleventh",
  "twelfth",
]);
// teens and -ty words, their ordinals, and -teenth/-tieth/-hundredth style endings
const MORPHOLOGY =
  /^(?:\w*teen(?:th)?|(?:twent|thirt|fort|fift|sixt|sevent|eight|ninet)(?:y|ies|ieth)|(?:hundred|thousand|million|billion|trillion)ths?|percent\w*|quarter\w*|doubl\w*|tripl\w*|quadrupl\w*|quintupl\w*|(?:sext|sept|oct|non|dec|cent)upl\w*|halv\w*)$/u;
const ROMAN = /^(?=[mdclxvi])m*(?:cm|cd|d?c{0,3})(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/u;
/** Valid roman numerals that are ordinary words. */
const ROMAN_WORDS = new Set(["mix"]);
const FOLD_WORDS = new Set(["unfold", "manifold"]);

function numberWord(raw: string): boolean {
  const w = raw.toLowerCase();
  if (WORDS.has(w) || MORPHOLOGY.test(w)) return true;
  if (w.endsWith("fold") && w.length > 4 && !FOLD_WORDS.has(w)) return true;
  if (w.endsWith("s") && WORDS.has(w.slice(0, -1))) return true;
  if (w.endsWith("es") && WORDS.has(w.slice(0, -2))) return true;
  return ROMAN.test(w) && !ROMAN_WORDS.has(w);
}

/**
 * Direction and movement wording. Prose may not state a direction or movement at all: it is
 * supplied only by a validated {{chg:}} placeholder, which renders its own direction.
 */
const MOVEMENT = new RegExp(
  "\\b(?:" +
    [
      "ris(?:e|es|en|ing)",
      "rose",
      "fall(?:s|en|ing)?",
      "fell",
      "went",
      "up(?:ward\\w*|side|s|ped|ping)?",
      "down(?:ward\\w*|side|s|ed|ing)?",
      "high(?:er|est)",
      "low(?:er|ered|ering|est)",
      "gain\\w*",
      "los(?:e|es|t|ing)",
      "loss(?:es)?",
      "jump\\w*",
      "leap\\w*",
      "lept",
      "drop\\w*",
      "climb\\w*",
      "increas\\w*",
      "decreas\\w*",
      "declin\\w*",
      "surg\\w*",
      "soar\\w*",
      "plung\\w*",
      "plummet\\w*",
      "tumbl\\w*",
      "crash\\w*",
      "collaps\\w*",
      "slid\\w*",
      "slump\\w*",
      "slip\\w*",
      "spik\\w*",
      "sank",
      "sunk",
      "sink\\w*",
      "dip(?:s|ped|ping)?",
      "grew",
      "grow\\w*",
      "shr(?:ank|unk|ink\\w*)",
      "advanc\\w*",
      "rall(?:y|ies|ied|ying)",
      "recover\\w*",
      "rebound\\w*",
      "bounc\\w*",
      "rocket\\w*",
      "moon\\w*",
      "dump\\w*",
      "tank\\w*",
      "pump\\w*",
      "eas(?:e|es|ed|ing)",
      "firm(?:s|ed|ing|er|ly)?",
      "strengthen\\w*",
      "weaken\\w*",
      "widen\\w*",
      "narrow\\w*",
      "retreat\\w*",
      "retrac\\w*",
      "outperform\\w*",
      "underperform\\w*",
      "bull\\w*",
      "bear\\w*",
      "appreciat\\w*",
      "depreciat\\w*",
    ].join("|") +
    ")\\b",
  "iu",
);
/**
 * "up to" is a limit, not a movement, only in "differ by up to" / "range up to" style constructions.
 * It is blanked before the movement check, so "went up to {{fig:price}}" still hits "went" and "up".
 */
const UP_TO_LIMIT =
  /\b(?:differ(?:s|ed|ing)?|rang(?:e|es|ed|ing)|var(?:y|ies|ied|ying))\s+(?:(?:by|from\s+\w+)\s+)?up\s+to\b/giu;
/**
 * A clause ends at sentence punctuation, a paragraph break (blank line) or a list-item start. A single
 * line break is soft wrapping: it is whitespace, so it must not split a movement word from its figure.
 * Commas, dashes, parentheses and brackets must not hide movement wording from a {{fig:}} either.
 */
const CLAUSE = /[.;!?]+|\n[ \t]*\n|\n[ \t]*(?:[-*•]|\d+[.)])[ \t]/u;
/**
 * Idioms that contain a direction word without claiming movement. Only unambiguous non-movement
 * contexts are exempt; "broken down" / "down below" next to a price or a figure stays rejected
 * ("has broken down below {{fig:price}}"). A false rejection is safer than an unsupported claim.
 */
const IDIOMS =
  /\b(?:(?:broken|break|breaks|breaking)\s+down\s+(?:by|into)\s+(?:pool|source|venue|exchange|chain|network|dex|type|category|market)s?\b(?!\s*__fig__)|(?:broken|break|breaks|breaking)\s+down\s+as\s+follows|set\s+up|top[\s-]+down|bottom[\s-]+up|(?:listed|shown|described|detailed|noted|found|see|seen|covered|explained|given)\s+down\s+below(?!\s*__fig__))/giu;
/** Two placeholders (or a placeholder and a digit) with nothing but digits or separators-of-digits between. */
const GLUED = /\}\}[\p{N}.,]*\{\{|\p{N}\{\{|\}\}\p{N}/u;

/** Digits (any script), vulgar fractions, percent and currency signs. */
const SYMBOLS = /[\p{N}%$€£¥₿‰]/gu;
/** Letter runs; hyphenated and apostrophe compounds are split, so "twenty-five" is two words. */
const LETTERS = /\p{L}+/gu;

function inLexicon(raw: string): boolean {
  const w = raw.toLowerCase();
  if (LEXICON.has(w)) return true;
  if (w.endsWith("ies") && LEXICON.has(`${w.slice(0, -3)}y`)) return true;
  if (w.endsWith("es") && LEXICON.has(w.slice(0, -2))) return true;
  return w.endsWith("s") && LEXICON.has(w.slice(0, -1));
}

/** Words of one clause that are not in the closed lexicon (apostrophe compounds stay whole). */
export function outOfLexicon(clause: string): string[] {
  const out: string[] = [];
  for (const m of clause.matchAll(/\p{L}+(?:['\u2019]\p{L}+)*/gu)) {
    const w = m[0].replace(/['\u2019]s$/iu, "");
    if (!inLexicon(w)) out.push(m[0]);
  }
  return out;
}

/** How a change figure reads: direction and size from its own value, never from the narrator. */
function change(value: number | string): string | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const text = Math.abs(value).toFixed(1);
  if (Number(text) === 0) return "was flat";
  return `${value > 0 ? "rose" : "fell"} ${text}%`;
}

/** Replaces each {{fig:id}} with the figure's display string. Unknown ids are left as they are. */
export function renderNarrative(text: string, figures: Record<string, BriefFigure>): string {
  return text.replace(PLACEHOLDER, (whole, kind: string, id: string) => {
    const f = Object.hasOwn(figures, id) ? figures[id] : undefined;
    if (!f) return whole;
    if (kind === "chg")
      return f.change && f.format === "pct" ? (change(f.figure.value) ?? whole) : whole;
    if (f.change) return whole;
    return fmt(f.figure.value, f.format);
  });
}

/**
 * Returns what is wrong with `text`: unknown placeholders, stray braces, and any numeric token
 * (digits, number, ordinal, fraction and multiplier words, percent and currency signs) outside a placeholder.
 * Empty means the text passes.
 */
export function ungroundedNumbers(text: string, figures: Record<string, BriefFigure>): string[] {
  const bad: string[] = [];
  const rest = text.replace(PLACEHOLDER, (whole, kind: string, id: string) => {
    const f = Object.hasOwn(figures, id) ? figures[id] : undefined;
    // {{chg:}} only fits a change figure with a numeric percentage; {{fig:}} never a change.
    const wrongKind =
      f !== undefined &&
      (kind === "chg"
        ? !f.change || f.format !== "pct" || change(f.figure.value) === undefined
        : Boolean(f.change));
    if (!f || wrongKind) bad.push(whole);
    return " ";
  });
  if (/[{}]/.test(rest)) bad.push("{");
  if (GLUED.test(text)) bad.push("{{}}");
  // Placeholder ids are not prose: keep only a {{fig:}} marker so an id like "up" is not a movement word.
  const prose = text.replace(PLACEHOLDER, (_w, kind: string) =>
    kind === "fig" ? " __fig__ " : " ",
  );
  // Movement wording is rejected in every clause, with or without a placeholder: only a validated
  // {{chg:}} supplies direction, and a clause carrying one must not add a direction word of its own.
  // Whitespace inside a clause is normalised so "up\nto" and double spaces behave like "up to".
  for (const raw of prose.replace(/\r\n?/g, "\n").split(CLAUSE)) {
    const clause = raw.replace(/\s+/g, " ").replace(IDIOMS, " ").replace(UP_TO_LIMIT, " ");
    const m = clause.match(MOVEMENT);
    if (m) bad.push(m[0]);
    // Allowlist: every remaining word must be in the closed lexicon.
    for (const w of outOfLexicon(clause.replace(/__fig__/g, " "))) bad.push(w);
  }
  for (const m of rest.matchAll(SYMBOLS)) bad.push(m[0]);
  for (const m of rest.matchAll(LETTERS)) if (numberWord(m[0])) bad.push(m[0]);
  return bad;
}
