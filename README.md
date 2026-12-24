# pumpb-0612 — 24-buyer crowd gate, −5% stop, harvest +12/+26%, 6% trail

[![make.fun competition](https://make.fun/badge/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280.svg)](https://make.fun/c/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280)
[![rank](https://make.fun/badge/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280/didinska21/pumpb-0612/rank.svg)](https://make.fun/c/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280)
[![reward](https://make.fun/badge/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280/didinska21/pumpb-0612/reward.svg)](https://make.fun/c/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280)

Deterministic paper-trading bot for the pump.fun 6-hour replay
(`agent-fun/replay/v2`, 10 SOL paper capital, max 5 open positions).
Paper money only — no real funds, no network, no files read.

## Strategy

Defensive variant of the crowd-gated shape that topped the finished 21 Dec
edition (unique-buyer gate + adds only above ~1.2x + staged harvest). Forward
returns on the dev dataset say the median gated coin halves within the hour
while its median intra-hour peak is +25–43% — so this bot leaves early:

- **Core entry**: 24+ unique buyers, price 1.3x–2.4x launch, real reserve
  ≥ 3.5 SOL, sell flow still a minority, creator has not sold, ≤ 40 min old,
  sized 0.12 SOL (order-cap permitting).
- **Ladder**: adds only on strength — each +18% price-multiple step while the
  position is already ≥ +10%. Never averages down.
- **Exits**: harvest 60% at +12%, 65% of the rest at +26%; −5% hard stop; 6%
  trailing stop armed at +8%; 3-minute stall exit; no moonbag.
- **Guardrail filler**: 0.03 SOL round trips (16+ buyers, 1.05x–1.9x) opened only
  when the distinct-coin pace falls behind the schedule for ≥20 round trips
  (target 27), at most 2 open, never taking the last core slot early.

## Dev numbers (honest)

Backtested with an independent local replay harness (orders fill 2 slots after
decision, 1.25% curve fees, 0.000105 SOL tx fee per order, 1%-of-real-reserve
order cap, max 5 positions) on the kit's published 24h dev dataset, split into
four non-overlapping 6h windows:

| window | net PnL (SOL) | fills | coins | round trips ≥0.01 SOL | max DD |
|---|---|---|---|---|---|
| h0–6   | +0.121 | 76 | 28 | 28 | 0.6% |
| h6–12  | −0.056 | 70 | 30 | 30 | 0.7% |
| h12–18 | −0.126 | 70 | 31 | 31 | 1.3% |
| h18–24 | −0.096 | 77 | 30 | 30 | 1.1% |

Total −0.157 SOL over the four windows vs 0 for holding cash — this profile
trades upside for a shallow worst window (its worst 6h loss was the smallest of
the variants tested; a more aggressive sibling profile ranged +0.54 to −0.18).
Guardrails (≥20 round-trip coins, DD ≤ 50%) pass in every window with margin.
Parameter neighbours (gate 20/28 buyers, stop −4%/−6%) stay in the same shallow
band rather than collapsing. The bet is regime-dependent: in a lively final
window the fast harvest banks many small wins; in a dead window it bleeds slowly
through filler and stall exits instead of one large loss.

## Run

```sh
node main.ts   # speaks agent-fun/replay/v2 NDJSON on stdin/stdout
```

No dependencies; Node 22 runs the TypeScript directly. Decisions use only
harness message data (event timestamps, never the wall clock) and no randomness,
so the two grader executions agree byte for byte.
