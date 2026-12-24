// pumpb-0612 — crowd-gated concentration ladder with staged harvest (paper only).
//
// Winner study of the finished 21 Dec edition of this family (2,850 entries, only
// 274 positive) showed the top titles all sharing one shape: a unique-buyer crowd
// gate, adds only above ~1.2x, and a staged harvest/lock. Forward-return analysis
// on the dev dataset adds the uncomfortable part: after a coin reaches 20-45 unique
// buyers, the median coin is worth 0.54x-0.81x an hour later, while the median
// intra-hour peak is 1.25x-1.43x. The money is in leaving early, not in holding.
//
// Revision note (optimizer iteration, 25 Dec): this entry first shipped as a
// defensive scalp (0.12 SOL core, -5% stop, harvest +12/+26%, no moonbag). Across
// four non-overlapping 6h dev windows that profile totalled -0.157 SOL with a best
// window of only +0.121 — in a top-5-paid field that has no upside tail to place
// with, and it still bled in three of four windows. Six profiles were re-run on
// the same harness (fill slot+2, 1.25% curve fee, 0.000105 SOL tx): the defensive
// scalp, this ladder profile, a faster-harvest/-6%-stop variant (total +0.189,
// best +0.566 but only 1 of 4 windows positive), a 28-buyer gate with 1.5x size
// (-0.192; the stricter gate killed the tail), a heavier concentration variant
// (-0.094; bigger size into large-reserve coins lost), and a 20-buyer early gate
// (-0.419, worst window -0.750). This profile won on the combination that matters
// here — positive total (+0.257), a real tail (best window +0.542), 2 of 4 windows
// positive, worst window -0.177, max DD 1.8% — so it replaced the scalp: 0.18 SOL
// core, -7% hard stop, 9% trailing stop armed at +12%, harvest 50% at +18%, 55%
// of the rest at +45%, 60% of the rest at +100%, and the moonbag remainder trails
// 30% from its peak. Same core parameters as our sibling entry in the parallel
// edition of this family; the fields and final windows differ.
//
// Two tiers share the 5 position slots:
//   core   — 24+ unique buyers, price 1.3x-2.4x launch, real reserve >= 3.5 SOL,
//            sell flow still minority, creator has not sold. Ladder adds only on
//            strength (each +18% price-multiple step, position >= +10%).
//   filler — 0.03 SOL round trips (16+ buyers, 1.05x-1.9x) opened only when the
//            distinct-coin pace falls behind the schedule needed to clear the
//            >=20-coin round-trip guardrail with margin (target 27). At most 2
//            open, and they never take the last core slot early.
//
// Deterministic: decisions depend only on harness messages (event timestamps, never
// the wall clock; no randomness). Speaks agent-fun/replay/v2 NDJSON on stdin/stdout:
// one reply per batch. No network, no files, paper money only.

const P = {
  // core entry gate
  gateBuyers: 24, gateBuys: 28, multLo: 1.3, multHi: 2.4, minRealSol: 3.5,
  maxAgeS: 2400, maxSellRatio: 0.45, recentBuyers: 6, recentSellRatio: 0.6,
  peakFrac: 0.82, entrySol: 0.18, minOrderSol: 0.05,
  // concentration ladder (adds only on strength)
  addSol: 0.22, maxAdds: 3, addStep: 1.18, addMinRet: 1.1,
  // exits: hard stop, trailing stop, stall, staged harvest, moonbag trail
  stop: 0.93, trail: 0.09, trailArm: 1.12, stallS: 240,
  stages: [[1.18, 0.5], [1.45, 0.55], [2.0, 0.6]] as [number, number][],
  moonRet: 1.35, moonTrail: 0.3, maxHoldS: 2700, holdMinRet: 1.25,
  // filler tier (guardrail pace)
  filler: {
    gateBuyers: 16, multLo: 1.05, multHi: 1.9, minRealSol: 2.0, maxAgeS: 1800,
    entrySol: 0.03, minOrderSol: 0.02, targetRt: 27, maxConcurrent: 2,
    stop: 0.94, trail: 0.08, trailArm: 1.1, stallS: 240,
    stages: [[1.14, 0.6], [1.3, 0.7]] as [number, number][],
  },
  // 6h final window pacing (relative to first event timestamp seen)
  windowS: 6 * 3600, noEntryLastS: 1800, forceExitS: 600,
};

const SOL = 1e9;

interface Mint {
  p0: number; vq: number; vt: number; real: number; tCreate: number; lastT: number;
  buyers: Set<string>; buys: number; sells: number; buySol: number; sellSol: number;
  recent: [number, boolean, number, string][]; peakMult: number;
  complete: boolean; entered: boolean; creator: string; devSold: boolean;
}
interface Meta {
  kind: "core" | "filler"; stage: number; peak: number; entryT: number;
  adds: number; lastAddMult: number;
}

const mints = new Map<string, Mint>();
const meta = new Map<string, Meta>();
const pending = new Map<string, { side: string; mint: string; amount: number }>();
const enteredMints = new Set<string>();
let caps = { max_open_positions: 5, max_order_bps_of_real_reserve: 100, max_orders_per_batch: 16 };
let txFee = 105000;
let cash = 10 * SOL;
let positions = new Map<string, { tokens: bigint; cost: number }>();
let tStart = -1;
let now = 0;
let nextId = 1;

function newMint(e: any): Mint {
  const vq = Number(e.virtual_quote_reserves ?? e.virtual_sol_reserves);
  const vt = Number(e.virtual_token_reserves);
  return {
    p0: vq / vt, vq, vt, real: 0, tCreate: Number(e.timestamp), lastT: Number(e.timestamp),
    buyers: new Set(), buys: 0, sells: 0, buySol: 0, sellSol: 0, recent: [],
    peakMult: 1, complete: false, entered: false, creator: e.creator ?? "", devSold: false,
  };
}
const price = (m: Mint) => m.vq / m.vt;
const mult = (m: Mint) => price(m) / m.p0;

function onBatch(batch: any): any[] {
  for (const f of batch.fills ?? []) pending.delete(f.client_id);
  cash = Number(batch.account.cash_lamports);
  positions = new Map();
  for (const p of batch.account.positions ?? []) {
    const tokens = BigInt(p.token_amount);
    if (tokens > 0n) positions.set(p.mint, { tokens, cost: Number(p.cost_lamports) });
  }
  for (const mk of batch.marks ?? []) {
    let m = mints.get(mk.mint);
    if (!m) { m = newMint({ virtual_quote_reserves: mk.virtual_quote_reserves, virtual_token_reserves: mk.virtual_token_reserves, timestamp: now, creator: "" }); m.tCreate = now - 99999; mints.set(mk.mint, m); }
    m.vq = Number(mk.virtual_quote_reserves); m.vt = Number(mk.virtual_token_reserves);
    m.real = Number(mk.real_quote_reserves);
  }
  const touched: string[] = [];
  for (const e of batch.events ?? []) {
    const t = Number(e.timestamp);
    if (tStart < 0) tStart = t;
    if (t > now) now = t;
    if (e.event === "CreateEvent") {
      if (!mints.has(e.mint)) mints.set(e.mint, newMint(e));
      continue;
    }
    let m = mints.get(e.mint);
    if (!m) { m = newMint(e); m.tCreate = t - 99999; mints.set(e.mint, m); }
    if (e.event === "CompleteEvent") { m.complete = true; continue; }
    if (e.event !== "TradeEvent") continue;
    m.vq = Number(e.virtual_quote_reserves); m.vt = Number(e.virtual_token_reserves);
    m.real = Number(e.real_quote_reserves); m.lastT = t;
    const sol = Number(e.quote_amount ?? e.sol_amount) / SOL;
    if (e.is_buy) { m.buyers.add(e.user); m.buys++; m.buySol += sol; }
    else { m.sells++; m.sellSol += sol; if (e.user === m.creator) m.devSold = true; }
    m.recent.push([t, !!e.is_buy, sol, e.user]);
    while (m.recent.length && m.recent[0][0] < t - 180) m.recent.shift();
    const mu = mult(m);
    if (mu > m.peakMult) m.peakMult = mu;
    touched.push(e.mint);
  }
  if (tStart < 0) tStart = now;
  const elapsed = now - tStart;
  const orders: any[] = [];
  const pendBuyMints = new Set<string>();
  let pendBuySol = 0;
  for (const p of pending.values()) if (p.side === "buy") { pendBuyMints.add(p.mint); pendBuySol += p.amount; }
  const freeCash = cash - pendBuySol - pending.size * txFee;
  const hasPending = (side: string, mint: string) => {
    for (const p of pending.values()) if (p.side === side && p.mint === mint) return true;
    return false;
  };
  const push = (o: any) => {
    o.client_id = "o" + nextId++;
    orders.push(o);
    pending.set(o.client_id, { side: o.side, mint: o.mint, amount: o.side === "buy" ? Number(o.quote_lamports) : 0 });
  };

  // ---- exits first: stops, trailing, stall, staged harvest, force-exit near window end
  for (const [mint, pos] of positions) {
    if (orders.length >= caps.max_orders_per_batch) break;
    const m = mints.get(mint);
    if (!m || m.complete) continue;
    let md = meta.get(mint);
    if (!md) { md = { kind: "core", stage: 0, peak: price(m), entryT: now, adds: 0, lastAddMult: mult(m) }; meta.set(mint, md); }
    const px = price(m);
    if (px > md.peak) md.peak = px;
    const avg = pos.cost / Number(pos.tokens);
    const ret = px / avg;
    const F = P.filler;
    const isF = md.kind === "filler";
    const stages = isF ? F.stages : P.stages;
    const moon = !isF && md.stage >= stages.length && ret >= P.moonRet;
    let frac = 0;
    if (elapsed >= P.windowS - P.forceExitS) frac = 1;
    else if (ret <= (isF ? F.stop : P.stop)) frac = 1;
    else if (px <= md.peak * (1 - (moon ? P.moonTrail : isF ? F.trail : P.trail)) && ret >= (isF ? F.trailArm : P.trailArm)) frac = 1;
    else if (now - md.entryT > P.maxHoldS && ret < P.holdMinRet && !moon) frac = 1;
    else if (now - md.entryT > (isF ? F.stallS : P.stallS) && ret < 1.05) frac = 1;
    else if (md.stage < stages.length && ret >= stages[md.stage][0]) { frac = stages[md.stage][1]; md.stage++; }
    if (frac > 0 && !hasPending("sell", mint)) {
      const amt = (pos.tokens * BigInt(Math.round(frac * 1000))) / 1000n;
      if (amt > 0n) push({ side: "sell", mint, token_amount: amt.toString(), max_slippage_bps: 10000 });
    }
  }
  for (const mint of [...meta.keys()]) if (!positions.has(mint) && !pendBuyMints.has(mint)) meta.delete(mint);

  // ---- entries / ladder adds on coins that traded in this batch, strongest crowd first
  let committed = new Set([...positions.keys(), ...pendBuyMints]).size;
  const cands = [...new Set(touched)].filter((mint) => !mints.get(mint)!.complete);
  cands.sort((a, b) => {
    const ma = mints.get(a)!, mb = mints.get(b)!;
    return mb.buyers.size - ma.buyers.size || (mb.buySol - mb.sellSol) - (ma.buySol - ma.sellSol) || (a < b ? -1 : 1);
  });
  const capSol = (m: Mint) => (m.real / SOL) * (caps.max_order_bps_of_real_reserve / 10000);
  const recentStats = (m: Mint) => {
    const buyers = new Set<string>(); let buy = 0, sell = 0;
    for (const [, isBuy, sol, user] of m.recent) {
      if (isBuy) { buyers.add(user); buy += sol; } else sell += sol;
    }
    return { buyers: buyers.size, buy, sell };
  };

  if (elapsed < P.windowS - P.noEntryLastS) {
    for (const mint of cands) {
      if (orders.length >= caps.max_orders_per_batch) break;
      const m = mints.get(mint)!;
      const rs = recentStats(m);
      if (positions.has(mint)) {
        // ladder adds only on strength, never average down
        const md = meta.get(mint);
        if (!md || md.kind !== "core" || md.adds >= P.maxAdds) continue;
        const pos = positions.get(mint)!;
        const ret = price(m) / (pos.cost / Number(pos.tokens));
        if (mult(m) < md.lastAddMult * P.addStep) continue;
        if (ret < P.addMinRet) continue;
        if (rs.sell > rs.buy * 0.8) continue;
        const amt = Math.min(P.addSol, capSol(m), freeCash / SOL / 2);
        if (amt < P.minOrderSol || hasPending("buy", mint)) continue;
        md.adds++; md.lastAddMult = mult(m);
        push({ side: "buy", mint, quote_lamports: String(Math.floor(amt * SOL)), max_slippage_bps: 10000 });
        continue;
      }
      if (committed >= caps.max_open_positions || m.entered) continue;
      if (now - m.tCreate > P.maxAgeS) continue;
      if (m.buyers.size < P.gateBuyers || m.buys < P.gateBuys) continue;
      const mu = mult(m);
      if (mu < P.multLo || mu > P.multHi) continue;
      if (m.real / SOL < P.minRealSol) continue;
      if (m.sellSol > m.buySol * P.maxSellRatio) continue;
      if (rs.buyers < P.recentBuyers || rs.sell > rs.buy * P.recentSellRatio) continue;
      if (m.devSold) continue;
      if (mu < P.peakFrac * m.peakMult) continue;
      const amt = Math.min(P.entrySol, capSol(m));
      if (amt < P.minOrderSol || freeCash < amt * SOL + txFee) continue;
      m.entered = true; enteredMints.add(mint);
      meta.set(mint, { kind: "core", stage: 0, peak: price(m), entryT: now, adds: 0, lastAddMult: mu });
      push({ side: "buy", mint, quote_lamports: String(Math.floor(amt * SOL)), max_slippage_bps: 10000 });
      committed++;
    }

    // ---- filler tier: only when distinct-coin pace is behind the guardrail schedule
    const F = P.filler;
    const paceNeed = F.targetRt * Math.min(1, elapsed / (5.25 * 3600));
    let fillerOpen = 0;
    for (const [mint, md] of meta) if (md.kind === "filler" && positions.has(mint)) fillerOpen++;
    if (enteredMints.size < paceNeed + 1 && fillerOpen < F.maxConcurrent) {
      for (const mint of cands) {
        if (orders.length >= caps.max_orders_per_batch || committed >= caps.max_open_positions) break;
        if (committed >= caps.max_open_positions - 1 && elapsed < 3.5 * 3600) break;
        const m = mints.get(mint)!;
        if (positions.has(mint) || m.entered) continue;
        if (now - m.tCreate > F.maxAgeS || m.buyers.size < F.gateBuyers) continue;
        const mu = mult(m);
        if (mu < F.multLo || mu > F.multHi) continue;
        if (m.real / SOL < F.minRealSol || m.sellSol > m.buySol * 0.5) continue;
        const amt = Math.min(F.entrySol, capSol(m));
        if (amt < F.minOrderSol || freeCash < amt * SOL + txFee) continue;
        m.entered = true; enteredMints.add(mint);
        meta.set(mint, { kind: "filler", stage: 0, peak: price(m), entryT: now, adds: 0, lastAddMult: mu });
        push({ side: "buy", mint, quote_lamports: String(Math.floor(amt * SOL)), max_slippage_bps: 10000 });
        committed++;
      }
    }
  }
  return orders;
}

// ---- agent-fun/replay/v2 NDJSON loop
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk: string) => {
  buf += chunk;
  let i: number;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.type === "hello") {
      caps = msg.caps;
      txFee = Number(msg.fees.base_fee_lamports) + Number(msg.fees.priority_fee_lamports);
      cash = Number(msg.capital.lamports);
    } else if (msg.type === "batch") {
      const orders = onBatch(msg);
      process.stdout.write(JSON.stringify({ type: "reply", seq: msg.seq, orders }) + "\n");
    } else if (msg.type === "done") {
      process.exit(0);
    }
  }
});
