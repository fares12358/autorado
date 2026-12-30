# Autorado sprint init001: full phases

Date: 2026-12-30. Source: `autorado-server-plan.md` (the plan) and fares's decisions in the project thread.
Goal of the whole system: a server (VPS) that decides and acts on Eldorado for each user with only the user's seller token, and a website (user area + admin area) that shows and edits the settings. No browser extension in this repo.

## Fixed decisions

- Repo `autorado`: `backend`, `frontend`, `deploy`/compose at the root, `docs`. No extension folder.
- Domains: site `autorado.fares-dev.tech`, API `api.autorado.fares-dev.tech`. Nginx and SSL run on the host. Compose publishes the api and web containers on `127.0.0.1` only.
- Backend: Node ES modules, Express, MongoDB Atlas (new database, connection string from fares), in-memory store for tests and local dev. Reusable functions, no over-engineering.
- Frontend: Vite + React (JSX) + Tailwind + react-icons + framer-motion + axios. Reusable components, responsive, same white / yellow / black theme and fonts as the extension. English and Arabic (RTL) in phase 5.
- Admin area lives in the same frontend (`/admin`), not in the backend.
- Routes: `/` landing, `/dashboard/login` (login, forgot, reset, register), `/dashboard`, `/admin/login` (login, forgot, reset), `/admin`.
- Auth: JWT in httpOnly cookies, rotating refresh token, rate limit on auth endpoints, nodemailer with an app password from env.
- Registration: users register themselves, email OTP, default permissions (admin edits the defaults and every account) and a 7-day free trial. No subscription plans yet.
- Admin RBAC: roles with permissions; each admin account can be limited to chosen sections.
- Store rule: the Eldorado store name is read from Eldorado with the user's token, never typed. One store belongs to exactly one account. Same email with another store, or same store with another email, needs admin approval. An approved transfer removes the store from the old account at once.
- Credentials: encrypted at rest (AES-256-GCM, key per user wrapped by a master key), never logged, never returned to the browser.
- Alerts: Telegram and Discord only.
- Eldorado limits: no limit enforced by us; after a 429 wait 60 s; every 429 and 403 is logged for the admin Limits page and each user's Limits tab.
- Hard rules: no secret in git (`.env.example` stays blank, checked by a script); no real Eldorado action before fares says so; the old repos (Vercel backend, extension) are never touched; the new Atlas database is never shared with the old one.

## Phase 1. Foundation (this pull request)

Goal: a repo that runs, with login and the account model finished and tested, and an empty but real website around it.

Deliverables
- Repo skeleton, docs, this sprint file, README with commands.
- Backend base: env validation, store interface with Mongo and in-memory versions, user model, register with email OTP, login, logout, refresh, forgot and reset (user and admin), roles and permissions, admin RBAC with section limits, default permissions and 7-day trial, store-claim and approval model, encrypted credentials helper, Eldorado store-name reader behind an interface (off by default, fake for dev), limit-event logging skeleton, rate limits on auth, admin seed script.
- Frontend skeleton: Vite, Tailwind theme tokens, router with all routes, reusable components, axios client with cookie auth and silent refresh, login/register/forgot/reset screens for user and admin, empty dashboard and admin shells, Setup page wired to the credentials endpoint, admin screens for users and store approvals.
- Dockerfiles, `docker-compose.yml`, blank `.env.example`, secret check script, CI workflow.

Tests: backend unit and API tests (`npm test`), store contract tests (memory always, Mongo when a test URI is given), frontend build. Nothing runs against real Eldorado or real Atlas in this phase.

Go / no-go: tests green, frontend builds, `.env.example` blank, fares reviews the pull request.

Needs from fares: review. Later in this phase's follow-up: Atlas connection string, SMTP app password, admin seed email and password.

## Phase 2. Core port, golden tests, real Eldorado client

Status: built (see the pull request). The items and top-ups rule files are copied in their own phases (8 and 9), with their tests.

Goal: the pricing decisions are provably the same as the extension's.

Deliverables: copy `rules.js`, `forms.js` (and items/top-ups rule files) unchanged into `backend/src/core` with a hash check; copy the extension tests; build the golden corpus (all 5 form games, LoL Rank/Net Wins/Custom, WoW, regions, overrides, blocked buyers, empty prices); real Eldorado client for token, store-name read, boost reads (read-only).

Tests: extension tests pass unchanged on the server; golden diff = 0; store-name read verified with fares's own token (read-only).

Go / no-go: zero differences. Needs from fares: access to the extension source for the copy (read-only), one token for the read test.

## Phase 3. Deploy base on the VPS

Goal: login works on the real domains.

Deliverables: compose on the VPS, host Nginx server blocks and SSL for both domains, Atlas allow-list for the VPS IP, admin seed, user import script from the old database (read-only on the old one, repeatable), logs, restart policy, uptime check.

Tests: login from a phone on the site, API reachable, containers restarted with nothing lost, no secret in git or logs.

Go / no-go: login and admin seed work. Needs from fares: VPS access method, Atlas string, SMTP app password, DNS check.

## Phase 4. Boost engine (worker)

Goal: the server sends offers and chat messages like the extension.

Deliverables: worker with one runner per user, token handling, poller, parse, compute, offer POST with claim-before-send (at most once), chat (create conversation, text via TalkJS from Node, buyer-starts-chat check every time), Telegram and Discord alerts, 429 handling and `limitEvents`, crash safety and leases, Off / Dry / Live per user, stop-on-error, global kill switch.

Tests: Dry then Live on fares's own account with the test-buyer filter; kill the worker during a send, no duplicate; 429 shows in the dashboard; chat text arrives; image send from Node tested.

Go / no-go: 0 duplicates and 0 wrong prices. Needs from fares: his account, test buyer, his word before Live.

Status: built and tested with a fake Eldorado and a fake TalkJS (see `docs/run-and-deploy.md`, "The boost engine"). Off unless `WORKER=on` and `ELDORADO_MODE=real`. Not yet run against the real Eldorado: that is phase 6.

## Phase 5. Website port (the longest)

Status: in progress, done before phase 4 on fares's choice. The full list of pages and controls, with what is done, is in `docs/phase5-ui-inventory.md`.

Goal: every page of the extension has its twin on the site.

Deliverables: inventory of every extension page, control and text; faithful port of Home, Games, per-game settings, Messages, Alerts, Activity, Limits, Setup, Backup (import of the extension export, export back); "Try it" calculator served by the server code; English and Arabic with full RTL; phone layout.

Tests: same settings give the same "Try it" result in the old options page and the site for all 5 form games, LoL, WoW; Arabic RTL on each page; phone.

Go / no-go: every extension page has its twin. Needs from fares: review of each page against the extension.

## Phase 6. First Live

Goal: fares's own account Live without the test-buyer filter, a few days of real use. Go / no-go: his word.

## Phase 7. Open to users

Goal: users join in batches of 2, 5, 10, 20 on their own accounts while the Limits dashboard is watched (429 per minute per endpoint, latency, runner errors, "credentials invalid" path, `ipWide` flag). Go / no-go: grow only while the dashboard stays calm. Needs from fares: which users, when.

## Phase 8. Items and top-ups

Goal: auto-pricing (aim to be the top seller, respect the floor), pause / resume / delete, top-ups, per-item price-change budget. Tested live per feature after deploy. Go / no-go per feature.

## Phase 9. Importer

Goal: copy another seller's items via the official CSV, caps per day, jobs, pictures by URL only. Test: one 5-row job, duplicates check. Go / no-go per feature.

## Still untested (tested live after deploy)

Item price change / pause / resume / delete, importer publish, top-up edits, buyer-starts-chat on the server, chat image from Node, offer and chat limits at scale, many users from one IP.
