import { describe, expect, it } from "vitest";
import { amount, BLOCKS, FINDERS, keySentences, sentences } from "./blocks";
import { claude, connect, loops, order, readGraph, Runner, type Graph } from "./graph";
import { EXAMPLES } from "./examples";

const run = (kind: keyof typeof BLOCKS, inputs: string[][], s = {}) => BLOCKS[kind].run!(inputs, { ...BLOCKS[kind].defaults, ...s });
const find = (what: string, t: string) => run("find", [[t]], { what });

describe("blocks", () => {
  it("finds money, dates, emails and links in ordinary writing", () => {
    expect(find("money", "Pay ₹1,150 now, Rs. 2.5 lakh later and $40.")).toEqual(["₹1,150", "Rs. 2.5 lakh", "$40"]);
    expect(find("date", "By 14 January, or 2027-02-03, or March 5th, 2027.")).toEqual(["14 January", "2027-02-03", "March 5th, 2027"]);
    expect(find("email", "Write to a.b+c@site.co.in.")).toEqual(["a.b+c@site.co.in"]);
    expect(find("link", "See https://a.test/x?y=1.")).toEqual(["https://a.test/x?y=1"]);
    expect(Object.keys(FINDERS)).toHaveLength(5);
  });
  it("keeps whole words only", () => {
    expect(run("keep", [["I will go", "Goodwill counts"]], { words: "will" })).toEqual(["I will go"]);
    expect(run("keep", [["I will go", "Goodwill counts"]], { mode: "not", words: "will" })).toEqual(["Goodwill counts"]);
  });
  it("explains a broken pattern", () => expect(() => run("find", [["x"]], { what: "custom", pattern: "(" })).toThrow("isn’t valid"));
  it("reads Indian amounts and adds them", () => {
    expect(amount("₹2.5 lakh")).toBe(250000);
    expect(run("sum", [["₹1,150", "₹4,800 a year", "nothing"]])).toEqual(["Total: ₹5,950"]);
  });
  it("doesn't split after a title", () => expect(sentences("Dr. Shah called. She will write.")).toEqual(["Dr. Shah called.", "She will write."]));
  it("picks connected sentences, in order, and leaves the odd one out", () => {
    const s = ["The order book sorts orders by price.", "Lunch was rushed.", "Each order waits in the order book for a price.", "The best price in the order book trades first."];
    expect(keySentences(s, 3)).toEqual([s[0], s[2], s[3]]);
  });
  it("compares lists", () => expect(run("merge", [["A", "b", "c"], ["B"]], { how: "only" })).toEqual(["A", "c"]));
});

const g: Graph = { nodes: [{ id: "a", kind: "text", x: 0, y: 0, settings: { text: "one\ntwo" } }, { id: "b", kind: "split", x: 0, y: 0, settings: { by: "line", custom: "" } }, { id: "c", kind: "claude", x: 0, y: 0, settings: { prompt: "Say {item}", each: "each" } }], wires: [{ from: "a", to: "b", slot: 0 }, { from: "b", to: "c", slot: 0 }] };

describe("graph", () => {
  it("refuses loops, and one input holds one wire", () => {
    expect(loops(g, "c", "a")).toBe(true);
    expect(connect(g, { from: "c", to: "b", slot: 0 })).toBeNull();
    expect(connect(g, { from: "a", to: "c", slot: 0 })!.wires.filter((w) => w.to === "c")).toEqual([{ from: "a", to: "c", slot: 0 }]);
  });
  it("puts blocks in a workable order however they were added", () => expect(order({ ...g, nodes: [...g.nodes].reverse() }).map((n) => n.id)).toEqual(["a", "b", "c"]));
  it("never asks Claude until told to, then remembers the answer", async () => {
    const r = new Runner();
    expect((await r.run(g)).get("c")).toMatchObject({ state: "waiting" });
    let calls = 0;
    const ask = async (p: string) => { calls++; return p.toUpperCase(); };
    expect((await r.run(g, { ask })).get("c")).toMatchObject({ items: ["SAY ONE", "SAY TWO"] });
    expect((await r.run(g)).get("c")).toMatchObject({ state: "done", cached: true });
    expect(calls).toBe(2);
  });
  it("reruns only what follows a change", async () => {
    const r = new Runner();
    await r.run(g);
    const after = await r.run({ ...g, nodes: g.nodes.map((n) => (n.id === "b" ? { ...n, settings: { by: "word", custom: "" } } : n)) });
    expect([after.get("a"), after.get("b")]).toMatchObject([{ cached: true }, { cached: false }]);
  });
  it("stops an error where it happened", async () => {
    const bad = { ...g, nodes: g.nodes.map((n) => (n.id === "c" ? { ...n, settings: { prompt: "no slot", each: "all" } } : n)) };
    expect((await new Runner().run(bad, { ask: async () => "" })).get("c")).toMatchObject({ state: "error", reason: expect.stringContaining("{item}") });
  });
  it("sends the key only in a header", async () => {
    let seen: RequestInit | undefined;
    const fake = (async (_: unknown, i?: RequestInit) => { seen = i; return new Response(JSON.stringify({ content: [{ type: "text", text: " Hi " }] })); }) as typeof fetch;
    expect(await claude("sk-test", fake)("Hello", new AbortController().signal)).toBe("Hi");
    expect(new Headers(seen!.headers).get("x-api-key")).toBe("sk-test");
    expect(String(seen!.body)).not.toContain("sk-test");
  });
  it("rejects a shared workflow that is damaged or loops", () => {
    expect(readGraph({ nodes: [{ id: "a", kind: "constructor", x: 0, y: 0 }], wires: [] })).toBeNull();
    expect(readGraph({ ...g, wires: [...g.wires, { from: "c", to: "b", slot: 0 }] })).toBeNull();
    expect(readGraph(null)).toBeNull();
  });
});

describe("examples", () => {
  it("all run without a key and finish", async () => {
    for (const e of EXAMPLES) {
      const graph = readGraph(e.graph)!;
      expect(graph).not.toBeNull();
      for (const r of (await new Runner().run(graph)).values()) expect(r.state === "done" && r.items.length).toBeTruthy();
    }
  });
  it("turn notes into the right tasks", async () => {
    const r = await new Runner().run(readGraph(EXAMPLES[0].graph)!);
    const out = (r.get("e") as { items: string[] }).items[0];
    expect(out.match(/- \[ \]/g)).toHaveLength(4);
    expect(out).not.toContain("colours");
    expect(r.get("g")).toMatchObject({ items: ["Costs mentioned: ₹5,950"] });
  });
});
