# Phase 6: first Live run (fares only, on his own account)

Goal: the server sends real offers for fares's own Eldorado account, a few at a time, with the test buyer first.
**Nothing here runs until fares says so.** This is the exact list.

## Before you start (once)
1. Merge all open pull requests. Pull `main` and run `npm install` in `backend` and `frontend`.
2. In `backend/.env`: your Atlas connection string, Gmail app password, `JWT_SECRET`, `CREDENTIALS_KEY`, and
   `ELDORADO_MODE=real`, `WORKER=on`. (Keys stay only in your `.env`, never in git.)
3. Switch the **Chrome extension bot OFF** (and the old Vercel backend keeps running for the extension only). Two bots must never answer the same request.
4. Start the backend (`npm start`). You must see `[worker] boost engine started`.
5. Start the website (`npm run dev` in `frontend`) and log in.

## Step 1: connect and set up (no sending)
1. Setup: enter your client id and secret. Check the store name is `DMX_Booster`.
2. Boost games: add League of Legends, set prices for **Custom request** only (one flat price, high on purpose, for example 100 USD).
3. Messages: write the offer message. Chat: turn the Chat switch on for Custom request, write the text.
4. Boost bot: **Test buyer** = the name of a buyer account you control. The bot answers only that buyer.
5. Save.

## Step 2: first Live (one offer)
1. Make a boosting request from your test buyer account (LoL, Custom request).
2. Switch the bot to **Live** (top bar). Confirm.
3. Watch Home ("Last check ... s ago") and Boost bot, Logs. Within a few seconds the log must show `SENT` with price 100.
4. On Eldorado: the offer exists once, price 100 USD, your message. The chat message arrived once (if the buyer does not have to start the chat; if the buyer must start it, open the chat from the buyer side and the message must come by itself).
5. Switch Live to **Off**. Withdraw the test offer on Eldorado.

Stop and tell me if anything is different: wrong price, two offers, no chat, an error in Logs or Activity.

## Step 3: the checks I want you to do on purpose
- Switch Live off and on again while a second test request waits: that request must be skipped (marked as seen), not answered.
- Restart the backend (Ctrl+C, start again) with Live on: no second offer for the same request.
- Admin, Overview, Boost engine switch **off**: the bot stops within a second. Switch it on again.

## Step 4: remove the test buyer (the real Live)
1. Clear **Test buyer**, set real prices for the games you want, Save.
2. Live. Watch for a day: Logs, Activity, Limits. Look for wrong prices and for 429 in Limits.
3. If something is wrong: Off first, then tell me.

## Go / no-go
0 duplicate offers, 0 wrong prices, chat message arrives once. Your word is the go.

## Not yet proven on the real Eldorado
Chat picture send, buyer-starts-chat on the server, offer and chat limits at scale. Test the picture last, with the test buyer.
