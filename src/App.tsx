import { useCallback, useEffect, useRef, useState } from "react";
import { BLOCKS, type Kind, type Option } from "./blocks";
import { Canvas, summary, W } from "./Canvas";
import { EXAMPLES } from "./examples";
import { claude, connect, order, readGraph, remove, Runner, type Graph, type Node, type Outcome, type Wire } from "./graph";
import { ThemeToggle } from "./ThemeToggle";

const STORE = "patchbay";
const example = (i: number) => readGraph(EXAMPLES[i].graph)!;
const fromLink = (): Graph | null => {
  if (!location.hash.startsWith("#w=")) return null;
  try { return readGraph(JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(decodeURIComponent(location.hash.slice(3))), (c) => c.charCodeAt(0))))); } catch { return null; }
};
const start = (): Graph => {
  const linked = fromLink();
  if (linked) return linked;
  try { return readGraph(JSON.parse(localStorage.getItem(STORE) ?? "null")) ?? example(0); } catch { return example(0); }
};

function Field({ o, value, onChange }: { o: Option; value: string; onChange: (v: string) => void }) {
  return (
    <label>{o.label}
      {o.type === "area" ? <textarea rows={o.key === "text" ? 9 : 4} value={value} onChange={(e) => onChange(e.target.value)} />
        : o.type === "choice" ? <select value={value} onChange={(e) => onChange(e.target.value)}>{o.choices!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        : <input type={o.type} min={o.type === "number" ? 1 : undefined} value={value} onChange={(e) => onChange(e.target.value)} />}
      {o.hint && <small>{o.hint}</small>}
    </label>
  );
}

export function App() {
  const [past, setPast] = useState<Graph[]>([]);
  const [graph, setGraph] = useState<Graph>(start);
  const [results, setResults] = useState<Map<string, Outcome>>(new Map());
  const [picked, setPicked] = useState<string | null>(null);
  const [say, setSay] = useState("");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const runner = useRef(new Runner());
  const job = useRef<AbortController | null>(null);

  const run = useCallback(async (g: Graph, apiKey?: string) => {
    job.current?.abort();
    const ctl = new AbortController();
    job.current = ctl;
    if (apiKey) setBusy(true); else setBusy(false);
    const live = new Map<string, Outcome>();
    const done = await runner.current.run(g, { signal: ctl.signal, ask: apiKey ? claude(apiKey) : undefined, onChange: (id, r) => { live.set(id, r); if (apiKey && !ctl.signal.aborted) setResults(new Map(live)); } });
    if (ctl.signal.aborted) return;
    setResults(done);
    setBusy(false);
  }, []);
  useEffect(() => { const t = setTimeout(() => void run(graph), 120); try { localStorage.setItem(STORE, JSON.stringify(graph)); } catch { /* the workflow then lasts for this visit */ } return () => clearTimeout(t); }, [graph, run]);

  const change = (g: Graph) => { setPast([...past.slice(-40), graph]); setGraph(g); setSay(""); };
  const undo = useCallback(() => { setPast((p) => { if (p.length) setGraph(p[p.length - 1]); return p.slice(0, -1); }); }, []);
  useEffect(() => {
    const f = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key === "z" && !e.shiftKey && !(e.target as HTMLElement).closest("input, textarea")) { e.preventDefault(); undo(); } };
    addEventListener("keydown", f);
    return () => removeEventListener("keydown", f);
  }, [undo]);

  const wire = (w: Wire) => { const g = connect(graph, w); if (g) change(g); else setSay("That would make a loop, and the text would go round forever."); };
  const add = (kind: Kind) => {
    const at = graph.nodes.find((n) => n.id === picked) ?? [...graph.nodes].sort((a, b) => b.x - a.x)[0];
    const spot = { x: at ? at.x + W + 54 : 40, y: at?.y ?? 40 };
    while (graph.nodes.some((n) => Math.abs(n.x - spot.x) < W && Math.abs(n.y - spot.y) < 170)) spot.y += 190;
    const node: Node = { id: crypto.randomUUID(), kind, ...spot, settings: { ...BLOCKS[kind].defaults } };
    let g: Graph = { ...graph, nodes: [...graph.nodes, node] };
    // A block added while another is selected is nearly always meant to follow it.
    if (at && picked && BLOCKS[kind].inputs.length) g = connect(g, { from: at.id, to: node.id, slot: 0 }) ?? g;
    change(g);
    setPicked(node.id);
  };
  const drop = (id: string) => { change(remove(graph, id)); setPicked(null); setSay("Block removed."); };
  const open = (g: Graph) => { change(g); setPicked(null); };

  const node = graph.nodes.find((n) => n.id === picked);
  const block = node && BLOCKS[node.kind];
  const out = node && results.get(node.id);
  const asks = graph.nodes.filter((n) => n.kind === "claude");
  const text = out?.state === "done" ? out.items.join("\n") : "";
  const flash = (m: string) => { setSay(m); setTimeout(() => setSay((s) => (s === m ? "" : s)), 2600); };
  const copy = async (t: string, m: string) => { try { await navigator.clipboard.writeText(t); flash(m); } catch { flash("The browser blocked copying."); } };
  let sorted: Node[] = [];
  try { sorted = order(graph); } catch { sorted = graph.nodes; }

  return (
    <>
      <header>
        <h1>Patchbay</h1>
        <label className="pick"><span className="sr">Open an example</span><select value="" onChange={(e) => { if (e.target.value) open(example(+e.target.value)); }}><option value="">Open an example</option>{EXAMPLES.map((x, i) => <option key={x.name} value={i}>{x.name}</option>)}</select></label>
        <button type="button" disabled={!past.length} onClick={undo}>Undo</button>
        <button type="button" onClick={() => { const link = `${location.origin}${location.pathname}#w=${encodeURIComponent(btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(graph)))))}`; if (link.length > 60000) flash("This workflow holds too much text to fit in a link."); else void copy(link, "Link copied. It includes the text in your blocks."); }}>Copy link</button>
        <ThemeToggle />
      </header>
      <p className="say" role="status">{say}</p>
      <main>
        <nav aria-label="Add a block"><h2>Add a block</h2>{(Object.keys(BLOCKS) as Kind[]).map((k) => <button type="button" key={k} onClick={() => add(k)} disabled={graph.nodes.length >= 60} title={BLOCKS[k].about}>{BLOCKS[k].name}</button>)}</nav>
        {graph.nodes.length === 0 ? <div className="board blank"><p>Start with a Text block, then add blocks to change what comes out of it.</p><button type="button" className="solid" onClick={() => add("text")}>Add a Text block</button></div>
          : <Canvas graph={graph} results={results} picked={picked} onPick={setPicked} onDelete={drop} onMove={(id, x, y) => setGraph((g) => ({ ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)) }))} onWire={wire} onUnwire={(w) => change({ ...graph, wires: graph.wires.filter((x) => x !== w) })} />}
        <ol className="steps">{sorted.map((n) => <li key={n.id}><button type="button" aria-pressed={picked === n.id} onClick={() => setPicked(n.id)}><strong>{BLOCKS[n.kind].name}</strong><span>{summary(results.get(n.id))}</span></button></li>)}</ol>
        <aside>
          {node && block ? <>
            <h2>{block.name}</h2><p className="about">{block.about}</p>
            {block.inputs.map((label, slot) => { const from = graph.wires.find((w) => w.to === node.id && w.slot === slot)?.from ?? ""; return (
              <label key={label}>{block.inputs.length > 1 ? `${label} comes from` : "Comes from"}<select value={from} onChange={(e) => { if (e.target.value) wire({ from: e.target.value, to: node.id, slot }); else change({ ...graph, wires: graph.wires.filter((w) => !(w.to === node.id && w.slot === slot)) }); }}>
                <option value="">Nothing yet</option>{sorted.filter((n) => n.id !== node.id).map((n) => <option key={n.id} value={n.id}>{`${sorted.indexOf(n) + 1}. ${BLOCKS[n.kind].name}`}</option>)}</select></label>); })}
            {block.options.filter((o) => !o.when || o.when(node.settings)).map((o) => <Field key={node.id + o.key} o={o} value={node.settings[o.key]} onChange={(v) => setGraph({ ...graph, nodes: graph.nodes.map((n) => (n.id === node.id ? { ...n, settings: { ...n.settings, [o.key]: v } } : n)) })} />)}
            {node.kind !== "text" && <section><div className="r-head"><h3>Result</h3><span>{out?.state === "done" ? summary(out) : ""}</span></div>
              {out?.state === "done" ? out.items.length ? <pre tabIndex={0}>{text}</pre> : <p className="about">Nothing came out. Check this block’s settings, or the text going in.</p> : <p className={out?.state === "error" ? "bad" : "about"}>{summary(out)}</p>}
              {text && <button type="button" onClick={() => void copy(text, "Result copied.")}>Copy result</button>}</section>}
            <button type="button" onClick={() => drop(node.id)}>Remove block</button>
          </> : <><h2>Text goes in, something useful comes out</h2><p className="about">Select a block to change it. Drag from the socket on a block’s right side to connect it to another. Results update as you type, and everything runs in this browser.</p></>}
          {asks.length > 0 && <form onSubmit={(e) => { e.preventDefault(); if (key.trim()) void run(graph, key.trim()); }}>
            <h3>{asks.length === 1 ? "One block asks Claude" : `${asks.length} blocks ask Claude`}</h3>
            <label>Claude API key<input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /><small>Kept until you close this tab, and sent only to Anthropic. Answers are reused until something changes.</small></label>
            {busy ? <button type="button" onClick={() => { job.current?.abort(); setBusy(false); void run(graph); }}>Stop</button> : <button className="solid" disabled={!key.trim()}>Ask Claude</button>}</form>}
        </aside>
      </main>
      <footer>Built by <a href="https://github.com/abhigyanchaturvedi02">Abhigyan Chaturvedi</a>. <a href="https://github.com/abhigyanchaturvedi02/patchbay">Source</a> · <a href="privacy/">Privacy</a></footer>
    </>
  );
}
