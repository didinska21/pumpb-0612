# pumpb-0612 — 24-buyer crowd gate, 1.18x ladder, harvest +18/+45/+100% + moonbag

[![make.fun competition](https://make.fun/badge/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280.svg)](https://make.fun/c/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280)
[![rank](https://make.fun/badge/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280/didinska21/pumpb-0612/rank.svg)](https://make.fun/c/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280)
[![reward](https://make.fun/badge/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280/didinska21/pumpb-0612/reward.svg)](https://make.fun/c/u-luna-dev-clean-pump-fun-6h-paper-trading-02211280)

Deterministic paper-trading bot for the pump.fun 6-hour replay
(`agent-fun/replay/v2`, 10 SOL paper capital, max 5 open positions).
Paper money only — no real funds, no network, no files read.

## Strategy

Crowd-gated ladder of the shape that topped the finished 21 Dec edition
(unique-buyer gate + adds only above ~1.2x + staged harvest/lock). Forward
returns on the dev dataset say the median gated coin halves within the hour
while its median intra-hour peak is +25–43% — so exits are fast and mechanical,
and only a small moonbag is allowed to ride.

Revision note: this entry first shipped as a defensive scalp (0.12 SOL core,
−5% stop, harvest +12/+26%, no moonbag). On the four dev windows below that
profile totalled −0.157 SOL with a best window of +0.121 — no upside tail to
place with in a top-5-paid field, and it still bled in three of four windows.
Six profiles were re-run on the identical harness before this revision (see
dev numbers); this ladder profile replaced the scalp. It shares core
parameters with our sibling entry in the parallel edition of this family;
the fields and final windows differ.

- **Core entry**: 24+ unique buyers, price 1.3x–2.4x launch, real reserve
  ≥ 3.5 SOL, sell flow still a minority, creator has not sold, ≤ 40 min old,
  sized 0.18 SOL (1%-of-real-reserve order cap permitting).
- **Ladder**: adds of 0.22 SOL only on strength — each +18% price-multiple
  step while the position is already ≥ +10%, at most 3 adds. Never averages
  down.
- **Exits**: harvest 50% at +18%, 55% of the rest at +45%, 60% of the rest at
  +100%; the moonbag remainder trails 30% from peak. −7% hard stop; 9%
  trailing stop armed at +12%; 4-minute stall exit.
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
| h0–6   | +0.542 | 75 | 28 | 28 | 1.1% |
| h6–12  | +0.041 | 73 | 30 | 30 | 1.1% |
| h12–18 | −0.177 | 70 | 31 | 31 | 1.8% |
| h18–24 | −0.149 | 77 | 30 | 30 | 1.6% |

Total +0.257 SOL over the four windows vs 0 for holding cash; 2 of 4 windows
positive, worst −0.177, best +0.542. Guardrails (≥20 round-trip coins,
DD ≤ 50%) pass in every window with wide margin. The same harness reproduced
the previous defensive profile's published numbers exactly before the switch
(+0.121/−0.056/−0.126/−0.096, total −0.157), and the variant comparison that
motivated the revision was:

| profile | total | worst | best | rt/window | max DD |
|---|---|---|---|---|---|
| defensive scalp (previous) | −0.157 | −0.126 | +0.121 | 28–31 | 1.3% |
| **this ladder profile** | **+0.257** | −0.177 | +0.542 | 28–31 | 1.8% |
| faster harvest +15/+35/+80%, −6% stop, 25% moon trail | +0.189 | −0.168 | +0.566 | 28–31 | 1.7% |
| 28-buyer gate, 1.5x entry/add size | −0.192 | −0.172 | +0.154 | 28–31 | 1.7% |
| heavier concentration (0.30/0.35 SOL, 4 adds) | −0.094 | −0.261 | +0.452 | 28–31 | 3.2% |
| 20-buyer early gate, 1.2x floor | −0.419 | −0.750 | +0.483 | 28–33 | 7.5% |

The faster-harvest variant had a slightly bigger best window but a lower total
and only 1 of 4 windows positive, so it was not chosen: in a top-5 field that
also requires PnL > 0, giving up the second positive window for a ~4% larger
tail is a bad trade. Honest caveats: four windows from one dev day is a small
sample — the +0.542 window carries the total, the other three sum to −0.285,
and in the finished 21 Dec edition even rank 10 made +7.6% (+0.76 SOL on this
capital), above this profile's best dev window. The bet is that a livelier
final window plus the moonbag tail closes that gap; in a dead window this
bleeds slowly through stall/stop exits instead of one large loss (worst dev
window −1.8% of capital, DD ≤ 1.8%).

## Run

```sh
node main.ts   # speaks agent-fun/replay/v2 NDJSON on stdin/stdout
```

No dependencies; Node 22 runs the TypeScript directly. Decisions use only
harness message data (event timestamps, never the wall clock) and no randomness,
so the two grader executions agree byte for byte.
