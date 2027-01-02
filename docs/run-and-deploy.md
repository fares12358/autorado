# Run phase 1 and deploy it

Nothing here talks to Eldorado yet. Setup (Eldorado keys) works only with `ELDORADO_MODE=fake` locally; on the VPS it answers "not enabled yet" until phase 2.

## 1. Generate the secrets (any PC with Node)

```
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"     # JWT_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"        # master encryption key
```

Keep the encryption key safe and backed up outside the server. If it is lost, every saved Eldorado key is unreadable and users must enter them again. Never change it later without the rotation script (not built yet).

You also need:
- **Atlas:** a NEW database user and the connection string (`mongodb+srv://...`). Network Access: add your PC's IP for local tests and the VPS IP for the server.
- **Gmail app password:** Google account, Security, 2-Step Verification on, then App passwords. 16 characters. `SMTP_USER` is the Gmail address.
- **Admin email and password** for the first admin (password at least 10 characters). These go in the seed command only, not in `.env`.

## 2. Run on your PC without Docker

The API reads `backend/.env` (gitignored) when you run it from the `backend` folder. The root `.env` is only for Docker on the server.

```
git clone https://github.com/fares12358/autorado.git
cd autorado
git config core.hooksPath .githooks
cd backend ; npm ci
copy .env.example .env        # then edit backend\.env, see (a) or (b) below
npm run dev
```

In a second terminal: `cd autorado\frontend ; npm ci ; npm run dev`, then open http://localhost:5173 (admin login at `/admin/login`).

**(a) Local, no Atlas, no Gmail** (data stays in memory and is lost on restart; email codes are printed in the API terminal):

```
ELDORADO_MODE=fake
ADMIN_EMAIL=you@example.com
ADMIN_PASSWORD=a-long-password
```

Leave every other line blank.

**(b) Local with Atlas and Gmail:**

```
MONGODB_URI=<the Atlas string, it starts with mongodb+srv://>
MONGODB_DB=autorado_dev
JWT_SECRET=<generated, see below>
CREDENTIALS_KEY=<generated, see below>
SMTP_USER=yourname@gmail.com
SMTP_PASS=<16-character app password>
ELDORADO_MODE=fake
ADMIN_EMAIL=you@example.com
ADMIN_PASSWORD=a-long-password
```

Use a different database name than production (`autorado_dev`). Your PC's IP must be in the Atlas Network Access list. With Atlas the admin is not created at start: run `npm run seed:admin` once (from `backend`).

**Generate the secrets on Windows PowerShell** (works the same on any system with Node):

```
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   # JWT_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"      # CREDENTIALS_KEY
```

Checks: `npm test` in `backend` (26 tests), `node scripts/check-secrets.js` in the repo root. Never commit a `.env` file; the secret check fails if you try.

## 2b. Phase 2 checks (local, read-only)

**Pricing proof.** `npm test` in `backend` now also checks that `backend/core` (the extension's `rules.js` and `forms.js`) is unchanged, runs the extension's own tests on it, and compares 1279 generated requests with the output the original extension gave: 0 differences, also under three time zones. See `backend/core/README.md`.

**Store-name read with your own keys** (one token call and one read, nothing is created or sent):

```
cd backend
node scripts/eldorado-store-name-check.js
```

Type the client ID and the secret (the secret is hidden). Send back the lines it prints; they contain no keys. Result already known (checked on a real account): the token has no name, and `GET /api/users/me` gives it in `username`. The server uses that.

To use the real Eldorado in the Setup page locally, set `ELDORADO_MODE=real` in `backend/.env` (instead of `fake`). Setup then needs real keys, reads the store name from Eldorado and applies the one-store-per-account rule. The bot still sends nothing (the worker is phase 4).

## 3. Deploy on the VPS (checklist)

The full step-by-step guide is `docs/deploy-vps.md`; use that one. The list below is the older short version.

Do one step at a time. `$` lines run on the VPS. (On the server the root `.env` is used by Docker, not `backend/.env`.)

- [ ] **DNS:** `autorado.fares-dev.tech` and `api.autorado.fares-dev.tech` both point to the VPS IP (`nslookup` from your PC).
- [ ] **Atlas:** Network Access has the VPS IP.
- [ ] **Ports free:** `$ ss -ltnp | grep -E ':(4000|8080)\b'` prints nothing. If a port is taken, change the left side of `ports:` in `docker-compose.yml` and in the Nginx file.
- [ ] **Clone:** `$ cd /opt/apps && git clone https://github.com/fares12358/autorado.git && cd autorado`
- [ ] **`.env`:** `$ cp .env.example .env && nano .env`, fill:
  - `MONGODB_URI`, `MONGODB_DB=autorado`
  - `JWT_SECRET`
  - `SITE_ORIGIN=https://autorado.fares-dev.tech`
  - `SMTP_USER`, `SMTP_PASS` (and `SMTP_FROM` if different)
  - `VITE_API_URL=https://api.autorado.fares-dev.tech`
  - leave `ELDORADO_MODE`, `CREDENTIALS_KEY` and the rest blank
  - `$ chmod 600 .env`
- [ ] **Encryption key file:** `$ umask 077; openssl rand -base64 32 > secrets/credentials_key && chmod 644 secrets/credentials_key` (the container user must be able to read it; the folder stays private to root). Copy the key to a safe place off the server.
- [ ] **Start:** `$ docker compose up -d --build` then `$ docker compose ps` (both `running`) and `$ curl -s http://127.0.0.1:4000/api/health` prints `{"ok":true}`.
- [ ] **Nginx:** `$ sudo cp deploy/nginx/autorado.conf.example /etc/nginx/sites-available/autorado && sudo ln -s /etc/nginx/sites-available/autorado /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx`
- [ ] **SSL:** `$ sudo certbot --nginx -d autorado.fares-dev.tech -d api.autorado.fares-dev.tech` (choose redirect to HTTPS).
- [ ] **First admin:** `$ docker compose run --rm -e ADMIN_EMAIL=you@example.com -e ADMIN_PASSWORD='a-long-password' api node scripts/seed-admin.js` then clear it from your shell history (`history -c`).
- [ ] **Check from your phone:** https://autorado.fares-dev.tech opens the landing page; register with a real email (the code arrives by Gmail); `/admin/login` signs in with the admin; the API at https://api.autorado.fares-dev.tech/api/health answers.
- [ ] **Restart test:** `$ docker compose restart` then sign in again, nothing lost.
- [ ] **Update later:** `$ git pull && docker compose up -d --build`.

If the site loads but login says "Cannot reach the server": `VITE_API_URL` was blank or wrong when the web image was built. Fix `.env`, then `docker compose build --no-cache web && docker compose up -d`.


## Telegram and Discord alerts

- Discord needs nothing on the server. Each user pastes their own webhook link on the Alerts page.
- Telegram uses one bot for everybody. Local test: create a bot with @BotFather, put its token in `TELEGRAM_BOT_TOKEN` and its name (without the @) in `TELEGRAM_BOT_USERNAME` in `backend/.env`. Then a user can paste their chat id on the Alerts page and press "Send test message". (Without the webhook below, the user finds their chat id another way, for example from @userinfobot.)
- The bot answers `/start` with the chat id only when Telegram can reach the API over HTTPS. That is a deploy step, for later: set `TELEGRAM_WEBHOOK_SECRET` to a random string, then tell Telegram once: `https://api.telegram.org/bot<TOKEN>/setWebhook?url=https://<api domain>/api/telegram/webhook&secret_token=<the same secret>`. Never put the token in git.

## The boost engine (phase 4)

What it does: for every account whose bot is **Live**, the server looks at new boosting requests every few seconds (the account's "check every" setting), decides with the same rules as the Chrome extension, sends the offer, opens the chat and sends the chat message (and picture). It uses only the user's Eldorado client id and secret.

Safety rules built in:
- **Claim before send.** Before an offer or a chat message is sent, a claim row is written (unique per account and request). A crash or a second server can never send the same thing twice. If a crash happens in the middle of a send, that request is never sent again.
- **First look and going Live again only mark what is open as seen.** Only requests that arrive after that get answered (unless "Requests already open at start" is on).
- **429 or 403 from Eldorado:** nothing is lost. The account waits 60 s, the event shows on the Activity and admin Limits pages, then the request is tried again (at most 5 times).
- **Any other error on the offer:** the bot goes Off by itself (if "stop on error" is on), the error is logged and a Telegram/Discord note is sent. That request is not sent again.
- **Chat:** if the buyer must start the chat, the server never opens it; it waits (up to 2 days) until the buyer opens it. A failed chat is retried 3 times, 60 s apart. The offer stays sent.
- The bot also goes Off if the access ended, the account is blocked, the keys are rejected, or the store is not approved.
- **Admin kill switch** on the admin Overview page stops every bot at once.

Turn it on (local, on your own account first):
1. In `backend/.env` set `ELDORADO_MODE=real` and `WORKER=on`.
2. Start the server. You should see `[worker] boost engine started`.
3. On the website: add your keys on Setup, set a **Test buyer** in Boost bot (so only that buyer is answered), set your prices, switch the bot to **Live**.
4. Watch Boost bot, Logs and Activity.

Not tested against the real Eldorado by this build: everything above was tested with a fake Eldorado and a fake TalkJS. The offer and chat calls use the same endpoints you already tested with the scripts. The picture send (TalkJS `uploadImage`) was never tested live.

## Item and top-up auto pricing

The server runs the extension's own pricing engine (`backend/core/src/items-engine.js` and `items-bg.js`, copied unchanged and checked by `test/core.test.js`).
Each account has one `itemData` document that plays the role of the extension's storage. Pages: **My items** and **My top-ups** (Auto pricing, Settings, Logs tabs).
Routes: `/api/me/pricing/:kind` (`items` or `topups`): GET, PUT `/config`, PUT `/mode`, POST `/refresh`, POST `/op`, DELETE `/log`.
It needs the admin permission `items` or `topups` and valid access. It runs only with `WORKER=on` and `ELDORADO_MODE=real`, and the admin kill switch also stops it.
Tests use a fake Eldorado; nothing real is called.

## Item importer

Copies another seller's public items into your store. The reading, checks, queue, 20 s spacing and daily cap are the extension's own code
(`backend/core/src/importer-engine.js` and `importer-bg.js`, unchanged, same golden test). Calls go to Eldorado with the account's seller token only.
Page: **Item importer** (menu shows it when the admin turns on the Importer permission; admin can set "most items per day", 1 to 1000, default 100).
Routes: `/api/me/importer` (state), `/queue`, `/read`, `/prepare`, `/libraries`, `/own`, `/publish`, `/control`.
The first real upload must be one item with quantity 1 that the person confirms. Pictures are the copied ones already on Eldorado; uploading your own picture is not available on the server (picture URL-only, as agreed).
Not yet proven on real Eldorado: publishing with the seller token alone (to be tested after deploy). Tests use a fake Eldorado.
