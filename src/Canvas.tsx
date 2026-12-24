import { useEffect, useRef, useState } from "react";
import { BLOCKS } from "./blocks";
import type { Graph, Node, Outcome, Wire } from "./graph";

export const W = 236;
const HEAD = 42;
const ROW = 28;
const CABLES = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)"];

const jackIn = (n: Node, slot: number) => ({ x: n.x, y: n.y + HEAD + 14 + slot * ROW });
const jackOut = (n: Node) => ({ x: n.x + W, y: n.y + HEAD / 2 });
/** Cables hang a little, the way real ones do. */
const cable = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  const d = Math.hypot(b.x - a.x, b.y - a.y);
  const pull = Math.max(34, Math.min(130, Math.abs(b.x - a.x) * 0.5));
  const sag = Math.min(58, 12 + d * 0.1);
  return `M${a.x},${a.y}C${a.x + pull},${a.y + sag} ${b.x - pull},${b.y + sag} ${b.x},${b.y}`;
};

export function summary(r: Outcome | undefined): string {
  if (!r) return "";
  if (r.state === "running") return "Asking Claude…";
  if (r.state !== "done") return r.reason;
  return r.items.length === 0 ? "Nothing came out" : `${r.items.length} ${r.items.length === 1 ? "item" : "items"}`;
}

interface Props { graph: Graph; results: Map<string, Outcome>; picked: string | null; onPick: (id: string | null) => void; onMove: (id: string, x: number, y: number) => void; onWire: (w: Wire) => void; onUnwire: (w: Wire) => void; onDelete: (id: string) => void }

export function Canvas({ graph, results, picked, onPick, onMove, onWire, onUnwire, onDelete }: Props) {
  const board = useRef<HTMLDivElement>(null);
  const [pan, setPan] = useState({ x: 0, y: 0, z: 1 });
  const [loose, setLoose] = useState<{ from: string; x: number; y: number } | null>(null);
  const [near, setNear] = useState<{ to: string; slot: number } | null>(null);
  const grab = useRef<{ kind: "pan" | "node"; id?: string; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);
  const by = new Map(graph.nodes.map((n) => [n.id, n]));

  const fit = () => {
    const r = board.current?.getBoundingClientRect();
    if (!r || !graph.nodes.length) return;
    const x0 = Math.min(...graph.nodes.map((n) => n.x));
    const x1 = Math.max(...graph.nodes.map((n) => n.x)) + W;
    const y0 = Math.min(...graph.nodes.map((n) => n.y));
    const y1 = Math.max(...graph.nodes.map((n) => n.y)) + 190;
    const z = Math.max(0.35, Math.min(1, (r.width - 56) / (x1 - x0), (r.height - 56) / (y1 - y0)));
    setPan({ z, x: (r.width - (x1 - x0) * z) / 2 - x0 * z, y: (r.height - (y1 - y0) * z) / 2 - y0 * z });
  };
  const ids = graph.nodes.map((n) => n.id).join();
  const first = useRef("");
  // Refit when a different workflow opens, not on every added block.
  useEffect(() => { const start = ids.split(",")[0]; if (first.current !== start) { first.current = start; fit(); } });
  useEffect(() => { const ro = new ResizeObserver(fit); if (board.current) ro.observe(board.current); return () => ro.disconnect(); }, [ids]);

  // React listens for wheel passively, so zooming needs its own listener to stop the page scrolling.
  useEffect(() => {
    const el = board.current!;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      setPan((p) => { const z = Math.max(0.35, Math.min(1.6, p.z * Math.exp(-e.deltaY * 0.003))); const k = z / p.z; const mx = e.clientX - r.left; const my = e.clientY - r.top; return { z, x: mx - (mx - p.x) * k, y: my - (my - p.y) * k }; });
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  const world = (e: React.PointerEvent) => { const r = board.current!.getBoundingClientRect(); return { x: (e.clientX - r.left - pan.x) / pan.z, y: (e.clientY - r.top - pan.y) / pan.z }; };
  const closest = (p: { x: number; y: number }, from: string) => {
    let best: { to: string; slot: number } | null = null;
    let far = 46;
    for (const n of graph.nodes) if (n.id !== from) BLOCKS[n.kind].inputs.forEach((_, slot) => { const j = jackIn(n, slot); const d = Math.hypot(j.x - p.x, j.y - p.y); if (d < far) { far = d; best = { to: n.id, slot }; } });
    return best;
  };

  const down = (e: React.PointerEvent, id?: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    board.current!.setPointerCapture(e.pointerId);
    const n = id ? by.get(id)! : null;
    grab.current = { kind: n ? "node" : "pan", id, sx: e.clientX, sy: e.clientY, ox: n ? n.x : pan.x, oy: n ? n.y : pan.y, moved: false };
  };
  const move = (e: React.PointerEvent) => {
    if (loose) { const p = world(e); setLoose({ ...loose, ...p }); setNear(closest(p, loose.from)); return; }
    const g = grab.current;
    if (!g) return;
    const dx = e.clientX - g.sx;
    const dy = e.clientY - g.sy;
    if (!g.moved && Math.hypot(dx, dy) < 4) return;
    g.moved = true;
    if (g.kind === "pan") setPan((p) => ({ ...p, x: g.ox + dx, y: g.oy + dy }));
    else onMove(g.id!, Math.round(g.ox + dx / pan.z), Math.round(g.oy + dy / pan.z));
  };
  const up = () => {
    if (loose) { if (near) onWire({ from: loose.from, ...near }); setLoose(null); setNear(null); }
    else if (grab.current && !grab.current.moved) onPick(grab.current.id ?? null);
    grab.current = null;
  };

  return (
    <div className="board" ref={board} onPointerDown={(e) => down(e)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div className="world" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${pan.z})` }}>
        {graph.nodes.map((n) => {
          const b = BLOCKS[n.kind];
          const r = results.get(n.id);
          const text = r?.state === "done" ? r.items.slice(0, 4).map((x) => x.slice(0, 160)) : [];
          return (
            <div key={n.id} className={`node ${n.kind} ${r?.state ?? ""} ${picked === n.id ? "picked" : ""}`} style={{ left: n.x, top: n.y, width: W }} tabIndex={0} role="button" aria-pressed={picked === n.id} aria-label={`${b.name}. ${summary(r)}`}
              onPointerDown={(e) => down(e, n.id)} onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onPick(n.id); }
                if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); onDelete(n.id); }
                const d = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] }[e.key];
                if (d) { e.preventDefault(); onMove(n.id, n.x + d[0], n.y + d[1]); }
              }}>
              <div className="n-head"><strong>{b.name}</strong><span>{summary(r?.state === "done" ? r : undefined)}</span></div>
              {b.inputs.length > 1 && <div className="n-in">{b.inputs.map((i) => <span key={i}>{i}</span>)}</div>}
              <div className="n-body">{r?.state === "done" ? text.map((t, i) => <p key={i}>{t}</p>) : <p className={r?.state === "error" ? "bad" : "quiet"}>{summary(r)}</p>}</div>
            </div>
          );
        })}
        <svg className="cables" width="1" height="1" aria-hidden="true">
          {graph.wires.map((w) => { const a = by.get(w.from)!; const b = by.get(w.to)!; const d = cable(jackOut(a), jackIn(b, w.slot)); const c = CABLES[graph.nodes.indexOf(a) % CABLES.length]; return (
            <g key={`${w.to}${w.slot}`} className="cable"><path className="edge" d={d} /><path d={d} stroke={c} /><path className="grab" d={d} onPointerDown={(e) => { e.stopPropagation(); onUnwire(w); board.current!.setPointerCapture(e.pointerId); setLoose({ from: w.from, ...world(e) }); }} /></g>); })}
          {loose && <path className="loose" d={cable(jackOut(by.get(loose.from)!), near ? jackIn(by.get(near.to)!, near.slot) : loose)} stroke={CABLES[graph.nodes.indexOf(by.get(loose.from)!) % CABLES.length]} />}
        </svg>
        {graph.nodes.map((n) => <div key={n.id}>
          {BLOCKS[n.kind].inputs.map((_, slot) => { const j = jackIn(n, slot); return <i key={slot} className={`jack ${near?.to === n.id && near.slot === slot ? "near" : ""} ${loose && loose.from !== n.id ? "open" : ""}`} style={{ left: j.x, top: j.y }} />; })}
          <i className="jack out" style={{ left: jackOut(n).x, top: jackOut(n).y }} title="Drag to another block" onPointerDown={(e) => { e.stopPropagation(); board.current!.setPointerCapture(e.pointerId); setLoose({ from: n.id, ...world(e) }); }} />
        </div>)}
      </div>
      <div className="zoom" onPointerDown={(e) => e.stopPropagation()}><button type="button" onClick={fit}>Fit to view</button></div>
    </div>
  );
}
