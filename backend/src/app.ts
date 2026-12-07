import crypto from 'node:crypto';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createStore, type Call, type Caller, type Store } from './store.js';

const OTP_TTL_MS = 5 * 60 * 1000;
const RATE_PER_MINUTE = 1;

interface AuthenticatedRequest extends Request {
  caller?: Caller;
}

export interface AppOptions {
  now?: () => number;
  store?: Store;
}

export function createApp(options: AppOptions = {}) {
  const now = options.now ?? (() => Date.now());
  const store = options.store ?? createStore();

  const app = express();
  app.use(cors());
  app.use(express.json());

  function findCallerByPhone(phone: string): Caller | undefined {
    for (const caller of store.callers.values()) {
      if (caller.phone === phone) return caller;
    }
    return undefined;
  }

  function findActiveCallForCaller(callerId: string): Call | undefined {
    for (const call of store.calls.values()) {
      if (call.callerId === callerId && call.status === 'active') {
        return call;
      }
    }
    return undefined;
  }

  function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    const header = req.header('authorization');
    const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : undefined;
    if (!token) {
      res.status(401).json({ error: 'Missing bearer token' });
      return;
    }
    const callerId = store.tokens.get(token);
    const caller = callerId ? store.callers.get(callerId) : undefined;
    if (!caller) {
      res.status(401).json({ error: 'Invalid or expired token' });
      return;
    }
    req.caller = caller;
    next();
  }

  app.get('/health', (_req, res) => {
    res.json({ ok: true });
  });

  // 1. Auth: OTP Request
  app.post('/auth/otp/request', (req, res) => {
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    if (!phone) {
      res.status(400).json({ error: 'phone is required' });
      return;
    }

    const caller = findCallerByPhone(phone);
    if (!caller) {
      res.status(404).json({ error: 'Caller not found. Use seeded phone +910000000001' });
      return;
    }

    const code = String(Math.floor(100000 + Math.random() * 900000));
    store.otps.set(phone, { code, expiresAt: now() + OTP_TTL_MS });
    console.log(`[MOCK SMS] OTP for ${phone}: ${code}`);

    res.json({
      message: 'OTP sent (mocked)',
      dev_code: code,
      expires_in_seconds: OTP_TTL_MS / 1000,
    });
  });

  // 2. Auth: OTP Verify
  app.post('/auth/otp/verify', (req, res) => {
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    if (!phone || !code) {
      res.status(400).json({ error: 'phone and code are required' });
      return;
    }

    const record = store.otps.get(phone);
    if (!record || record.code !== code || record.expiresAt < now()) {
      res.status(401).json({ error: 'Invalid or expired OTP' });
      return;
    }

    const caller = findCallerByPhone(phone);
    if (!caller) {
      res.status(404).json({ error: 'Caller not found' });
      return;
    }

    store.otps.delete(phone);
    const token = crypto.randomUUID();
    store.tokens.set(token, caller.id);

    res.json({
      token,
      caller: {
        id: caller.id,
        phone: caller.phone,
        balance: caller.balance,
      },
    });
  });

  // 3. Wallet: Get Balance
  app.get('/wallet', requireAuth, (req: AuthenticatedRequest, res) => {
    const caller = req.caller!;
    res.json({ balance: caller.balance });
  });

  // 4. Wallet: Mock Top-up
  app.post('/wallet/topups', requireAuth, (req: AuthenticatedRequest, res) => {
    const caller = req.caller!;
    const amount = Number(req.body?.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'amount must be a positive number' });
      return;
    }

    caller.balance += Math.floor(amount);
    res.json({ balance: caller.balance });
  });

  // 5. Calls: Start Call (debits ₹1 for the first started minute on connect)
  app.post('/calls', requireAuth, (req: AuthenticatedRequest, res) => {
    const caller = req.caller!;
    const listenerId =
      typeof req.body?.listener_id === 'string' ? req.body.listener_id.trim() : 'listener_asha';

    const listener = store.listeners.get(listenerId);
    if (!listener) {
      res.status(404).json({ error: 'Listener not found' });
      return;
    }

    // Idempotent against double-tap: return existing active call if one exists
    const existing = findActiveCallForCaller(caller.id);
    if (existing) {
      const elapsedSeconds = Math.max(0, Math.floor((now() - existing.startedAt) / 1000));
      res.json({
        id: existing.id,
        listener,
        status: existing.status,
        elapsed_seconds: elapsedSeconds,
        billed_minutes: existing.billedMinutes,
        balance: caller.balance,
      });
      return;
    }

    if (caller.balance < RATE_PER_MINUTE) {
      res.status(402).json({ error: 'Insufficient balance. Please top up before calling.' });
      return;
    }

    caller.balance -= RATE_PER_MINUTE;
    const call: Call = {
      id: `call_${crypto.randomUUID().slice(0, 8)}`,
      callerId: caller.id,
      listenerId: listener.id,
      startedAt: now(),
      billedMinutes: 1,
      status: 'active',
    };
    store.calls.set(call.id, call);

    res.status(201).json({
      id: call.id,
      listener,
      status: call.status,
      elapsed_seconds: 0,
      billed_minutes: call.billedMinutes,
      balance: caller.balance,
    });
  });

  // 6. Calls: Heartbeat (~15s while connected)
  app.post('/calls/:id/heartbeat', requireAuth, (req: AuthenticatedRequest, res) => {
    const caller = req.caller!;
    const callId = String(req.params.id);
    const call = store.calls.get(callId);

    if (!call || call.callerId !== caller.id) {
      res.status(404).json({ error: 'Call not found' });
      return;
    }

    if (call.status === 'ended') {
      const elapsedSeconds = Math.max(
        0,
        Math.floor(((call.endedAt ?? now()) - call.startedAt) / 1000),
      );
      res.json({
        id: call.id,
        status: call.status,
        end_reason: call.endReason,
        elapsed_seconds: elapsedSeconds,
        billed_minutes: call.billedMinutes,
        balance: caller.balance,
      });
      return;
    }

    const currentTime = now();
    const elapsedSeconds = Math.max(0, Math.floor((currentTime - call.startedAt) / 1000));
    const startedMinute = Math.floor(elapsedSeconds / 60) + 1;

    if (startedMinute > call.billedMinutes) {
      const minutesToBill = startedMinute - call.billedMinutes;
      const cost = minutesToBill * RATE_PER_MINUTE;

      if (caller.balance < cost) {
        // Not enough balance for the newly started minute: auto-end with no extra debit
        call.status = 'ended';
        call.endedAt = currentTime;
        call.endReason = 'zero_balance';
      } else {
        caller.balance -= cost;
        call.billedMinutes = startedMinute;

        if (caller.balance === 0) {
          call.status = 'ended';
          call.endedAt = currentTime;
          call.endReason = 'zero_balance';
        }
      }
    }

    res.json({
      id: call.id,
      status: call.status,
      end_reason: call.endReason,
      elapsed_seconds: elapsedSeconds,
      billed_minutes: call.billedMinutes,
      balance: caller.balance,
    });
  });

  // 7. Calls: End Call
  app.post('/calls/:id/end', requireAuth, (req: AuthenticatedRequest, res) => {
    const caller = req.caller!;
    const callId = String(req.params.id);
    const call = store.calls.get(callId);

    if (!call || call.callerId !== caller.id) {
      res.status(404).json({ error: 'Call not found' });
      return;
    }

    const currentTime = now();
    if (call.status === 'active') {
      call.status = 'ended';
      call.endedAt = currentTime;
      call.endReason = 'user_hangup';
    }

    const elapsedSeconds = Math.max(
      0,
      Math.floor(((call.endedAt ?? currentTime) - call.startedAt) / 1000),
    );

    res.json({
      id: call.id,
      status: call.status,
      end_reason: call.endReason,
      elapsed_seconds: elapsedSeconds,
      billed_minutes: call.billedMinutes,
      balance: caller.balance,
    });
  });

  return app;
}
