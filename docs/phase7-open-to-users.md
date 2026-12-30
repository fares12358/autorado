# Phase 7: open to users in batches

Goal: more accounts go Live on their own Eldorado keys while the admin watches the dashboards. Go / no-go: grow only while things stay calm.

## What to watch (admin area)
- **Bots** page: every Live account, last check, offers today, errors today, limit hits (24 h), waiting chats. Refreshes every 5 s. Red numbers = look at it.
- **Limits** page: every 429 / 403 from Eldorado per account, endpoint and time. A 429 means the account waited 60 s and tried again.
- **Overview**: accounts, bots Live, limit hits in 24 hours, and the **Boost engine switch** (stops every bot at once).

## Batches
1. Batch 1: 2 users. Watch for a day. 2. Batch 2: 5. 3. Batch 3: 10. 4. Batch 4: 20.
Move on only when limit hits stay near zero, errors are explained, and no user reports a wrong price or a double offer.
Many users from one IP is not tested yet (one server IP talks to Eldorado for everybody): if limit hits grow with each batch, stop and tell me.

## What a user must do
Register, confirm the email code, Setup (keys), set prices, set the offer message, Live. The admin sets games and access dates per account in Users.

## If something goes wrong
- One account: Users, open it, **Block account** or **Sign out everywhere**. Its bot also stops by itself when access ends or keys are rejected.
- Everything: Overview, Boost engine switch off.
