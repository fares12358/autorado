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

Windows PowerShell, from the repo folder:

```
git clone https://github.com/fares12358/autorado.git
cd autorado
git config core.hooksPath .githooks
cd backend ; npm ci
$env:ADMIN_EMAIL="you@example.com" ; $env:ADMIN_PASSWORD="a-long-password" ; $env:ELDORADO_MODE="fake"
npm run dev
```

In a second terminal:

```
cd autorado\frontend ; npm ci ; npm run dev
```

Open http://localhost:5173. No `.env` is needed: without `MONGODB_URI` the API keeps data in memory (lost on restart) and prints the email codes in the API terminal instead of sending mail.

To test with Atlas and real mail on your PC, create `.env` in the repo root from `.env.example` (fill `MONGODB_URI`, `SMTP_USER`, `SMTP_PASS`, `JWT_SECRET`, `CREDENTIALS_KEY`), then from `backend`:

```
node --env-file=../.env src/server.js
node --env-file=../.env scripts/seed-admin.js      # needs ADMIN_EMAIL and ADMIN_PASSWORD set as above
```

Checks: `npm test` in `backend` (26 tests), `node scripts/check-secrets.js` in the repo root.

## 3. Deploy on the VPS (checklist)

Do one step at a time. `$` lines run on the VPS.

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
