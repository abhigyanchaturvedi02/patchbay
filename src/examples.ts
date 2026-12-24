import type { Graph } from "./graph";

const n = (id: string, kind: Graph["nodes"][number]["kind"], x: number, y: number, settings = {}) => ({ id, kind, x, y, settings });

export const EXAMPLES: { name: string; graph: unknown }[] = [
  { name: "Meeting notes to a task list", graph: {
    nodes: [
      n("a", "text", 20, 40, { text: "Website catch-up, Tuesday\n\nThe new booking page is almost ready and everyone liked the shorter form.\nAsha will send the final photos by 14 January.\nWe talked about colours for a while and agreed to leave them alone.\nRohan needs to renew the domain before 3 February, it costs ₹1,150.\nMeera will write the opening hours page.\nHosting went up to ₹4,800 a year, so we should compare two other companies.\nNext meeting is on 21 January." }),
      n("b", "split", 210, 230, { by: "line" }), n("c", "keep", 400, 40, { mode: "has", words: "will, needs to, should" }), n("d", "rewrite", 590, 230, { template: "- [ ] {item}" }), n("e", "join", 780, 40, { with: "line", before: "To do" }),
      n("f", "find", 210, 430, { what: "money" }), n("g", "sum", 500, 430, { label: "Costs mentioned: ₹" }),
    ], wires: [{ from: "a", to: "b", slot: 0 }, { from: "b", to: "c", slot: 0 }, { from: "c", to: "d", slot: 0 }, { from: "d", to: "e", slot: 0 }, { from: "a", to: "f", slot: 0 }, { from: "f", to: "g", slot: 0 }] } },
  { name: "Long text to key points", graph: {
    nodes: [
      n("a", "text", 20, 40, { text: "A stock exchange matches people who want to buy with people who want to sell. Every order waits in a queue called the order book. The order book sorts orders by price first and by arrival time second. When a buyer's price meets a seller's price, the exchange makes a trade. Most of the time the best buyer and the best seller are a small distance apart. That distance is called the spread. Traders who post prices on both sides of the order book are called market makers. Market makers earn the spread, and in return they make it easy for others to trade at any moment. When market makers step back, the spread widens and prices jump around more. That is why a calm order book usually has many market makers competing on price. Lunch at the old trading floors was famously rushed." }),
      n("b", "keySentences", 300, 20, { count: "3" }), n("c", "rewrite", 500, 210, { template: "{n}. {item}" }), n("d", "join", 700, 20, { with: "line", before: "Key points" }),
      n("e", "split", 120, 300, { by: "word" }), n("f", "tally", 330, 420, { top: "6", common: "skip" }), n("g", "join", 640, 420, { with: "comma", before: "" }),
    ], wires: [{ from: "a", to: "b", slot: 0 }, { from: "b", to: "c", slot: 0 }, { from: "c", to: "d", slot: 0 }, { from: "a", to: "e", slot: 0 }, { from: "e", to: "f", slot: 0 }, { from: "f", to: "g", slot: 0 }] } },
  { name: "Who hasn’t replied yet", graph: {
    nodes: [
      n("a", "text", 20, 30, { text: "Invited: asha@club.test, rohan@club.test, meera@club.test, kabir@club.test, isha@club.test" }), n("b", "text", 20, 300, { text: "Replies so far\nFrom Rohan <rohan@club.test> yes!\nFrom Isha <isha@club.test> can't make it, sorry" }),
      n("c", "find", 320, 30, { what: "email" }), n("d", "find", 320, 300, { what: "email" }), n("e", "merge", 620, 150, { how: "only" }), n("f", "join", 900, 150, { with: "line", before: "Still waiting for" }),
    ], wires: [{ from: "a", to: "c", slot: 0 }, { from: "b", to: "d", slot: 0 }, { from: "c", to: "e", slot: 0 }, { from: "d", to: "e", slot: 1 }, { from: "e", to: "f", slot: 0 }] } },
];
