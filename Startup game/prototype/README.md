# Marketfit

Run a startup in a six-company market. Your score is the value of the equity you own at the end of the season. Six of the eight markets are software businesses. Each market has a distinct rule, such as the cost of serving AI users at scale.

## Play locally

Use Node.js 24 or newer. There are no third-party runtime dependencies. From the repository root, run

```sh
cd 'Startup game/prototype'
node serve.js
```

Open [the game](http://localhost:5173). To test a room locally, open a separate browser profile for each player. Solo games can also run on a static host. Only publish the six client assets listed in `serve.js` in that case. Rooms, Demo Day, account recovery and paid products require the Node server.

- **Daily and practice.** Play 12 months. Everyone gets the same daily seed for their local date. Practice lets you pick a market. Version 2 uses separate browser saves and leaves older games untouched.
- **Market map.** All six companies stay in view. Tap a business to see customer traffic by segment. Walkers represent groups of actual buyers gained or lost by your business. The station represents people entering or leaving the market. The legend shows the approximate scale. Use Full map, Pause or Replay to study a month. Buildings grow or shrink with sustained market share.
- **Yearbook.** Finished games generate headlines and awards. Watch the season time-lapse, scrub to a specific month, rewind a solo game or share a rescue link. A link includes the fictional company name, seed, industry, positioning and earlier decisions. Alternate timelines preserve the daily result.
- **Private seasons.** Invite 2–6 players including the host. Bots fill the remaining seats. The host picks 12, 21 or 42 months with 2 minutes, 1 hour or 8 hours per move. Decisions stay private until resolution. The server advances after all submissions or on the first room request after a deadline. A queued conditional plan or the default price and marketing plan covers missed turns.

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
node --test game.test.js
node balance.js 1000
node balance.js 1000 --random
node stress.js
node sweep.js '{"mW":[0.65,0.8]}' 350
```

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
