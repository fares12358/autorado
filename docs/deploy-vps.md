# Deploy Autorado on the VPS (step by step)

Order: clone the repo, set the envs, test Docker, link the domains, Nginx, then SSL. We do this together, one step at a time. After each step, check "You should see" before the next one.
`$` lines run on the VPS. Nothing here touches the old Vercel backend or the extension: they stay as the fallback.

Server: Ubuntu 24.04, Docker, Nginx 1.24 and certbot 2.9 already installed, ufw open on 80/443, 1 vCPU, 4 GB RAM (about 2.7 GB free, the other 8 containers use about 840 MB). The compose file caps Autorado at about 700 MB RAM and 1 CPU so the 4 other projects stay safe.

## 0. Before you start (5 minutes)

1. **Atlas.** Network Access: add the VPS IP. Make a NEW database user and keep the connection string (`mongodb+srv://...`).
2. **Gmail app password** (16 characters) and the Gmail address.
3. **Secrets.** Make two random values (on any PC with Node):
   ```
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   # JWT_SECRET
   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"      # encryption key
   ```
   Save the encryption key in a safe place OFF the server. If it is lost, every saved Eldorado key is unreadable.
4. **Ports.** Checked on your VPS: 4000 and 8080 are free (taken: 80, 443, 22, 3000-3003, 5000-5003). Autorado publishes only on `127.0.0.1:4000` (api) and `127.0.0.1:8080` (web), so nothing is open to the internet except through Nginx. Quick re-check: `$ ss -ltnp | grep -E ':(4000|8080)\b'` prints nothing.
5. **Optional: 2 GB swap** (the VPS has no swap, and the Docker build can use a lot of RAM). Safe, it does not touch the other projects:
   ```
   $ sudo fallocate -l 2G /swapfile
   $ sudo chmod 600 /swapfile
   $ sudo mkswap /swapfile
   $ sudo swapon /swapfile
   $ echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   $ free -h
   ```
   You should see `Swap: 2.0Gi`.

## 1. Get the code

```
$ cd /opt/apps
$ git clone https://github.com/fares12358/autorado.git
$ cd autorado
```
You should see the folders `backend`, `frontend`, `deploy`, `docs`.

## 2. Fill `.env` (names only, you type the values)

```
$ cp .env.example .env
$ nano .env
```
Fill these names. Leave every other line blank.
- `NODE_ENV=production`
- `MONGODB_URI`, `MONGODB_DB=autorado`
- `JWT_SECRET`
- `SITE_ORIGIN=https://autorado.fares-dev.tech`
- `VITE_API_URL=https://api.autorado.fares-dev.tech`
- `SMTP_USER`, `SMTP_PASS`
- `ELDORADO_MODE=real`
- `WORKER` stays **blank** for now (first start is read-only; we turn it on in step 9)
- `API_PORT`, `WEB_PORT` only if step 0.4 found a clash

Then: `$ chmod 600 .env`

Put the encryption key in a file (the key itself never goes in git):
```
$ umask 077
$ nano secrets/credentials_key        # paste the key, one line, save
$ chmod 644 secrets/credentials_key   # the container user must read it
```

## 3. Build and start

```
$ docker compose up -d --build
$ docker compose ps
$ curl -s http://127.0.0.1:4000/api/health
```
You should see both containers `running` (api becomes `healthy` after ~30 s) and `{"ok":true}`.
The build takes a few minutes on 1 vCPU. If it is killed (out of memory), tell us; we will build with `docker compose build api` then `web` one by one.

Check the log: `$ docker compose logs --tail 30 api`. You should see `[worker] boost engine is OFF: ...` (that is right for now). No red errors.

## 4. Link the domains (DNS)

At your DNS provider, make two A records that point to the VPS IP: `autorado.fares-dev.tech` and `api.autorado.fares-dev.tech`.
From your PC: `nslookup autorado.fares-dev.tech` and `nslookup api.autorado.fares-dev.tech`. You should see the VPS IP for both (DNS can take a few minutes).

## 5. Nginx (host)

Nginx 1.24 is already installed and serves your other sites (`default`, `dentos`, `dentos-tech`, `flowmarine`, `flowmarine-dev`, `mvocc`). We only ADD one new file. We do not edit any of those.

```
$ sudo cp deploy/nginx/autorado.conf.example /etc/nginx/sites-available/autorado
$ sudo ln -s /etc/nginx/sites-available/autorado /etc/nginx/sites-enabled/autorado
$ sudo nginx -t
```
You should see `syntax is ok` and `test is successful`. **Only if that is true:**
```
$ sudo systemctl reload nginx
```
If `nginx -t` shows an error, do NOT reload. Remove our link (`sudo rm /etc/nginx/sites-enabled/autorado`), run `sudo nginx -t` again, and tell us. The ports in the file match the defaults (4000 and 8080); change them only if you changed `API_PORT` / `WEB_PORT`.

Check: `$ curl -s http://api.autorado.fares-dev.tech/api/health` should print `{"ok":true}`.

## 6. SSL (certbot)

```
$ sudo certbot --nginx -d autorado.fares-dev.tech -d api.autorado.fares-dev.tech
```
Only our two names are listed, so the other sites are not changed. Choose "redirect to HTTPS". You should see "Congratulations".
Then always test before reloading: `$ sudo nginx -t` (should say `successful`) and, only then, `$ sudo systemctl reload nginx`. Renewal is automatic: `$ sudo certbot renew --dry-run` should end with "all simulated renewals succeeded".

## 7. First admin

```
$ docker compose run --rm -e ADMIN_EMAIL=you@example.com -e ADMIN_PASSWORD='a-long-password' api node scripts/seed-admin.js
$ history -c
```
You should see `Admin created: you@example.com`.

## 8. First-run checks (still read-only)

On your phone or PC:
1. https://api.autorado.fares-dev.tech/api/health shows `{"ok":true}`.
2. https://autorado.fares-dev.tech opens the landing page (padlock shown).
3. Register with a real email: the code arrives by Gmail, login works.
4. `/admin/login` signs in with the admin. Overview shows no errors.
5. Setup: add Eldorado keys of a test store. The store name must appear.
6. Restart test: `$ docker compose restart` then sign in again. Nothing lost.

Problems: "Cannot reach the server" on the site means `VITE_API_URL` was wrong when the web image was built. Fix `.env`, then `$ docker compose build --no-cache web && docker compose up -d`.

## 9. Turn the engine on (only after step 8 is good)

1. Admin Overview: the kill switch stays ON-ready (it can stop everything at once).
2. `$ nano .env` and set `WORKER=on`, then `$ docker compose up -d`.
3. `$ docker compose logs --tail 20 api`: you should see `[worker] boost engine started`.
4. Follow `docs/phase6-first-live.md` with YOUR own account first (test buyer, Live).
5. Then test the not-yet-proven parts, one at a time: item price change, pause/resume, top-up price, importer publish with ONE item (quantity 1), own picture upload, buyer-starts-chat.

## 10. Watch the server

```
$ docker stats --no-stream      # api should stay under ~400 MB
$ docker compose logs -f api    # Ctrl+C to leave
$ df -h /                       # disk
```
Check the admin Limits tab for 429s (Eldorado answered "slow down"; the server waits 60 s by itself).

## Update later

```
$ cd /opt/apps/autorado && git pull && docker compose up -d --build
```

## Roll back

- **Code went wrong:** `$ git log --oneline -5`, then `$ git checkout <older commit> && docker compose up -d --build`.
- **Engine misbehaves:** admin Overview kill switch (instant), or set `WORKER=` blank in `.env` and `$ docker compose up -d`.
- **Remove everything of Autorado:** `$ docker compose down`, `$ sudo rm /etc/nginx/sites-enabled/autorado`, then `sudo nginx -t`, and only if it says successful `sudo systemctl reload nginx`. Other projects are not touched. DNS stays as is.
- **Fallback for users:** the old Vercel backend (tag `backend-vercel-0.10.0`) and extension 0.30.0 were never changed, so users can go back to them.

## Can this server carry 20 stores?

Yes for about 20 stores. The work is mostly waiting for Eldorado answers, not heavy CPU. Expect the api container at roughly 150 to 400 MB RAM and low CPU. The things to watch: the other 4 projects share the same CPU and RAM, Eldorado may answer 429 when many stores call from one IP (not yet tested at that size; the server waits 60 s and logs it), and the Atlas free tier is small. If `docker stats` shows the api near 600 MB or the CPU stuck high, tell us before adding more users.

## Chat pictures (uploads)

Chat pictures are files in the Docker volume `uploads` (mounted at `/app/uploads`); MongoDB keeps only the reference. The volume survives `docker compose up -d --build`. Do not run `docker compose down -v` (it deletes volumes).
Host Nginx: the API server block must have `client_max_body_size 25m;` (Nginx's default of 1 MB refuses bigger pictures). After editing: `sudo nginx -t && sudo systemctl reload nginx`.
Pictures that were saved in the database before are moved to files automatically at the first start.
