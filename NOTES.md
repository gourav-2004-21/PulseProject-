# NOTES.md

## Key Design Decisions
1. **Server as Single Source of Truth:** All billing math (`startedMinute = Math.floor(elapsedSeconds / 60) + 1`) and balance mutations happen on the backend. The client only displays `elapsed_seconds` and `balance` returned by the server.
2. **Debit on Connect:** `POST /calls` debits ₹1 upfront for minute 1 and sets `billedMinutes = 1`. This guarantees a caller with `₹0` cannot start a call and keeps heartbeat logic simple.
3. **Double-Tap Protection:** Both client-side (`busy` lock on the Call button) and server-side (returning the existing active call if one is already in progress for that caller) prevent duplicate calls.
4. **Injectable Clock for Testing:** `createApp({ now })` accepts a custom clock function so tests can deterministically simulate 15s heartbeats and 61s minute rollovers without `sleep()`.

## One Thing the AI Got Wrong (Fixed by Hand)
- The initial `POST /calls` implementation did not guard against rapid double-taps, which could create two concurrent active calls and double-debit ₹1. I fixed this by adding server-side active-call idempotency (returning the existing active call if one is already open for the caller) alongside a client-side `busy` lock on the Call button.
