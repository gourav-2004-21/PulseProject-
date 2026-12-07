export interface Caller {
  id: string;
  phone: string;
  balance: number;
}

export interface Listener {
  id: string;
  name: string;
}

export interface OtpRecord {
  code: string;
  expiresAt: number;
}

export type CallStatus = 'active' | 'ended';
export type EndReason = 'user_hangup' | 'zero_balance';

export interface Call {
  id: string;
  callerId: string;
  listenerId: string;
  startedAt: number;
  endedAt?: number;
  billedMinutes: number;
  status: CallStatus;
  endReason?: EndReason;
}

export interface Store {
  callers: Map<string, Caller>;
  listeners: Map<string, Listener>;
  otps: Map<string, OtpRecord>;
  tokens: Map<string, string>; // token -> callerId
  calls: Map<string, Call>;
}

export function createStore(): Store {
  const callers = new Map<string, Caller>();
  const seededCaller: Caller = {
    id: 'caller_1',
    phone: '+910000000001',
    balance: 0,
  };
  callers.set(seededCaller.id, seededCaller);

  const listeners = new Map<string, Listener>();
  const seededListener: Listener = {
    id: 'listener_asha',
    name: 'Asha',
  };
  listeners.set(seededListener.id, seededListener);

  return {
    callers,
    listeners,
    otps: new Map(),
    tokens: new Map(),
    calls: new Map(),
  };
}
