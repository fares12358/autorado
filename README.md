# Autorado

Server and website that answer Eldorado boosting requests for many users: prices with each user's own rules, sends the offer and the chat message, alerts on Telegram and Discord.

- `backend/`  Node (ES modules) + Express + MongoDB Atlas. In-memory store for tests and local dev.
- `frontend/` Vite + React + Tailwind + framer-motion + axios. Landing page, user area (`/dashboard`), admin area (`/admin`).
- `docs/`     Plan and sprint (`docs/sprint/init001-sprint.md`).
- `docker-compose.yml` one Docker project. Nginx and SSL run on the host (`deploy/nginx/autorado.conf.example`).

Status: phase 1 (foundation). No Eldorado call is made yet and the bot worker is not built (phase 4).

## Run locally (no Atlas, no SMTP needed)

```bash
cd backend && npm ci
ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD=change-me-please ELDORADO_MODE=fake npm run dev   # API on :4000
cd frontend && npm ci && npm run dev                                                           # site on :5173, proxies /api
```

Without `MONGODB_URI` the API uses the in-memory store (data is lost on restart). Without SMTP settings, mails (OTP codes) are printed in the API log. `ELDORADO_MODE=fake` makes the Setup page work with any client id (store name becomes `store-<clientId>`); a client id starting with `bad` fails like a wrong key. Never use it in production (the API refuses to start with it).

## Tests and checks

```bash
npm test --prefix backend              # API, auth, RBAC, store rules, encryption, store contract
npm run build --prefix frontend
node scripts/check-secrets.js          # also runs in CI and as the pre-push hook
git config core.hooksPath .githooks    # enable the hook once per clone
```

Set `MONGODB_TEST_URI` (a throw-away Atlas or local database) to run the same store contract test against MongoDB.

## Routes

| Where | Route |
|---|---|
| Site | `/` landing, `/dashboard/login` (sign in, register, forgot, reset), `/dashboard`, `/admin/login`, `/admin` |
| API | `/api/auth/*` (users), `/api/me/*`, `/api/admin/auth/*`, `/api/admin/*`, `/api/health` |

Sessions are httpOnly cookies (access JWT 15 min + rotating refresh token). Write requests need the header `X-Requested-With: autorado`.

## Accounts, trial and stores

- Users register themselves, confirm the email with a 6-digit code, then get the default permissions and a 7-day trial. Admin edits the defaults (admin area, "New account defaults") and each account.
- Admin accounts have a role (list of permissions) and can be limited to some sections.
- Store rule: the store name is read from Eldorado with the user's keys. One store belongs to one account. A second store for the same account, or the same store for a second account, waits for admin approval ("Store approvals"). Approving a transfer removes the store and keys from the old account at once.
- Eldorado keys are encrypted (AES-256-GCM, key per record wrapped by the master key) and never returned by the API or logged.

## Deploy

Step by step: `docs/run-and-deploy.md`. Short version:

1. Create `.env` from `.env.example` (all values blank in git) and `secrets/credentials_key` (32 random bytes, base64: `openssl rand -base64 32`).
2. Add the VPS IP to the Atlas allow-list.
3. `docker compose up -d --build` (api on 127.0.0.1:4000, web on 127.0.0.1:8080).
4. Add the Nginx blocks, run certbot for both names.
5. Create the first admin: `docker compose run --rm -e ADMIN_EMAIL=... -e ADMIN_PASSWORD=... api node scripts/seed-admin.js`.
