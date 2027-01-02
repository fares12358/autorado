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
| Boost bot `#boost` | `/dashboard/boost` | S1, S4 | [x] status cells, How the bot runs (all 8 fields), Logs tab (search, game, category, time range, status chips, pager, Refresh, Reset starting point, Clear log, Reset filters) |
| Boost games `#games` | `/dashboard/games` | S1 | [x] search, All/On/Off filter, game cards, per-type switch, state tag, price range, Edit, remove game |
| Add a game `#add` | `/dashboard/games/add` | S1 | [x] search, filter, Add, "My game is not here". [ ] "Find games from my account" (needs Eldorado call, S3) |
| Price page of one request type `#g-<game>-<cat>-price` | `/dashboard/games/:g/:c` | S2 | [x] see section C |
| Messages `#messages` | `/dashboard/messages` | S1 | [x] offer message, chat message, word buttons, live preview, chat delay, main chat image (S3). [ ] chat limit box (needs the worker) |
| Alerts `#alerts` | `/dashboard/alerts` | S3 | [x] Telegram (chat id, Open bot, Save, Test, Remove), Discord (webhook, Save, Test, Remove; link stored encrypted, shown masked). Desktop notification: not on a website |
| Activity `#activity`, Boost logs `#boost-logs` | `/dashboard/activity`, `/dashboard/boost?tab=logs` | S4 | [x] Runs and errors (status cells, search, kind, time, pager, Clear), 429/403 from Eldorado listed as errors, Limits tab. Items and top-ups rows come with phases 8 and 9. The worker (phase 4) fills the log. |
| Account `#account` | `/dashboard/account` | S5 | [x] profile, subscription (days left), permissions list, change password (other devices sign out) |
| Setup `#setup` | `/dashboard/setup` | S5 | [x] client id + secret, Test, Clear, Backup (Export / Import / Reset; import accepts an extension export, bot goes Off). [ ] Eldorado chat limit (needs worker), Updates (not needed) |
| My items, Auto pricing, Import items | — | phases 8, 9 | permission-gated |
| My top-ups, Top-ups Auto pricing | — | phases 8, 9 | permission-gated |
| Popup (Off/Live, status, open settings) | the top bar | S1 | [x] covered by the top bar |

## C. Price page of a request type (S2, route `/dashboard/games/:g/:c`, tabs in the address as `?tab=`)
- [x] S2 Header: crumb, name, On/Off switch, chips for the other request types of the game (with state dot), five tabs with a summary line under each
- [x] S2 Price tab: "Work out the price / One fixed price"; fixed price + delivery time; missing-prices warning
- [x] S2 Editors: lanes (LoL ranks and ladders), list, matrix, level ranges (add, remove, move the end); "Same price for all"; Fill from..to; "Set every empty price"; Raise all by %
- [x] S2 Adjust: Duo percent, "take current LP off", never less / more than
- [x] S2 Delivery tab: start hours, hours per unit, Duo longer, shortest, longest
- [x] S2 Who you accept: region, queue, faction, realm, extras (switch + extra dollars), job size, highest rank, blocked buyers
- [x] S2 Messages tab: own offer message, chat on/off, own or main text, image choice (the image file itself comes in S3)
- [x] S2 More tab: rounding, markup, queue and region multipliers, extra percent, unknown value, special cases (JSON)
- [x] S2 Test a request (server runs the real `core` code on the unsaved settings, receipt lines, price, delivery, skip reason)
- [x] S3 Own chat image per request type
- [ ] later "Copy prices from <type>" (some game forms), yellow route and price curve bars in the editors

The server describes every request type for the website (`GET /api/me/services`, port of the extension's `info()`), and tests a request with `POST /api/me/test`.

## D. Slices
1. **S1 (this PR)**: server settings store and API, shell, Home, Boost bot, Boost games, Add game, Messages. Includes the store name fix from `/api/users/me`.
2. **S2**: price page of a request type, with Test a request.
3. **S3 (done)**: Alerts (Telegram, Discord), chat images. "Find games from my account" moves to phase 4 (it needs the worker's Eldorado calls).
4. **S4 (done)**: Activity and boost log (log store and reading side; the worker fills it in phase 4: `appendLog`, `appendRun`, `appendError`).
5. **S5** (done): Account permissions + change password, Backup. **S5b** (next): Arabic + English with right-to-left.

Admin games rule: an account can only add games listed in its permissions (`*` = all). Live needs the Boosting permission and unexpired access.
6. **S6** (done): admin game picker, user summary, extend time, sign out everywhere, overview numbers, full-width content. Arabic + English left for last.
Items, top-ups and the importer come with phases 8 and 9.
