/** What each block does. Every wire carries a list of text items, so any block can follow any other. */

export type Settings = Record<string, string>;
export type Kind = "text" | "split" | "keep" | "find" | "keySentences" | "rewrite" | "tidy" | "tally" | "sum" | "join" | "merge" | "claude";

export interface Option { key: string; label: string; type: "text" | "area" | "choice" | "number"; choices?: [string, string][]; hint?: string; when?: (s: Settings) => boolean }
export interface Block { name: string; about: string; inputs: string[]; defaults: Settings; options: Option[]; run?: (inputs: string[][], s: Settings) => string[] }

const pattern = (s: string): RegExp => { try { return new RegExp(s, "giu"); } catch { throw new Error("That pattern isn’t valid. Check for unclosed brackets."); } };
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
export const FINDERS: Record<string, string> = {
  money: "(?:₹|rs\\.?|inr|\\$|€|£)\\s?\\d[\\d,]*(?:\\.\\d+)?(?:\\s?(?:lakh|crore|k|cr|million|bn)\\b)?",
  email: "[\\w.+-]+@[\\w-]+(?:\\.[\\w-]+)+",
  link: "https?:\\/\\/[^\\s<>()\"']+[^\\s<>()\"'.,;:!?]",
  date: `\\b(?:\\d{1,2}[\\/.-]\\d{1,2}[\\/.-]\\d{2,4}|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}\\b(?:,?\\s+\\d{4})?|${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?\\b(?:,?\\s+\\d{4})?)`,
  number: "-?\\d[\\d,]*(?:\\.\\d+)?%?",
};

export function sentences(text: string): string[] {
  // The browser's own segmenter knows more about full stops than a pattern does.
  const parts = [...new Intl.Segmenter("en", { granularity: "sentence" }).segment(text)].map((s) => s.segment.trim());
  const out: string[] = [];
  for (const p of parts) {
    if (!p) continue;
    // It still breaks after titles, so put those back together.
    if (out.length && /\b(?:Dr|Mr|Mrs|Ms|Prof|No|Rs|vs|e\.g|i\.e)\.$/.test(out[out.length - 1])) out[out.length - 1] += ` ${p}`;
    else out.push(p);
  }
  return out;
}

const COMMON = new Set("a an and are as at be been but by can did do does for from had has have he her his how i if in into is it its just more most not of on one or our out she so some than that the their them then there these they this those to up us was we were what when which who will with would you your about after all also any because before could each even many may much must new no now only other over said same should such too very where while".split(" "));
const words = (s: string) => (s.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []);

/**
 * TextRank. Sentences vote for the ones they share words with, and votes from well-supported sentences count for more.
 * The winners come back in their original order, so the result still reads as text.
 */
export function keySentences(list: string[], count: number): string[] {
  if (list.length <= count) return list;
  const bags = list.map((s) => new Set(words(s).filter((w) => !COMMON.has(w) && w.length > 2)));
  const n = list.length;
  const link = bags.map((a, i) => bags.map((b, j) => {
    if (i === j || a.size < 2 || b.size < 2) return 0;
    let shared = 0;
    for (const w of a) if (b.has(w)) shared++;
    return shared / (Math.log(a.size) + Math.log(b.size));
  }));
  const given = link.map((row) => row.reduce((s, x) => s + x, 0));
  let score = Array<number>(n).fill(1 / n);
  for (let k = 0; k < 60; k++) score = score.map((_, i) => 0.15 / n + 0.85 * score.reduce((s, v, j) => s + (given[j] ? (link[j][i] / given[j]) * v : 0), 0));
  return score.map((v, i) => [v, i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, count).map(([, i]) => i).sort((a, b) => a - b).map((i) => list[i]);
}

/** Reads the first amount in a piece of text, including lakh and crore. */
export function amount(s: string): number | null {
  const m = /(-?\d[\d,]*(?:\.\d+)?)\s?(lakh|crore|cr|k|million|bn)?\b/i.exec(s);
  if (!m) return null;
  const by: Record<string, number> = { lakh: 1e5, crore: 1e7, cr: 1e7, k: 1e3, million: 1e6, bn: 1e9 };
  return Number(m[1].replace(/,/g, "")) * (by[m[2]?.toLowerCase()] ?? 1);
}

export const fill = (template: string, item: string, i: number, all: number) => template.replace(/\{(item|n|total)\}/g, (_, k: string) => (k === "item" ? item : k === "n" ? String(i + 1) : String(all)));

export const BLOCKS: Record<Kind, Block> = {
  text: { name: "Text", about: "Paste or type something to start from.", inputs: [], defaults: { text: "" }, options: [{ key: "text", label: "Text", type: "area" }], run: (_, s) => (s.text.trim() ? [s.text] : []) },
  split: {
    name: "Split", about: "Cuts text into smaller items.", inputs: ["Text"], defaults: { by: "line", custom: "" },
    options: [{ key: "by", label: "Cut at each", type: "choice", choices: [["line", "Line"], ["paragraph", "Paragraph"], ["sentence", "Sentence"], ["word", "Word"], ["custom", "Something else"]] }, { key: "custom", label: "Cut wherever this appears", type: "text", when: (s) => s.by === "custom" }],
    run: ([a], s) => a.flatMap((t) => (s.by === "sentence" ? sentences(t) : s.by === "word" ? words(t) : s.by === "paragraph" ? t.split(/\n\s*\n/) : s.by === "custom" ? (s.custom ? t.split(s.custom) : [t]) : t.split(/\n/))).map((x) => x.trim()).filter(Boolean),
  },
  keep: {
    name: "Keep", about: "Keeps the items that match and drops the rest.", inputs: ["Items"], defaults: { mode: "has", words: "" },
    options: [{ key: "mode", label: "Keep items that", type: "choice", choices: [["has", "Contain any of these"], ["not", "Contain none of these"], ["pattern", "Match this pattern"]] }, { key: "words", label: "Words, separated by commas", type: "text", hint: "Capital letters don’t matter." }],
    run: ([a], s) => {
      if (!s.words.trim()) return a;
      if (s.mode === "pattern") { const re = pattern(s.words); return a.filter((x) => { re.lastIndex = 0; return re.test(x); }); }
      const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${s.words.split(",").map((w) => escape(w.trim())).filter(Boolean).join("|")})(?![\\p{L}\\p{N}])`, "iu");
      return a.filter((x) => re.test(x) === (s.mode === "has"));
    },
  },
  find: {
    name: "Find", about: "Pulls out every amount, date, email or link.", inputs: ["Text"], defaults: { what: "money", pattern: "" },
    options: [{ key: "what", label: "Pull out every", type: "choice", choices: [["money", "Amount of money"], ["date", "Date"], ["email", "Email address"], ["link", "Web link"], ["number", "Number"], ["custom", "Match for a pattern"]] }, { key: "pattern", label: "Pattern", type: "text", hint: "A regular expression, such as INV-\\d+", when: (s) => s.what === "custom" }],
    run: ([a], s) => { const src = s.what === "custom" ? s.pattern : FINDERS[s.what]; return src ? a.flatMap((t) => [...t.matchAll(pattern(src))].map((m) => m[0].trim())).filter(Boolean) : []; },
  },
  keySentences: { name: "Key sentences", about: "Picks the sentences the rest of the text leans on most.", inputs: ["Text"], defaults: { count: "3" }, options: [{ key: "count", label: "How many", type: "number", hint: "Chosen by an algorithm called TextRank. No AI model is involved." }], run: ([a], s) => keySentences(a.flatMap(sentences), Math.max(1, Math.min(50, Math.round(+s.count) || 3))) },
  rewrite: { name: "Rewrite", about: "Puts each item into a sentence you write.", inputs: ["Items"], defaults: { template: "- [ ] {item}" }, options: [{ key: "template", label: "Turn each item into", type: "area", hint: "{item} is the item, {n} its number and {total} how many there are." }], run: ([a], s) => a.map((x, i) => fill(s.template, x, i, a.length)) },
  tidy: { name: "Tidy", about: "Removes repeats and puts items in order.", inputs: ["Items"], defaults: { order: "same", unique: "yes" }, options: [{ key: "unique", label: "Repeats", type: "choice", choices: [["yes", "Remove"], ["no", "Keep"]] }, { key: "order", label: "Order", type: "choice", choices: [["same", "As they came"], ["az", "A to Z"], ["za", "Z to A"], ["short", "Shortest first"]] }],
    run: ([a], s) => { const seen = new Set<string>(); const u = s.unique === "yes" ? a.filter((x) => { const k = x.toLowerCase(); return !seen.has(k) && !!seen.add(k); }) : [...a]; const by = new Intl.Collator("en", { numeric: true, sensitivity: "base" }).compare; return s.order === "az" ? u.sort(by) : s.order === "za" ? u.sort((x, y) => by(y, x)) : s.order === "short" ? u.sort((x, y) => x.length - y.length) : u; } },
  tally: { name: "Tally", about: "Counts how often each item turns up.", inputs: ["Items"], defaults: { top: "10", common: "skip" }, options: [{ key: "top", label: "Show the top", type: "number" }, { key: "common", label: "Everyday words like “the”", type: "choice", choices: [["skip", "Skip"], ["count", "Count"]] }],
    run: ([a], s) => { const m = new Map<string, number>(); for (const x of a) { const k = x.toLowerCase(); if (s.common === "skip" && COMMON.has(k)) continue; m.set(k, (m.get(k) ?? 0) + 1); } return [...m].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, Math.max(1, Math.round(+s.top) || 10)).map(([k, n]) => `${k}: ${n}`); } },
  sum: { name: "Add up", about: "Adds the first number in each item.", inputs: ["Items"], defaults: { label: "Total: ₹" }, options: [{ key: "label", label: "Put before the total", type: "text", hint: "Lakh, crore and commas are understood." }], run: ([a], s) => { const n = a.map(amount).filter((x) => x !== null); return n.length ? [`${s.label}${n.reduce((x, y) => x + y, 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`] : []; } },
  join: { name: "Join", about: "Turns many items into one piece of text.", inputs: ["Items"], defaults: { with: "line", before: "" }, options: [{ key: "with", label: "Put between items", type: "choice", choices: [["line", "A new line"], ["blank", "A blank line"], ["comma", "A comma"], ["space", "A space"]] }, { key: "before", label: "Heading", type: "text" }], run: ([a], s) => (a.length ? [(s.before ? `${s.before}\n` : "") + a.join({ line: "\n", blank: "\n\n", comma: ", ", space: " " }[s.with] ?? "\n")] : []) },
  merge: { name: "Merge", about: "Puts two lists together.", inputs: ["First", "Second"], defaults: { how: "after" }, options: [{ key: "how", label: "How", type: "choice", choices: [["after", "Second after first"], ["both", "Only items in both"], ["only", "First without second"]] }], run: ([a, b], s) => { if (s.how === "after") return [...a, ...b]; const other = new Set(b.map((x) => x.toLowerCase())); return a.filter((x) => other.has(x.toLowerCase()) === (s.how === "both")); } },
  claude: { name: "Claude", about: "Asks Claude about your text. Needs your own API key.", inputs: ["Text"], defaults: { prompt: "Rewrite this so a busy person can read it in ten seconds:\n\n{item}", each: "all" }, options: [{ key: "prompt", label: "What to ask", type: "area", hint: "{item} is replaced with the text coming in." }, { key: "each", label: "Ask", type: "choice", choices: [["all", "Once, about everything"], ["each", "Once for each item"]], hint: "At most 20 items, three at a time." }] },
};
