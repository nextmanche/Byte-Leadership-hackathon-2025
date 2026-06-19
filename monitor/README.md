# FIFA World Cup 2026 — Ticket Availability Monitor

Watches FIFA's official ticket portal for availability and alerts you the instant
something good (an England match or any knockout round) becomes buyable — so you
stop refreshing for hours. It can auto-read your FIFA OTP from Gmail to keep the
session alive and pre-stage seats in the cart, then hands off to you to pay.

## What it does — and what it deliberately does NOT do

A human passes every security gate. The tool:

- ✅ Keeps your logged-in session open in a real browser (persistent profile).
- ✅ Learns the portal's inventory API at runtime and polls it politely (jittered).
- ✅ Detects new availability, classifies it, and alerts via Telegram + SMS.
- ✅ Reads your own OTP email (read-only Gmail) and fills it into the live session.
- ✅ Optionally adds your 2 seats to the cart so they're held while you come to pay.

It will **never**: solve captchas, bypass the Queue-it waiting room, run multiple
accounts/sessions, or complete payment. This keeps you on the right side of FIFA's
terms and the BOTS Act, and is far more robust. You personally pass captcha + queue
and click the final purchase.

> ⚠️ Run this on a machine you control that stays awake 24/7 (your own desktop/mini-PC).
> It needs your live login and Gmail token, so it cannot run in a throwaway cloud session.

## Architecture

```
monitor/
  index.ts        main watch loop (poll → diff → classify → alert → optional auto-cart)
  config.ts       env + priority tiers (zod-validated)
  browser.ts      Playwright persistent headed Chromium + gate detection
  learn.ts        runtime endpoint discovery via network interception
  poll.ts         replay the learned endpoint; normalize JSON; DOM fallback
  diff.ts         change detection (alert only on new availability / more seats)
  classify.ts     tier A (England / knockouts) vs B (anything else)
  gmail.ts        read-only Gmail OTP reader
  otp.ts          fill the OTP into the live session when prompted
  autocart.ts     best-effort seat-hold in the open session (never pays)
  notify/         Telegram (primary) + Twilio SMS (tier-A backup)
  scripts/        learn / auth / test-alert entry points
  state/          gitignored: secrets, session, snapshots, learned endpoint
```

## Setup

From the repo root:

```bash
npm install
npx playwright install chromium      # one-time browser download
cp monitor/.env.example monitor/.env # then fill in the values
```

### 1. Telegram (primary alerts)
- Message **@BotFather**, create a bot, copy the token → `TELEGRAM_BOT_TOKEN`.
- Message your new bot once, then open `@userinfobot` to get your numeric chat id →
  `TELEGRAM_CHAT_ID`.

### 2. Twilio SMS (tier-A backup) — optional
- Add `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, a Twilio `TWILIO_FROM` number, and
  your `TWILIO_TO` phone.

### 3. Gmail OTP reader
- In Google Cloud Console: create a project, enable the **Gmail API**, and create an
  **OAuth client → Desktop app**. Download the JSON to
  `monitor/state/gmail-credentials.json`.
- Add `http://localhost:53682/oauth2callback` as an authorized redirect URI.
- Authorize (read-only) once:
  ```bash
  npm run monitor:auth
  ```

### 4. Verify alerts
```bash
npm run monitor:test-alert    # sends a sample tier-A alert to Telegram + SMS
```

### 5. Learn the availability endpoint (one-time, repeat if it ever rotates)
```bash
npm run monitor:learn
```
A browser opens. Log in, clear the captcha + waiting room, open the match/availability
view, then press Enter in the terminal and pick the best captured endpoint.

### 6. Run the watcher
```bash
npm run monitor
```
Leave it running. When availability appears you'll get a Telegram (and, for can't-miss
games, an SMS) with a link straight to the match. Pre-save a payment card in your FIFA
account so checkout takes seconds.

## Tuning

Everything is in `monitor/.env`. Common tweaks: `TEAMS_CANT_MISS` (add more teams),
`WANT_QTY`, `POLL_MIN_MS`/`POLL_MAX_MS`, and `ENABLE_AUTOCART=false` for pure alerting.

## Tests

```bash
npm test                  # diff + classify logic
npm run monitor:typecheck # type-check the worker
```

## Notes & limits

- The JSON normalizer in `poll.ts` and the selectors in `autocart.ts`/`poll.ts` are
  intentionally broad because FIFA's exact shapes aren't public. After your first
  `monitor:learn`, tighten `normalizeItem` to the real fields you captured.
- If the session expires or a gate reappears, the loop pauses and pings you to re-enter
  — it won't try to get past it on its own.
- "Face value" isn't guaranteed even on FIFA (dynamic pricing); alerts include the price
  so you decide.
```
