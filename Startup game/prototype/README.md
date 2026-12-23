# Marketfit

Run a startup in a six-company market. Your score is the value of the equity you own at the end of the season. Six of the eight markets are software businesses. Each market has a distinct rule, such as the cost of serving AI users at scale.

## Play locally

Use Node.js 24 or newer. There are no third-party runtime dependencies. From the repository root, run

```sh
cd 'Startup game/prototype'
node serve.js
```

Open [the game](http://localhost:5173). To test a room locally, open a separate browser profile for each player. Solo games can also run on a static host. For a static deployment, publish only the nine game assets in the `serve.js` allowlist. To include the optional rehearsal, also publish `playtest.html`, `playtest.css`, `playtest.js` and `orbit.js`. Load `district-traffic.js` before `districts.js`, followed by `town.js` and `season-map.js`. Rooms, Demo Day, account recovery and paid products require the Node server.

- **Daily and practice.** Play 12 months. Everyone gets the same daily seed for their local date. Practice lets you pick a market. Version 2 uses separate browser saves and leaves older games untouched.
- **Classic map.** All six companies stay in view. Tap a business to see customer traffic by segment. Walkers represent groups of actual buyers gained or lost by your business. The station represents people entering or leaving the market. The legend shows the approximate scale. Use Full map, Pause or Replay to study a month. Buildings grow or shrink with sustained market share.
- **Yearbook.** Finished games generate headlines and awards. Use **Watch season** on a finished game or a Yearbook card. Play at 1× or 4×, step with the arrows or drag the month slider. Inspecting a company stops the timeline. Switching maps in Yearbook keeps the selected month. The replay uses that month's history for customer counts, share and building tier. Missing movement records and prices are marked as unavailable. You can also rewind a solo game or share a rescue link. A link includes the fictional company name, seed, industry, positioning and earlier decisions. Alternate timelines preserve the daily result.
- **Private seasons.** Invite 2–6 players including the host. Bots fill the remaining seats. The host picks 12, 21 or 42 months with 2 minutes, 1 hour or 8 hours per move. Decisions stay private until resolution. The server advances after all submissions or on the first room request after a deadline. A queued conditional plan or the default price and marketing plan covers missed turns. Reload the room URL or choose the room under **Play together** to rejoin. To watch a finished private season from the Yearbook, reconnect to the server with the same account. The server returns the viewer’s reports and the public market history.

## Districts preview

Choose **Districts · Preview** under **Game map** on the home screen, in **Play together**, in **Yearbook** or on the **You** tab during a game. The choice applies to the home preview, Daily, Practice, private rooms, season replays and alternate timelines on this browser. Classic remains the default in preview and the fallback if the browser cannot draw the new board.

- Each of the six districts shows one real company. The blue outline marks yours. The area reflects relative customer counts with limits to keep small companies readable. Choose a company below the map to see its exact customer count, share and price. Expand the monthly exchange totals for a segment breakdown.
- The first visit to a new season starts at your HQ, then pulls back to all six businesses. Interacting with the game cancels the pullback. **My HQ** returns home from any district and **Market** shows all six. **Full map** expands the current view. The planner remembers your camera and selection across tabs. Monthly results have their own camera.
- Tap a business or use the company selector to focus it and see its full name. Pinch, use the mouse wheel or press **+** and **−** to zoom. Drag to pan when zoomed in. A one-finger swipe in Market view scrolls the page. On phones, **Start**, **Plan** and **Results** jump to the controls below the board.
- With the map focused, use **H** for HQ, **M** for Market, **+** and **−** for zoom, and the arrow keys to pan. **Escape** leaves the expanded view. Reduced motion skips the opening tour and starts the board paused.
- Each colored bot represents a group of buyers at the scale above the map. Gray shoppers browse the streets. When a month resolves, highlighted walkers show your customer movements. A green **+** means someone joined you and a red **−** means someone left. Switchers change shirts at the new district. New buyers arrive from the edge of the map and buyers who leave the market turn gray on their way out.
- **New** and **Exited** count first-time buyers and market exits for your company. **Won** and **Lost** count switches in each direction. The four amounts are rounded separately. Small transfers may show up only in the numbers. Other changes in rival populations appear within those lots because the report only contains your transfers.
- The results bar shows your final customer count, monthly profit and founder stake with changes from the previous month or the opening balance. The map counts move toward these totals during playback. Tap the largest movement under the map to see its segment breakdown. For switches this opens the rival with the most transfers in that direction.
- **Results** compares revenue per customer, operating costs and profit. Your rank follows the value of your ownership. Expand **How your stake is calculated** for the valuation and ownership figures. The price comparison uses a single change from that month's simulated alternatives with the same rival decisions.
- Buildings reflect the lowest share in the last three months. Hold at least 3.4% for Office, 5.7% for HQ, 8.7% for Campus or 12% for Tower. A dip can move you back a tier or more. The progress marks count consecutive months toward the next building. HQ styles change the building color while the local district stays blue.
- **Pause** freezes the crossing, **Skip** jumps to the final crowd and **Replay** plays the same month again. With reduced motion the report opens on the final crowd. You can move on to the next plan at any time.
- Practice uses `#practice`. Retries and rescue games use `#alternate`. Reloading resumes the corresponding save, including an open monthly report. The Daily result has its own save. The map preference is stored separately from the v2 save. Changing the view or replaying a result never submits a turn.

### First-time playtest and rollout

Open [the rehearsal](http://localhost:5173/playtest.html) to try both sample orders without recording anything. The [facilitator guide](PLAYTEST.md) includes the invitation draft, consent and opt-out instructions, private CLI report and rollout checklist. Use the Node server for real invitations. Participant answers live in SQLite under a private code, separate from founder accounts. Limit access to the database, links and any reports.

The server starts in `DISTRICTS_STAGE=preview`. After reviewing human and device results, stages `practice`, `daily` and `rooms` expand the default while preserving player choices. The `classic` emergency setting overrides stored preferences without deleting them. Restart the server and reload the game to apply a change.

### Comparing two plans

The shared Orbit scenario in `orbit.js` plays four months in Developer tools with seed `board-1`. Run the browser tests to compare two validated plays of month five from the same save.

| Orbit | Customers | Profit | Founder stake | Building |
| --- | ---: | ---: | ---: | --- |
| Month four | 6,352 | $37.6K | $5.33M | Office |
| Win switchers | 7,905 | $22.2K | $5.65M | HQ |
| Sell premium | 4,079 | $71.1K | $6.04M | Office |

The two plans change pricing, marketing and projects together. In a playtest, show both results and ask which plan gained more buyers, which earned more profit and why the smaller crowd can have a higher stake. Check whether players distinguish the building milestone from their rank.

### Three-month playtest

Ask each tester to start a Districts Practice game and play three months without explaining the symbols. After each result, ask who joined their company, who left, and which rival mattered most. Compare the answers with the monthly report. Note whether testers distinguish a new buyer from a switcher, can find Replay or Skip, and can reach the next plan. Record the screen size and any moment where the movement was hard to follow.

## Hosting and accounts

Run one Node server behind HTTPS at the origin root. Set `PORT` (default 5173), `PUBLIC_URL` (the canonical HTTPS origin) and `MARKETFIT_DB` (a persistent, private SQLite file, default `.data/marketfit.sqlite`). Back up SQLite, including any outstanding WAL data. Keep the database, secrets and moderator output outside public files.

An HTTP-only cookie identifies a founder for one year. Generate a one-time recovery code in Demo Day before paying or changing browsers. Save it privately. Restore in a fresh browser profile and generate a replacement code. Keep room invite links to rejoin from another device. Solo saves and the yearbook stay in local storage.

## Demo Day and sponsorships

These are starting prices in USD, set in cents in `founders.js`. Purchases have no effect on simulation decisions, rankings, capital or research inside the game.

| Offering | Price | What the buyer or reviewer receives |
| --- | ---: | --- |
| Project card | Free | A reviewed link in the founder directory |
| Research package | $99 | Five screened replies, an anonymous count of reported issues and one private follow-up question |
| Reviewer feature | Earned | Each approved reply queues the reviewer's business for 24 hours on the public homepage |
| Sponsored banner | $29 or $149 | One separate, labeled homepage slot for one or seven days |
| Founding Collection | $7.99 | Two headquarters styles with matching fleet and yearbook colors. Preview them after a run |

Banner starts are at midnight UTC, more than 24 hours ahead and within 180 days. Approval reserves the dates. Payment enables display during the booked window. Paid banners and earned features can appear together. Each approved reply gets the next available 24-hour slot. Forecast the queue before selling research. One full panel uses five days of earned inventory.

### Moderation

On the server, use the same `MARKETFIT_DB` as the running app. The first command lists pending and approved records, including **private feedback**. Substitute the actual record IDs in the examples below.

```sh
node moderate.js
node moderate.js cards 1 approve
node moderate.js orders 1 approve
node moderate.js replies 1 approve
node moderate.js followups 1 approve
```

Review projects and destinations before publication. Check ad copy, availability, audience fit and the ability to fill a panel before approving orders. Buyers see approved replies. After five approvals, they may submit one follow-up question to a single participant. Screen it for personal information and abuse. Answering is optional and has no effect on the earned slot. The public sees only the reviewer's project. Reject duplicates, spam and self-reviews, including people using multiple profiles. A single account cannot answer its own brief or reply twice. Reward useful criticism as well as praise.

Use `reject` in place of `approve` to decline pending items or release approved unpaid orders without an open checkout. Use `remove` on cards or public orders to withdraw a listing. Handle refunds, disputes and taxes separately. Agree on fulfillment and refund terms before taking real payments.

### Payments

- Set `STRIPE_SECRET_KEY` and `PUBLIC_URL` as server environment variables to enable Stripe-hosted card checkout. Keep credentials out of source control. Use Stripe test mode to verify the deployed flow first. The server checks the saved session, order reference, payment status, amount and currency on return and reconciles outstanding sessions every minute.
- Without those settings, orders wait for manual invoicing. Set `BOOKING_CONTACT` to public payment contact instructions. Only after verifying an offline payment, run `node moderate.js orders 1 paid` with the correct approved ID. The cosmetic collection requires no content review. Never mark an open Stripe session as paid manually.

## Testing and balance

Run these from the prototype directory.

```sh
node --test game.test.js districts.test.js season-map.test.js study.test.js
node balance.js 1000
node balance.js 1000 --random
node stress.js
node sweep.js '{"mW":[0.65,0.8]}' 350
```

The season tests compare histories and standings across all eight markets. They also check missing reports, customer counts and map colors from each seat in rooms of two to six players. Two-player and six-player seasons run for 12, 21 and 42 months.

Run the optional browser tests with `node --test districts.browser.js study.browser.js` when the Node Playwright package and Chromium are installed. To use a system Chromium, set `CHROMIUM_PATH` to its executable path. The tests use isolated browser profiles and an in-memory server. They compare a real Practice turn in both renderers and check touch and keyboard navigation, scrolling, camera state, pause, skip, replay, reloads, saved drafts, reduced motion and the fallback. They also finish a Daily, compare earlier months against the saved history, test retries and rescue links, verify offscreen playback stops and reconnect a second player to a private season.

For a device check, play a full season on an iPhone, a midrange Android phone and desktop, then repeat with reduced motion. Inspect a dense late month in grayscale, replay it, and confirm that the local label and the + and − markers remain distinct. Measure map frames during the reveal with the device’s profiler. Aim for at least 30 fps. Confirm that the canvas stops painting when scrolled out of view.

`sim.js` runs the seeded simulation on both client and server. Tune buyer expectations with `fitPow` and `offerPow`, price sensitivity with `cheapW`, marketing reach with `broad` and `focus`, operating costs with `upkeep`, adoption with `adopt`, and valuation with `gW` and `mW`.

In 1,000 seeded bot matches the trust specialist won 31.2%, marketer 16.9%, low-cost 16.5%, product perfectionist 15.9%, balanced 10.8% and research-led 8.7%. Watch the trust advantage in human playtests. Results vary by industry.

`stress.js` replays one price change independently for each seat. Maximum final pricing won 466 of 6,000 attempts and 219 of 3,000 on a separate seed set. A single month-nine cut to 35% of the planned price won 3 of 1,200. The tests use simulated opponents. Checkout tests use a simulated provider and never charge a card.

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
