# Marketfit prototype

One-week experiment: is deciding each month fun? A solo Daily Challenge in the browser against 5 bot rivals.

Live (private until shared): https://claude.ai/artifact/TeewPQvAWZ69hjfur6z88o

## Files
- `sim.js`: the whole game engine. Deterministic and seeded, shared by the browser and Node.
- `index.html`: mobile-first UI. Saves progress in the browser.
- `balance.js`: plays all-bot matches and prints win rates per strategy. `node balance.js 1000` (add `--random` to include a random bot).
- `sweep.js`: tries combinations of tuning values. `node sweep.js "{\"mW\":[1,1.5]}" 300`
- `serve.js`: local server for playtesting. `node serve.js`, then open http://localhost:5173

## Tuning knobs (`TUNE` in sim.js)
`fitPow`/`offerPow` (how hard falling short of buyer expectations hurts), `cheapW` (diminishing returns from pricing below what a segment expects), `broad`/`focus` (marketing reach), `upkeep`, `adopt` (new buyers per month), `gW`/`mW` (growth vs margin weight in valuation).

## Balance at last run (1,000 matches)
Product perfectionist 24%, trust specialist 23%, aggressive marketer 23%, balanced 19%, low-cost 6%, research-led 5%. A random-play bot averages rank 5.5 of 6.

## Reading tester results
Testers paste their result, which ends with a line like `Playtest code: P2·R3·U7·P1·O2·E71·M14·YSN`:
- `P2`: starting position (A affordable, P premium, S simple, T trusted) and final rank
- `R3`: research projects (pulse, study, intel)
- `U7`: upgrades (quality, design, service, efficiency)
- `P1`: investor pitches · `O2`: offers accepted · `E71`: % of the company they still own
- `M14`: average marketing spend per month, $K
- `YSN`: answers to "choices mattered?", "understood why?", "play tomorrow?" (Yes / Somewhat / No, `-` = skipped)
- An optional `Note:` line follows with their free-text comment.

## Kill criterion
Get 6–8 people to play. If fewer than half come back to the Daily Challenge on their own for 3 days, stop or rethink.
