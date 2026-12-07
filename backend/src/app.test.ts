import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from './app.js';

async function setupAuthenticatedCaller(
  app: ReturnType<typeof createApp>,
  topUpAmount: number,
) {
  const otpRes = await request(app)
    .post('/auth/otp/request')
    .send({ phone: '+910000000001' });
  expect(otpRes.status).toBe(200);
  const code = otpRes.body.dev_code as string;

  const verifyRes = await request(app)
    .post('/auth/otp/verify')
    .send({ phone: '+910000000001', code });
  expect(verifyRes.status).toBe(200);
  const token = verifyRes.body.token as string;

  if (topUpAmount > 0) {
    const topupRes = await request(app)
      .post('/wallet/topups')
      .set('Authorization', `Bearer ${token}`)
      .send({ amount: topUpAmount });
    expect(topupRes.status).toBe(200);
  }

  return token;
}

describe('Pulse Billing & Call Lifecycle', () => {
  it('1. double heartbeat in the same minute results in only one charge', async () => {
    let currentTime = 1_000_000;
    const app = createApp({ now: () => currentTime });
    const token = await setupAuthenticatedCaller(app, 5);

    // Start call -> debits ₹1 for minute 1 (balance: 5 -> 4)
    const startRes = await request(app)
      .post('/calls')
      .set('Authorization', `Bearer ${token}`)
      .send({ listener_id: 'listener_asha' });
    expect(startRes.status).toBe(201);
    expect(startRes.body.balance).toBe(4);
    const callId = startRes.body.id as string;

    // First heartbeat at 15s (still minute 1) -> no extra charge
    currentTime += 15_000;
    const hb1 = await request(app)
      .post(`/calls/${callId}/heartbeat`)
      .set('Authorization', `Bearer ${token}`);
    expect(hb1.status).toBe(200);
    expect(hb1.body.balance).toBe(4);
    expect(hb1.body.billed_minutes).toBe(1);

    // Second heartbeat at 30s (still minute 1) -> no extra charge
    currentTime += 15_000;
    const hb2 = await request(app)
      .post(`/calls/${callId}/heartbeat`)
      .set('Authorization', `Bearer ${token}`);
    expect(hb2.status).toBe(200);
    expect(hb2.body.balance).toBe(4);
    expect(hb2.body.billed_minutes).toBe(1);

    // Heartbeat at 61s (minute 2) -> bills ₹1 more (balance: 4 -> 3)
    currentTime += 31_000;
    const hb3 = await request(app)
      .post(`/calls/${callId}/heartbeat`)
      .set('Authorization', `Bearer ${token}`);
    expect(hb3.status).toBe(200);
    expect(hb3.body.balance).toBe(3);
    expect(hb3.body.billed_minutes).toBe(2);
  });

  it('2. call auto-ends at zero balance with no extra debit', async () => {
    let currentTime = 2_000_000;
    const app = createApp({ now: () => currentTime });
    const token = await setupAuthenticatedCaller(app, 2);

    // Start call -> debits ₹1 for minute 1 (balance: 2 -> 1)
    const startRes = await request(app)
      .post('/calls')
      .set('Authorization', `Bearer ${token}`)
      .send({ listener_id: 'listener_asha' });
    expect(startRes.status).toBe(201);
    expect(startRes.body.balance).toBe(1);
    const callId = startRes.body.id as string;

    // Heartbeat at 61s (minute 2) -> debits ₹1 (balance: 1 -> 0) and auto-ends
    currentTime += 61_000;
    const hb1 = await request(app)
      .post(`/calls/${callId}/heartbeat`)
      .set('Authorization', `Bearer ${token}`);
    expect(hb1.status).toBe(200);
    expect(hb1.body.balance).toBe(0);
    expect(hb1.body.status).toBe('ended');
    expect(hb1.body.end_reason).toBe('zero_balance');

    // Subsequent heartbeat after auto-end -> stays ended, no extra debit (balance stays 0)
    currentTime += 15_000;
    const hb2 = await request(app)
      .post(`/calls/${callId}/heartbeat`)
      .set('Authorization', `Bearer ${token}`);
    expect(hb2.status).toBe(200);
    expect(hb2.body.balance).toBe(0);
    expect(hb2.body.status).toBe('ended');
  });
});
