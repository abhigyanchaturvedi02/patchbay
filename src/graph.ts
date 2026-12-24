import { BLOCKS, fill, type Kind, type Settings } from "./blocks";

export interface Node { id: string; kind: Kind; x: number; y: number; settings: Settings }
/** `slot` is which input of `to` the wire goes into. */
export interface Wire { from: string; to: string; slot: number }
export interface Graph { nodes: Node[]; wires: Wire[] }

export type Outcome =
  | { state: "done"; items: string[]; cached: boolean }
  | { state: "waiting"; reason: string }
  | { state: "error"; reason: string }
  | { state: "running" };

/** Would joining these two make a loop? */
export function loops(g: Graph, from: string, to: string): boolean {
  if (from === to) return true;
  const seen = new Set<string>();
  const queue = [to];
  while (queue.length) {
    const id = queue.pop()!;
    if (id === from) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const w of g.wires) if (w.from === id) queue.push(w.to);
  }
  return false;
}

/** Adds a wire. Each input holds one wire, so a new one replaces the old. Returns null if it would make a loop. */
export function connect(g: Graph, w: Wire): Graph | null {
  if (loops(g, w.from, w.to)) return null;
  return { ...g, wires: [...g.wires.filter((x) => !(x.to === w.to && x.slot === w.slot)), w] };
}

export const remove = (g: Graph, id: string): Graph => ({ nodes: g.nodes.filter((n) => n.id !== id), wires: g.wires.filter((w) => w.from !== id && w.to !== id) });

/** Blocks in an order where everything a block needs comes before it. */
export function order(g: Graph): Node[] {
  const need = new Map(g.nodes.map((n) => [n.id, new Set(g.wires.filter((w) => w.to === n.id).map((w) => w.from))]));
  const out: Node[] = [];
  const left = [...g.nodes];
  while (left.length) {
    const i = left.findIndex((n) => [...need.get(n.id)!].every((d) => out.some((o) => o.id === d)));
    if (i < 0) throw new Error("These blocks form a loop.");
    out.push(...left.splice(i, 1));
  }
  return out;
}

export type Ask = (prompt: string, signal: AbortSignal) => Promise<string>;

/**
 * Runs a graph and remembers each block's result by its settings and inputs, so changing one block only reruns what follows it.
 * Claude blocks cost money, so they run only when `ask` is given. Until then they show their last answer or wait.
 */
export class Runner {
  private memory = new Map<string, string[]>();

  async run(g: Graph, o: { ask?: Ask; signal?: AbortSignal; onChange?: (id: string, r: Outcome) => void } = {}): Promise<Map<string, Outcome>> {
    const results = new Map<string, Outcome>();
    const signal = o.signal ?? new AbortController().signal;
    const set = (id: string, r: Outcome) => { results.set(id, r); o.onChange?.(id, r); };
    const used = new Set<string>();
    for (const n of order(g)) {
      if (signal.aborted) break;
      const block = BLOCKS[n.kind];
      const wired = block.inputs.map((_, slot) => g.wires.find((w) => w.to === n.id && w.slot === slot));
      const gap = wired.findIndex((w) => !w);
      if (gap >= 0) { set(n.id, { state: "waiting", reason: block.inputs.length > 1 ? `Connect something to “${block.inputs[gap]}”.` : "Connect something to it." }); continue; }
      const before = wired.map((w) => results.get(w!.from)!);
      if (before.some((r) => r.state !== "done")) { set(n.id, { state: "waiting", reason: before.some((r) => r.state === "error") ? "A block before this one has a problem." : "Waiting for the block before it." }); continue; }
      const inputs = before.map((r) => (r as { items: string[] }).items);
      const key = JSON.stringify([n.kind, n.settings, inputs]);
      used.add(key);
      const known = this.memory.get(key);
      if (known) { set(n.id, { state: "done", items: known, cached: true }); continue; }
      try {
        let items: string[];
        if (block.run) items = block.run(inputs, n.settings);
        else if (!inputs[0].length) items = [];
        else if (!o.ask) { set(n.id, { state: "waiting", reason: "Ready. Select “Ask Claude” to run it." }); continue; }
        else { set(n.id, { state: "running" }); items = await askAll(inputs[0], n.settings, o.ask, signal); }
        this.memory.set(key, items);
        set(n.id, { state: "done", items, cached: false });
      } catch (e) {
        if (signal.aborted) break;
        set(n.id, { state: "error", reason: e instanceof Error ? e.message : "This block failed." });
      }
    }
    // Answers from Claude are kept. Everything else is cheap to work out again.
    if (this.memory.size > 400) for (const k of this.memory.keys()) if (!used.has(k) && !k.startsWith('["claude"')) this.memory.delete(k);
    return results;
  }
}

async function askAll(items: string[], s: Settings, ask: Ask, signal: AbortSignal): Promise<string[]> {
  if (!s.prompt.includes("{item}")) throw new Error("Add {item} to the question, so Claude can see the text.");
  if (s.each !== "each") return [await ask(fill(s.prompt, items.join("\n"), 0, 1), signal)];
  if (items.length > 20) throw new Error(`There are ${items.length} items, and the limit is 20. Add a Keep or Join block first.`);
  const out = Array<string>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(3, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await ask(fill(s.prompt, items[i], i, items.length), signal); } }));
  return out;
}

export const claude = (key: string, fetcher: typeof fetch = fetch): Ask => async (prompt, signal) => {
  let r: Response;
  try {
    r = await fetcher("https://api.anthropic.com/v1/messages", { method: "POST", signal, headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" }, body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 1500, messages: [{ role: "user", content: prompt }] }) });
  } catch (e) { if (signal.aborted) throw e; throw new Error("Couldn’t reach Claude. Check your connection."); }
  if (r.status === 401) throw new Error("That key wasn’t accepted. Copy it again from the Claude Console.");
  if (r.status === 429) throw new Error("The key has hit its rate limit. Wait a minute and try again.");
  if (!r.ok) throw new Error(`Claude answered with error ${r.status}. Try again in a moment.`);
  const b = (await r.json()) as { content?: { type: string; text?: string }[] };
  return (b.content ?? []).map((c) => (c.type === "text" ? c.text ?? "" : "")).join("").trim();
};

/** Checks a saved or shared workflow before trusting it. */
export function readGraph(v: unknown): Graph | null {
  const g = v as Partial<Graph> | null;
  if (!g || !Array.isArray(g.nodes) || !Array.isArray(g.wires) || g.nodes.length > 60) return null;
  const nodes: Node[] = [];
  for (const n of g.nodes) {
    if (typeof n?.id !== "string" || !Object.hasOwn(BLOCKS, n.kind) || !Number.isFinite(n.x) || !Number.isFinite(n.y) || nodes.some((m) => m.id === n.id)) return null;
    const settings = Object.fromEntries(Object.entries(BLOCKS[n.kind].defaults).map(([k, d]) => [k, typeof n.settings?.[k] === "string" ? n.settings[k] : d]));
    nodes.push({ id: n.id, kind: n.kind, x: n.x, y: n.y, settings });
  }
  let out: Graph = { nodes, wires: [] };
  for (const w of g.wires) {
    const to = nodes.find((n) => n.id === w?.to);
    if (!to || !nodes.some((n) => n.id === w.from) || !Number.isInteger(w.slot) || w.slot < 0 || w.slot >= BLOCKS[to.kind].inputs.length) return null;
    const next = connect(out, { from: w.from, to: w.to, slot: w.slot });
    if (!next) return null;
    out = next;
  }
  return out;
}
