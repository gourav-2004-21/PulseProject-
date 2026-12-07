import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Platform,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

// Android emulator uses 10.0.2.2 to reach host localhost; iOS/web use localhost.
const DEFAULT_API_URL =
  Platform.OS === 'android' ? 'http://10.0.2.2:3000' : 'http://localhost:3000';

type Screen = 'login' | 'home' | 'in_call';

interface ActiveCall {
  id: string;
  listenerName: string;
  elapsedSeconds: number;
  status: 'active' | 'ended';
}

export default function App() {
  const [apiUrl, setApiUrl] = useState(DEFAULT_API_URL);
  const [screen, setScreen] = useState<Screen>('login');

  // Auth state
  const [phone, setPhone] = useState('+910000000001');
  const [otp, setOtp] = useState('');
  const [devCodeHint, setDevCodeHint] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);

  // Wallet & call state
  const [balance, setBalance] = useState<number>(0);
  const [call, setCall] = useState<ActiveCall | null>(null);
  const [busy, setBusy] = useState(false);

  const heartbeatTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  function stopHeartbeat() {
    if (heartbeatTimerRef.current) {
      clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = null;
    }
  }

  useEffect(() => {
    return () => stopHeartbeat();
  }, []);

  async function apiFetch(path: string, options: RequestInit = {}) {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(options.headers as Record<string, string> | undefined),
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(`${apiUrl}${path}`, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  async function handleRequestOtp() {
    setBusy(true);
    try {
      const data = await apiFetch('/auth/otp/request', {
        method: 'POST',
        body: JSON.stringify({ phone }),
      });
      setDevCodeHint(data.dev_code ?? null);
      if (data.dev_code) {
        setOtp(data.dev_code);
      }
    } catch (err: any) {
      Alert.alert('OTP Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyOtp() {
    setBusy(true);
    try {
      const data = await apiFetch('/auth/otp/verify', {
        method: 'POST',
        body: JSON.stringify({ phone, code: otp }),
      });
      setToken(data.token);
      setBalance(data.caller.balance);
      setScreen('home');
    } catch (err: any) {
      Alert.alert('Login Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleTopUp(amount: number) {
    setBusy(true);
    try {
      const data = await apiFetch('/wallet/topups', {
        method: 'POST',
        body: JSON.stringify({ amount }),
      });
      setBalance(data.balance);
    } catch (err: any) {
      Alert.alert('Top-up Error', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function sendHeartbeat(callId: string) {
    try {
      const data = await apiFetch(`/calls/${callId}/heartbeat`, {
        method: 'POST',
      });
      setBalance(data.balance);
      setCall((prev) =>
        prev
          ? {
              ...prev,
              elapsedSeconds: data.elapsed_seconds,
              status: data.status,
            }
          : null,
      );
      if (data.status === 'ended') {
        stopHeartbeat();
        Alert.alert(
          'Call Ended',
          data.end_reason === 'zero_balance'
            ? 'Your wallet balance reached ₹0.'
            : 'Call ended.',
        );
        setCall(null);
        setScreen('home');
      }
    } catch (err: any) {
      console.warn('Heartbeat failed:', err.message);
    }
  }

  async function handleStartCall() {
    // Double-tap protection
    if (busy || call?.status === 'active') return;
    setBusy(true);
    try {
      const data = await apiFetch('/calls', {
        method: 'POST',
        body: JSON.stringify({ listener_id: 'listener_asha' }),
      });
      setBalance(data.balance);
      setCall({
        id: data.id,
        listenerName: data.listener?.name ?? 'Asha',
        elapsedSeconds: data.elapsed_seconds ?? 0,
        status: data.status,
      });
      setScreen('in_call');

      stopHeartbeat();
      heartbeatTimerRef.current = setInterval(() => {
        sendHeartbeat(data.id);
      }, 15_000);
    } catch (err: any) {
      Alert.alert('Cannot Start Call', err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleEndCall() {
    if (!call || busy) return;
    setBusy(true);
    stopHeartbeat();
    try {
      const data = await apiFetch(`/calls/${call.id}/end`, {
        method: 'POST',
      });
      setBalance(data.balance);
    } catch (err: any) {
      Alert.alert('End Call Error', err.message);
    } finally {
      setCall(null);
      setScreen('home');
      setBusy(false);
    }
  }

  function formatDuration(seconds: number) {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>Pulse</Text>

        {screen === 'login' && (
          <>
            <Text style={styles.label}>Backend URL</Text>
            <TextInput
              style={styles.input}
              value={apiUrl}
              onChangeText={setApiUrl}
              autoCapitalize="none"
            />

            <Text style={styles.label}>Phone Number</Text>
            <TextInput
              style={styles.input}
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
            />

            <TouchableOpacity
              style={styles.secondaryButton}
              onPress={handleRequestOtp}
              disabled={busy}
            >
              <Text style={styles.secondaryButtonText}>Request OTP</Text>
            </TouchableOpacity>

            {devCodeHint && (
              <Text style={styles.hint}>Dev OTP: {devCodeHint}</Text>
            )}

            <Text style={styles.label}>OTP Code</Text>
            <TextInput
              style={styles.input}
              value={otp}
              onChangeText={setOtp}
              keyboardType="number-pad"
              placeholder="Enter 6-digit OTP"
            />

            <TouchableOpacity
              style={styles.primaryButton}
              onPress={handleVerifyOtp}
              disabled={busy}
            >
              {busy ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryButtonText}>Verify & Login</Text>
              )}
            </TouchableOpacity>
          </>
        )}

        {screen === 'home' && (
          <>
            <Text style={styles.subtitle}>Signed in as {phone}</Text>
            <View style={styles.balanceBox}>
              <Text style={styles.balanceLabel}>Wallet Balance</Text>
              <Text style={styles.balanceValue}>₹{balance}</Text>
            </View>

            <TouchableOpacity
              style={styles.secondaryButton}
              onPress={() => handleTopUp(5)}
              disabled={busy}
            >
              <Text style={styles.secondaryButtonText}>Top up +₹5</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.primaryButton, busy && styles.disabledButton]}
              onPress={handleStartCall}
              disabled={busy}
            >
              {busy ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.primaryButtonText}>Call Asha (₹1/min)</Text>
              )}
            </TouchableOpacity>
          </>
        )}

        {screen === 'in_call' && call && (
          <>
            <Text style={styles.subtitle}>Connected to {call.listenerName}</Text>
            <View style={styles.balanceBox}>
              <Text style={styles.balanceLabel}>Elapsed (Server)</Text>
              <Text style={styles.balanceValue}>
                {formatDuration(call.elapsedSeconds)}
              </Text>
              <Text style={[styles.balanceLabel, { marginTop: 12 }]}>
                Remaining Balance (Server)
              </Text>
              <Text style={styles.balanceValue}>₹{balance}</Text>
            </View>

            <TouchableOpacity
              style={styles.dangerButton}
              onPress={handleEndCall}
              disabled={busy}
            >
              <Text style={styles.primaryButtonText}>End Call</Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f6fa',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 20,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    marginBottom: 16,
    textAlign: 'center',
    color: '#111827',
  },
  subtitle: {
    fontSize: 15,
    color: '#4b5563',
    textAlign: 'center',
    marginBottom: 16,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 6,
    marginTop: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    marginBottom: 8,
  },
  hint: {
    fontSize: 13,
    color: '#059669',
    marginBottom: 8,
    fontWeight: '600',
  },
  balanceBox: {
    backgroundColor: '#f9fafb',
    borderRadius: 10,
    padding: 16,
    alignItems: 'center',
    marginBottom: 16,
  },
  balanceLabel: {
    fontSize: 13,
    color: '#6b7280',
  },
  balanceValue: {
    fontSize: 32,
    fontWeight: '700',
    color: '#111827',
    marginTop: 4,
  },
  primaryButton: {
    backgroundColor: '#2563eb',
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 10,
  },
  secondaryButton: {
    backgroundColor: '#e5e7eb',
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 8,
  },
  dangerButton: {
    backgroundColor: '#dc2626',
    borderRadius: 8,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 10,
  },
  disabledButton: {
    opacity: 0.6,
  },
  primaryButtonText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  secondaryButtonText: {
    color: '#111827',
    fontSize: 15,
    fontWeight: '600',
  },
});
