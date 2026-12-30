# Phase 5: every page and control of the extension (0.30.0), and where it stands on the website

Source: `botatos_boost` 0.30.0, `options/` and `popup/`. Tick a box when the website copy is merged.
Slice = the pull request that brings it. "Server" = the setting is stored per user on the server (the one true copy).

## A. Shell (every page)
- [x] S1 Top bar: brand, "Boost bot" Off / Live switch (Live asks "Switch the Boost bot to Live?")
- [x] S1 TEST BUYER badge (shows while a test buyer is set)
- [x] S1 Side menu in groups (Home / Boost / General), badge with the number of request types that need prices
- [x] S1 Phone: menu button + slide-in menu
- [x] S1 Save bar "You have unsaved changes: Discard / Save changes"; toast "Saved"
- [x] S1 Confirm dialog (Live, remove game)
- [ ] S6 Master On/Off switch for all bots (needs the items and top-ups bots, phases 8 and 9)
- [ ] S6 Item pricing and Top-up pricing mode switches (phases 8, 9)
- [ ] S3 Connection pill ("Checked 5 s ago") and Eldorado API pill (OK / Paused until) — needs the worker, phase 4
- [ ] S2 Theme toggle (light / dark), saved per browser
- [ ] S5 Language switch English / Arabic, full right-to-left
- [ ] S1 Live bar: "Live is on but prices not confirmed" with "My prices are right" (done on Boost bot page; header copy later)
- [ ] later Login gate, store lock, update and ban screens: not needed (the website has its own login and the server enforces the store)

## B. Pages
| Page (extension route) | Website route | Slice | State |
|---|---|---|---|
| Home `#home` | `/dashboard` | S1 | [x] mode card, to-do list, plan, store. [ ] requests today, why skipped, latest requests, latest price changes (need the worker) |
| Boost bot `#boost` | `/dashboard/boost` | S1 | [x] status cells, How the bot runs (all 8 fields). [ ] Logs tab (S4 Activity) |
| Boost games `#games` | `/dashboard/games` | S1 | [x] search, All/On/Off filter, game cards, per-type switch, state tag, price range, Edit, remove game |
| Add a game `#add` | `/dashboard/games/add` | S1 | [x] search, filter, Add, "My game is not here". [ ] "Find games from my account" (needs Eldorado call, S3) |
| Price page of one request type `#g-<game>-<cat>-price` | `/dashboard/games/:g/:c` | S2 | [ ] see section C |
| Messages `#messages` | `/dashboard/messages` | S1 | [x] offer message, chat message, word buttons, live preview, chat delay. [ ] global chat image, chat limit box (S3) |
| Alerts `#alerts` | `/dashboard/alerts` | S3 | [ ] Telegram (chat id, Open bot, Save, Test, Remove), Discord (webhook, Save, Test, Remove). Desktop notification: not on a website |
| Activity `#activity`, Boost logs `#boost-logs` | `/dashboard/limits` now | S4 | [ ] log list, search, game, category, time range, status chips, pager, Refresh, Reset starting point, Clear log; Limits tab (done as page) |
| Account `#account` | `/dashboard/account` | S5 | [x] profile, subscription (basic). [ ] permissions list, change password |
| Setup `#setup` | `/dashboard/setup` | S5 | [x] client id + secret, Test, Clear. [ ] Eldorado chat limit (measured), Backup (Export / Import / Reset), Updates (not needed) |
| My items, Auto pricing, Import items | — | phases 8, 9 | permission-gated |
| My top-ups, Top-ups Auto pricing | — | phases 8, 9 | permission-gated |
| Popup (Off/Live, status, open settings) | the top bar | S1 | [x] covered by the top bar |

## C. Price page of a request type (S2)
Tabs seen in the extension: Prices, Delivery, Messages (own text), Filters, Test a request.
- [ ] Price tab: one price for every request (flat) or per step; ladder lanes (LoL ranks), list, matrix, range, fill tools ("Set every empty price to", "Set from..to"), curve, copy from another type
- [ ] Rounding and markup (`roundTo`, `markupPct`, min and max price)
- [ ] Duo / completion method percent
- [ ] Extra percent per region / realm / faction / extras
- [ ] Delivery time (base hours, per unit, min, max) and job size (min, max)
- [ ] Blocked buyers
- [ ] Offer message and Chat after the offer (own or global text, image none / global / own)
- [ ] Price by queue and region; "When Eldorado sends an unknown value"
- [ ] Special cases (overrides)
- [ ] Test a request (runs the same `core` code on the server)

The server already describes every request type for the website (`GET /api/me/services`, port of the extension's `info()`), so each form is drawn from the server's description.

## D. Slices
1. **S1 (this PR)**: server settings store and API, shell, Home, Boost bot, Boost games, Add game, Messages. Includes the store name fix from `/api/users/me`.
2. **S2**: price page of a request type, with Test a request.
3. **S3**: Alerts (Telegram, Discord), chat image, Find games from my account.
4. **S4**: Activity and logs (needs the log store; filled by the worker in phase 4).
5. **S5**: Account, Setup extras, Backup (import an extension export, export back), Arabic + English with right-to-left.
6. **S6**: admin area pieces, polish, phone pass.
Items, top-ups and the importer come with phases 8 and 9.
