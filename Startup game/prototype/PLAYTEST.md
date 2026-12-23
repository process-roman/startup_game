# Marketfit Districts · First-time player study

**Decision to make** — Can a new founder read a crowded market and still recognize when a smaller business earns more? The working prediction is that at least 75% can identify their own company, the direction of customer change and the more profitable plan without help. Watch for players who confuse district size with the winning score.

This is a small usability study. Automated runs verify the study software. Only human sessions provide evidence about understanding and voluntary returns.

## Prepare a run

Use Node.js 24 or newer in the prototype directory. The game server and facilitator commands must share the same persistent `MARKETFIT_DB`. For remote sessions use a persistent server behind HTTPS and set `PUBLIC_URL` to its public origin before running both commands. Keep the build fixed throughout the study, including the simulator.

1. Start `node serve.js`. The default local address is [localhost:5173](http://localhost:5173).
2. Try [the rehearsal](http://localhost:5173/playtest.html) without a code. Try both presentation orders and still maps. Nothing is recorded. A localhost link works on the host computer only.
3. In a second terminal, run `node study.js invite pilot-01 8`. Choose a fresh build label for each group and a size of 6, 7 or 8. Save the private output outside the repository. This creates individual links and sends no invitations.
4. Recruit first-time volunteers, including software founders. Distribute one private link per person in numerical order. Odd slots see growth first and even slots see contraction first. Use separate browser profiles. Anyone with a link can answer or withdraw that entry, so never post links publicly. Avoid linking participant numbers to identifiable notes.
5. Keep the same origin, build and database available through the three following local calendar days. The report uses a conservative UTC cutoff that accommodates all time zones.

### Invitation draft

> Would you try a short map exercise for Marketfit, a startup strategy game? You’ll watch a market for five seconds, answer a few questions and compare two business plans. We’re testing how clearly the game explains itself. Use fictional details. You can stop or delete your answers at any time. There’s a separate optional choice to count Daily play over the next three days. Please keep your individual link private.

## During the session

- Give no hints about colors, scoring or the plans. Let the participant choose their device, confirm consent and choose animation or stills. The timed look can be seen once. Reloading moves to the current question, so flag technical problems separately.
- Before the participant selects an answer, invite them to describe what they saw in their own words. Record their first unprompted explanation separately from any interpretation. Note where they stopped. Honor the choice to stop.
- The first page asks for company, direction, rival and gray shoppers. The next page compares two real outcomes and asks for the larger customer base, higher profit, winning score, an optional next move and whether the participant received help. Each page locks when submitted. The explanation and both interactive replays come last.
- When a participant wants to try the game, let them choose a company and plan a turn. Ask what they expect to gain and what they might give up. After the turn, ask which movement they noticed and what they could afford to do next. Note whether they can find their HQ, inspect a rival and reach the next plan.
- At the end of Daily or Practice, the player may explicitly send the three existing feedback answers. Sending again replaces their previous set. The free-text season note, company name, decisions and private room data stay outside this submission.
- End the session without asking for a return visit. No reminders, streak rewards or compensation for returning.

Keep any additional notes private. Use one row per participant with their slot, build, device model, prediction, whether the next move was feasible, assistance, technical issues and where they stopped. Mark anything you did not observe as unknown.

## Read the results privately

```sh
node study.js report pilot-01
node study.js report pilot-01 --json
```

The CLI reads SQLite locally. There is no HTTP route to read the cohort. The JSON includes the optional written next move and raw choices. Do not publish either output. Deleting participation in the game removes the record and invalidates the invitation. Treat any separate exports, notes and backups accordingly.

| Measure | How to interpret it |
| --- | --- |
| Independent comprehension | Among first-time participants, count people who answered all three core questions correctly without help. A “not sure” answer misses the item. Incomplete sessions stay unknown. Six of eight meet the 75% threshold. |
| Diagnostic questions | Check rival, gray shoppers, customer comparison and scoring separately. Compare the two orders and still versus animated sessions. Review whether the suggested move was possible. |
| Three-day return | The day of consent is D0. A recorded return requires intentionally starting, resuming or playing the current Daily on that local date. Count each date at most once. Require all of D1, D2 and D3 for a participant to count. Four of eight meet the half threshold. |
| Missing evidence | The report shows the first-time denominator, opt-ins, early exits and unknowns. A day without a recorded Daily action after the window closes counts as no observed return for an opted-in browser. Opt-outs and invalid follow-up stay unknown. If unknowns could change the conclusion, the result is inconclusive. |
| Feedback | “Would play tomorrow” is intent. Compare it with recorded actions separately. Skipped questions and unsubmitted feedback are distinct. |

For a known device change, offline failure or prompted visit, mark that participant’s follow-up unknown with `node study.js missing pilot-01 3`, substituting the correct slot. The system cannot infer a person's motivation, recognize another browser or detect every missed network request.

**Facilitator key** — Each plan starts with Orbit at 6,352 customers. The $18 plan finishes with 7,905 customers, $22.2K monthly profit and $5.65M in founder stake. The $36 plan finishes with 4,079 customers, $71.1K monthly profit and $6.04M in stake. Pricing, targeting and project choices differ. Hypeloop accounts for the most exchanges in both runs. Gray shoppers browse. Final founder stake determines rank.

## Release decision

If players miss movement, try changing contrast or crossing time. If they believe that the largest district wins, test a clearer placement for profit and founder stake. Change one presentation element, keep the seed and decisions fixed and repeat with new volunteers. Investigate poor return rates even when comprehension is high.

Keep `DISTRICTS_STAGE=preview` while evidence is missing or performance is unverified. Check a physical iPhone and a midrange Android phone, then desktop. Play a full season with motion enabled and with reduced motion. Inspect a dense reveal, aiming for at least 30 fps. Check text alternatives, keyboard navigation, grayscale, older saves, official Daily results, replays and a second player's room privacy.

After reviewing results, set the server environment variable and restart the server for each approved step. The change takes effect on the next page load. No study result automatically enables a stage.

| `DISTRICTS_STAGE` | Default for a player without a saved preference |
| --- | --- |
| `preview` | Classic throughout. Players can opt into Districts. |
| `practice` | Districts in Practice and its replays. |
| `daily` | Adds the home preview, Daily, retries and rescue games. |
| `rooms` | Adds private seasons, including private replays. |
| `classic` | Emergency rollback. Force Classic in the game even for previous opt-ins, preserving the preference and all saves. |

Keep Classic through at least one stable release. At each stage, check saves, controls, results and privacy before expanding. For static hosting, set `data-districts` on the HTML root manually. Live invitations, follow-up, feedback submission and private rooms require the Node server.
