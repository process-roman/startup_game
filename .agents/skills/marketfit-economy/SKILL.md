---
name: marketfit-economy
description: "Analyze or tune Marketfit’s business simulation, pricing, adoption, churn, marketing, upgrades, competitor AI or founder-stake score. Reproduce Orbit’s two month-five branches, check shopper accounting, and compare strategy balance across markets and seeds."
---

# Marketfit economy

An attractive strategy should have an understandable trade-off. Preserve the founder’s end-of-season stake as the winning score unless the user explicitly changes that rule. Keep purchases, paid visibility and research rewards independent of in-game outcomes.

## Establish evidence

1. State the question and the metric. Distinguish growth, profit, cash, market share, valuation, ownership and stake. For a review request, report findings before proposing changes. For an implementation request, preserve a comparable baseline.
2. Find `Startup game/prototype`. Read the relevant sections of `sim.js`, the corresponding tests and `README.md`. Follow the current engine’s decision validation, events and project completion timing.
3. Use Node.js 24 or newer. Run the bundled script from the repository root by passing its path to Node.

```sh
node .agents/skills/marketfit-economy/scripts/orbit.cjs .
```

It reads the repository simulator and runs two choices on copies of the same month-four save. It tests reproducibility, customer accounting and displayed baseline values. The reference is commit `a92c6be`. A difference may be intentional when changing rules. Explain it before updating reference values. To inspect a deliberate change, add `--observe` after the root path. Accounting and determinism checks still apply.

## Choose an experiment

- **Map or reporting change** — Keep all decisions and seeds fixed. Check identical histories and rankings with the old and new display. Check the full-precision net change before rounding, including arrivals, exits and switches.
- **Single decision** — Clone identical states and hold rival decisions constant. Change one input. Compare the immediate result and later months. Record any validation that dropped a project or constrained a budget. The two bundled Orbit scenarios vary several inputs, so they cannot isolate price sensitivity.
- **Economy or bot change** — Run `node --test game.test.js` and compare `node balance.js 1000` on the baseline and candidate from the prototype directory. Include `node balance.js 1000 --random` when assessing a random seat. Use `node stress.js` for end-of-season pricing and temporary discounts. Choose smaller runs for exploration and label them accordingly.
- **A dominant strategy** — Break results down by industry, seat and starting position. Check independent seeds before recommending a change. Keep one cohort separate for validation. Describe sample size, uncertainty, average rank, stake and distress as well as wins.

## Interpret the reference

In the Developer tools scenario, Orbit begins month five with 6,352 customers. Win switchers finishes at 7,905 with about $22.2K profit. Sell premium finishes at 4,079 with about $71.1K profit. Compare both the customer movement and financial outcome. A single seed demonstrates a trade-off. Use broader experiments to evaluate balance.

Report the hypothesis, the test design, observed differences, caveats and recommendation. If the rules changed, identify effects on saved games, Daily comparability, private rooms and historical playback. Use player studies to assess human understanding and willingness to return.
