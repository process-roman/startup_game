---
name: marketfit-districts
description: "Implement or review Marketfit’s 2D district map, territory growth, HQ progression, camera, customer walking, switching animations, mobile controls or historical playback. Use for visual and interaction work where the board must match the game’s monthly reports."
---

# Marketfit Districts

The player should be able to find their company, follow buyers across a street and understand the next choice. Preserve the simple, colorful map in [the approved mobile view](assets/approved-mobile.png). Inspect [the motion reference](assets/approved-motion.gif) for timing and scale when working on animation. The references depict the standalone demo, so use the real game's controls, names and results during integration.

## Inspect the request and the code

1. Locate `Startup game/prototype` in the repository. Inspect the current map entry point, its callers in `game.js` and its layout in `game.css`. At the original baseline, `town.js` exports `Town.render`, `stage` and `stages`. Keep applicable callers working, including previews and Yearbook.
2. Trace the information the current screen actually has. Look at `sim.js` for `reportData`, `routes`, `totalCust` and `standings`. Check `rooms.js` for the local seat and public data. For a historical turn, use the selected month’s history and report snapshot.
3. Identify the smallest change that meets the request. Keep the existing JavaScript stack unless new requirements justify a change. If adding a client module, check script order in `index.html`, the public asset list in `serve.js` and static hosting notes.

## When building the board

- Give each company a stable location, recognizable building, district tint, high-contrast outline and name. Give the local company a strong outline and “You” label. Test a player in a seat other than zero.
- Use a fixed high-angle view. On first entry, start at the HQ and allow a gentle pullback to all six districts. Cancel it on user input. Keep My HQ and Market one tap away. Respect the chosen camera during planning, tab switches and replays.
- Let the territory respond smoothly to relative customer counts. Bound the shape so even a struggling company has a readable sign and accessible entrance. Show exact share separately. Retain the game’s sustained-share rule for Garage, Office, HQ, Campus and Tower.
- Keep text-heavy decisions in accessible HTML. Use simple buildings and compact people with readable shirt colors. Keep streets and boundaries clear. Avoid effects that cover labels or delay the next action.

## Optional visual direction

Use [the Skyline study](assets/skyline-study.png) for inspiration when adding depth to the approved layout. Try gently raised district edges, light streets, soft directional shadows and a small emblem on each roof. Give the strongest contrast to ownership, moving customers and the local HQ. Check the whole market at phone size before adding decoration. Keep the buildings, controls and interaction patterns original to Marketfit.

## When animating a result

1. Start from the previous snapshot. Separate the local seat’s new buyers and exits (`routes.station`) from switches to and from each rival. Preserve both directions even when two flows cancel out.
2. Let gray shoppers browse the streets. New buyers walk in, switchers leave one territory and join another, and departing buyers exit. Change clothing at the destination boundary. Retained customers move gently inside their chosen area.
3. Choose a stable, labeled scale for the season. The reference uses about 250 customers per colored bot. Handle small changes through exact counts. Keep the illustrative gray street crowd separate from counted residents. Use deterministic placement independent of simulation randomness.
4. Reconcile resident totals to each company’s visible customer history. Only show specific transfers supported by the report. In private rooms, keep unreported rival-to-rival traffic private.
5. Pause, replay, skip and reduced motion must settle on the same counts. Leave simulation advancement to the existing turn handler. Clean up animation frames, observers and listeners when the board is replaced.

## Verify the change

Choose relevant cases and keep screenshots of key states. Run the existing suite with `node --test game.test.js` from the prototype directory when game behavior or integration changes.

- **Reference branches** — Compare [Win switchers](assets/win-switchers.png) and [Sell premium](assets/sell-premium.png). Orbit goes from 25 blue bots to 32 or 16 at the reference scale. The premium branch has fewer customers and higher profit. The companion economy skill can reproduce these figures.
- **Phones** — Check 320, 390 and 430 px widths plus desktop. Tap each district, zoom, drag and return to Market. Check long names, a small zone, grayscale, keyboard inspection, reduced motion and reachable planning controls. Use actual device results to substantiate device performance claims.
- **Time** — Verify the initial month, a transfer in progress, its settled state, replay, reload and historical scrubbing. Check that a plan advances exactly once. If a playback feature is outside the requested scope, identify it as untested.
- **Performance** — For dense boards, check frame timing and repeated navigation. Aim for 30 fps or better on a representative midrange phone. Reduce decorative activity first.

Report visible changes, devices or emulators exercised, exact checks run and any remaining visual or data mismatches. Distinguish mockup evidence from a test of the integrated game.
