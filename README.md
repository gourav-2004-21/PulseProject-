# Pulse — Paid Audio-Call App

Compact backend + React Native (Expo) client for the Pulse engineering assessment (`KNV-ENG-2026-001`).

**Chosen Track:** RN Expo (with Node.js / TypeScript backend)

## Seeded Accounts
- **Caller:** `+910000000001` (starts with `₹0` balance)
- **Listener:** `Asha` (`listener_id: "listener_asha"`)

## Billing Model
- **Rate:** ₹1 per started minute (`startedMinute = Math.floor(elapsedSeconds / 60) + 1`).
- **Connect Debit:** ₹1 is debited immediately when `POST /calls` succeeds (covering minute 1: `0–59s`).
- **Heartbeat:** Client sends `POST /calls/:id/heartbeat` every ~15s. Multiple heartbeats in the same minute do **not** trigger additional charges.
- **Auto-End at Zero:** When a new minute starts and the wallet balance reaches `₹0` (or cannot cover the next minute), the server marks the call `ended` (`end_reason: "zero_balance"`) with no extra debit.

## Run Steps

### 1. Backend
```bash
cd backend
npm install
npm run dev
```
Server runs on `http://localhost:3000`.

### 2. Run Backend Tests
```bash
cd backend
npm test
```

### 3. Mobile Client (Expo)
```bash
cd client
npm install
npm start
```
- Press `a` for Android emulator (uses `http://10.0.2.2:3000` automatically) or `w` for web (`http://localhost:3000`).
- On a physical device, update the **Backend URL** field on the Login screen to your machine's LAN IP (e.g. `http://192.168.1.x:3000`).

## How to Top Up & Place a Call
1. On the Login screen, tap **Request OTP** (the `dev_code` is logged on the server and returned in the response).
2. Tap **Verify & Login**.
3. On the Home screen, tap **Top up +₹5** (`POST /wallet/topups`).
4. Tap **Call Asha (₹1/min)** (`POST /calls`).
5. Observe the server-driven elapsed timer and remaining balance updating every 15s, then tap **End Call** or let it auto-end at `₹0`.
