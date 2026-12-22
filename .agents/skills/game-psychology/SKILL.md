---
name: game-psychology
description: "Evaluate or design Marketfit’s onboarding, player motivation, sense of ownership, strategic feedback, fair competition, progression, recovery after setbacks and voluntary replay. Use for engagement or retention questions, player studies and interpreting Marketfit playtest codes."
---

# Game Psychology

Help a founder make a prediction, see the consequence and decide what to try next. Measure a player's ability to learn and choose freely. Keep the game enjoyable to leave and return to.

## Choose the evidence

- For a design review, trace the relevant screen in `Startup game/prototype/game.js` and the corresponding outcome in `sim.js`. Check the running build when available. Identify whether evidence comes from the live game, a prototype, code, or a player observation. Separate facts from hypotheses.
- For a requested change, identify the smallest intervention that addresses the observed problem. Preserve the existing scoring and purchasing rules unless asked to change them. Verify the affected flow and run `node --test game.test.js` in the prototype directory after integration changes.
- For player research, use [the session guide](references/session.md). Analyze supplied results with the script below. When no human observations exist, provide a testable prediction and a study plan. Never invent player reactions.

## Trace a decision

Start with the moment in question. Include the following checkpoints when reviewing a full season.

| Moment | What to examine | What to try if understanding breaks down |
| --- | --- | --- |
| First visit | Can the player find their company, identify the goal and name a first move? | Emphasize their chosen name, one planning action and the value of the equity they own. |
| Before committing | Can they predict a benefit and a cost of a pricing, marketing or product decision? | Surface the target customer, cost and completion month. Keep uncertain demand uncertain. |
| Monthly reveal | Can they distinguish new buyers, returning customers, switches and exits? | Pair the largest observed change with a brief explanation from the report. Allow pause, skip and reduced motion. |
| Progress | Does the player understand why their building changed or stayed the same? | Separate this month's crowd change from the three-month sustained-share milestone. |
| Setback | Can a player who loses customers identify a plausible next move? | Show an observed rival transfer and an affordable alternative. Use existing what-if comparisons where available. |
| Season end | Can they explain their rank and choose a reason to replay? | Connect ownership and valuation to stake. Offer a voluntary retry, Yearbook review or clean stopping point. |

For visual clarity, consult the sibling Marketfit Districts skill. For economic claims, consult Marketfit Economy. Keep competition fair in private seasons by using only information disclosed to the viewer.

## Use the Orbit comparison

Run the companion skill's `scripts/orbit.cjs` from the repository root if available. In the original reference, Orbit starts at 6,352 customers. Win switchers grows to 7,905 with $22.2K profit. Sell premium falls to 4,079 with $71.1K profit and a higher stake. These strategies differ in several decisions. Avoid attributing the entire difference to price.

If players equate the larger territory with winning, test placing profit and stake beside the customer change. Hold the simulated result fixed. Ask players to explain which company has more customers, which made more profit and what determines the winner. Check that the added information leaves movement readable.

## Analyze feedback

From the repository root, run the following with Node.js 24 or newer and a local text file of shared results or one raw code per line.

```sh
node .agents/skills/game-psychology/scripts/feedback.cjs < results.txt
```

Read the counts for choices mattered, understood the outcome and would play tomorrow. Keep skipped answers separate. Each code represents a submitted session. Identical codes can come from different players. Flag malformed entries and state the sample size. Treat stated intent separately from observed returns. Compare with usability observations and include early exits when collected.

## Recommend and verify

Prioritize up to three findings by likely player impact and evidence quality. For each, specify the moment, evidence, hypothesis, change, success measure and downside to watch. If players understand a bad outcome but feel it was unavoidable, investigate available decisions before adding more text.

Avoid loss threats, fabricated urgency, paid advantages and pressure to maintain a streak. Preserve the freedom to stop, skip animation, retry and learn without paying. Report any trade-off between replay, comprehension and frustration.
