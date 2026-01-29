import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

// ✅ usa a MESMA instância/diagnósticos do services/api
import { http, pingCleartextProbe, pingHealth } from '../services/api';

const TOKEN_PATH = '/api/token/'; // apenas para log

const theme = {
  bg: '#F7F8FA',
  surface: '#FFFFFF',
  surface2: '#F1F3F6',
  border: '#E5E7EB',
  text: '#0E1111',
  sub: '#475569',
  black: '#000000',
  blackText: '#FFFFFF',
  pill: '#EEF1F6',
  yellow: '#FFD600',
};

type LoginResult = { ok: boolean; reason?: string };

// ---------- helper: fetch com timeout para /api/token/ ----------
async function fetchTokenWithTimeout(u: string, p: string, ms = 10000) {
  const base = String(http?.defaults?.baseURL || '');
  const url = `${base}${TOKEN_PATH}`;
  const ctrl = new AbortController();
  const id = setTimeout(() => ctrl.abort('timeout'), ms);

  try {
    console.log('LOGIN → FETCH', url);
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: u, password: p }),
      signal: ctrl.signal,
    });

    const txt = await res.text();
    let data: any = null;
    try { data = txt ? JSON.parse(txt) : null; } catch { /* ignore parse error */ }

    if (!res.ok) {
      const reason =
        data?.detail ||
        data?.non_field_errors?.[0] ||
        `${res.status} ${res.statusText}`;
      return { ok: false, reason };
    }

    const access = data?.access;
    const refresh = data?.refresh;
    if (!access || !refresh) {
      return { ok: false, reason: 'Token payload missing.' };
    }

    // Persistência padrão (sessão atual)
    await AsyncStorage.multiSet([
      ['access', access],
      ['refresh', refresh],
      ['username', u],
    ]);

    // Multiusuário offline (map por username)
    const raw = await AsyncStorage.getItem('offlineUsers');
    const map = raw ? JSON.parse(raw) : {};
    map[u] = { access, refresh, savedAt: Date.now() };
    await AsyncStorage.setItem('offlineUsers', JSON.stringify(map));

    return { ok: true };
  } finally {
    clearTimeout(id);
  }
}

// ---------- Login robusto com timeout + fallback offline ----------
async function doLogin(username: string, password: string): Promise<LoginResult> {
  const u = username.trim();
  try {
    // 1) tenta com timeout (resolve travas de rede/SSL/DNS)
    const r = await fetchTokenWithTimeout(u, password, 10000);
    if (r.ok) return { ok: true };

    await AsyncStorage.setItem(
      'lastLoginErr',
      JSON.stringify({ reason: r.reason, at: Date.now(), user: u })
    );
    return { ok: false, reason: r.reason || 'Login failed.' };
  } catch (e: any) {
    // 2) fallback offline multiusuário
    const raw = await AsyncStorage.getItem('offlineUsers');
    const map = raw ? JSON.parse(raw) : {};
    if (map[u]?.access) {
      await AsyncStorage.multiSet([
        ['access', map[u].access],
        ['refresh', map[u].refresh],
        ['username', u],
      ]);
      return { ok: true };
    }
    const msg = e?.name === 'AbortError' ? 'Network timeout.' : 'Network unavailable or server error.';
    await AsyncStorage.setItem(
      'lastLoginErr',
      JSON.stringify({ error: String(e?.message || e), at: Date.now(), user: u })
    );
    return { ok: false, reason: msg };
  }
}

export default function LoginScreen() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [secure, setSecure] = useState(true);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // inputs
  const [focus, setFocus] = useState<'username' | 'password' | null>(null);

  // offline UI
  const [savedUser, setSavedUser] = useState<string | null>(null);
  const [hasOffline, setHasOffline] = useState(false);

  useEffect(() => {
    (async () => {
      const sa = await AsyncStorage.getItem('access');
      const su = await AsyncStorage.getItem('username');
      setSavedUser(su);
      setHasOffline(!!sa && !!su);
      console.log('BASE_URL =', String(http?.defaults?.baseURL || 'N/A'));
    })();
  }, []);

  useEffect(() => {
    (async () => {
      const u = username.trim();
      if (!u) {
        setHasOffline(false);
        setSavedUser(null);
        return;
      }
      const offlineUsersRaw = await AsyncStorage.getItem('offlineUsers');
      const offlineUsers = offlineUsersRaw ? JSON.parse(offlineUsersRaw) : {};
      if (offlineUsers[u]?.access) {
        setHasOffline(true);
        setSavedUser(u);
      } else {
        setHasOffline(false);
        setSavedUser(null);
      }
    })();
  }, [username]);

  const handleLogin = async () => {
    if (loading) return; // evita duplo clique
    setErr(null);
    const u = username.trim();
    if (!u || !password) {
      setErr('Please fill in both fields.');
      return;
    }
    setLoading(true);
    try {
      const { ok, reason } = await doLogin(u, password);
      if (ok) {
        router.replace('/home');
      } else {
        const msg = reason || 'Login failed.';
        setErr(msg);
        Alert.alert('Login failed', msg);
      }
    } finally {
      // garante que o spinner pare mesmo com exceções/aborts
      setLoading(false);
    }
  };

  const handleOffline = async () => {
    const u = username.trim();
    const offlineUsersRaw = await AsyncStorage.getItem('offlineUsers');
    const offlineUsers = offlineUsersRaw ? JSON.parse(offlineUsersRaw) : {};
    if (offlineUsers[u]?.access) {
      await AsyncStorage.multiSet([
        ['access', offlineUsers[u].access],
        ['refresh', offlineUsers[u].refresh],
        ['username', u],
      ]);
      router.replace('/home');
    } else {
      Alert.alert('Offline sign-in', 'No offline session found for this username.');
    }
  };

  const runDiagnostics = async () => {
    const a = await pingCleartextProbe(); // testa HTTP claro no device
    const b = await pingHealth();         // testa /api/health/ no backend
    const base = String(http?.defaults?.baseURL || 'N/A');
    Alert.alert('Diagnostics', `${a}\n${b}\nBASE: ${base}`);
    console.log('DIAG', a, b, 'BASE', base);
  };

  const showLastError = async () => {
    const raw = await AsyncStorage.getItem('lastLoginErr');
    Alert.alert('Last login error', raw || '(empty)');
    console.log('lastLoginErr', raw);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
          <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
            <View style={styles.card}>
              {/* Brand */}
              <View style={styles.brandRow}>
                <View style={styles.brandIcon}>
                  <Ionicons name="checkmark-done" size={16} color={theme.black} />
                </View>
                <Text style={styles.brandText}>Taskfy</Text>
              </View>

              <Text style={styles.title}>Welcome back</Text>
              <Text style={styles.subtitle}>Sign in to access your dashboard</Text>

              {/* Diagnostics */}
              <View style={styles.diagRow}>
                <Pressable onPress={runDiagnostics} style={styles.diagBtn}>
                  <Text style={styles.diagTxt}>Run diagnostics</Text>
                </Pressable>
                <Pressable onPress={showLastError} style={styles.diagBtn}>
                  <Text style={styles.diagTxt}>Show last error</Text>
                </Pressable>
              </View>

              {/* Username */}
              <View style={[styles.inputRow, focus === 'username' && styles.inputRowFocused]}>
                <Ionicons name="person-outline" size={18} color={theme.sub} />
                <TextInput
                  style={styles.input}
                  placeholder="Username"
                  placeholderTextColor="#98A2B3"
                  value={username}
                  onChangeText={setUsername}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="next"
                  keyboardAppearance="light"
                  onFocus={() => setFocus('username')}
                  onBlur={() => setFocus(null)}
                />
              </View>

              {/* Password */}
              <View style={[styles.inputRow, focus === 'password' && styles.inputRowFocused]}>
                <Ionicons name="lock-closed-outline" size={18} color={theme.sub} />
                <TextInput
                  style={styles.input}
                  placeholder="Password"
                  placeholderTextColor="#98A2B3"
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={secure}
                  returnKeyType="go"
                  onSubmitEditing={handleLogin}
                  keyboardAppearance="light"
                  autoCapitalize="none"
                  onFocus={() => setFocus('password')}
                  onBlur={() => setFocus(null)}
                />
                <Pressable
                  onPress={() => setSecure((s) => !s)}
                  android_ripple={{ color: 'rgba(0,0,0,0.08)' }}
                  style={styles.eyeBtn}
                >
                  <Ionicons name={secure ? 'eye-off-outline' : 'eye-outline'} size={18} color={theme.sub} />
                </Pressable>
              </View>

              {/* Inline error */}
              {err ? <Text style={styles.error}>{err}</Text> : null}

              {/* Primary sign-in */}
              <Pressable
                onPress={handleLogin}
                disabled={loading}
                android_ripple={{ color: 'rgba(255,255,255,0.14)' }}
                style={({ pressed }) => [styles.button, (loading || pressed) && { opacity: 0.9 }]}
              >
                {loading ? (
                  <ActivityIndicator color={theme.blackText} />
                ) : (
                  <View style={styles.buttonContent}>
                    <Ionicons name="log-in-outline" size={18} color={theme.blackText} />
                    <Text style={styles.buttonText}>Sign In</Text>
                  </View>
                )}
              </Pressable>

              {/* Offline hint / action */}
              <View style={styles.offlineRow}>
                <View style={styles.offlineBadge}>
                  <Ionicons name="cloud-offline-outline" size={14} color={theme.text} />
                  <Text style={styles.offlineTxt}>
                    {hasOffline
                      ? savedUser
                        ? `Offline available for ${savedUser}`
                        : 'Offline session available'
                      : 'No offline session saved'}
                  </Text>
                </View>

                <Pressable
                  onPress={handleOffline}
                  android_ripple={{ color: 'rgba(0,0,0,0.08)' }}
                  disabled={!hasOffline}
                  style={[styles.outlineBtn, !hasOffline && { opacity: 0.5 }]}
                >
                  <Text style={styles.outlineBtnTxt}>Continue offline</Text>
                </Pressable>
              </View>

              <Text style={styles.footer}>© {new Date().getFullYear()} Taskfy</Text>
            </View>
          </ScrollView>
        </TouchableWithoutFeedback>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.bg },
  scroll: { flexGrow: 1, padding: 16, justifyContent: 'center', alignItems: 'center' },

  card: {
    backgroundColor: theme.surface,
    width: '100%',
    maxWidth: 420,
    borderRadius: 18,
    paddingVertical: 26,
    paddingHorizontal: 20,
    borderWidth: 1,
    borderColor: theme.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.06,
    shadowRadius: 16,
    elevation: 3,
  },

  brandRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  brandIcon: {
    width: 28, height: 28, borderRadius: 8,
    backgroundColor: theme.yellow, alignItems: 'center', justifyContent: 'center',
  },
  brandText: { marginLeft: 8, fontSize: 16, fontWeight: '900', color: theme.text, letterSpacing: 0.3 },

  title: { fontSize: 24, fontWeight: '900', color: theme.text, marginTop: 2 },
  subtitle: { fontSize: 13, color: theme.sub, marginTop: 4, marginBottom: 16, fontWeight: '700' },

  // Diagnostics
  diagRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 },
  diagBtn: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: theme.border },
  diagTxt: { fontWeight: '900', color: theme.text, fontSize: 12 },

  // Inputs
  inputRow: {
    width: '100%',
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface2,
    paddingHorizontal: 12,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
  },
  inputRowFocused: { borderColor: theme.black },
  input: { flex: 1, marginLeft: 10, paddingVertical: 10, fontSize: 15, color: theme.text },
  eyeBtn: { padding: 6, marginLeft: 6, borderRadius: 8 },

  error: { width: '100%', color: '#ef4444', fontWeight: '800', marginTop: 2, marginBottom: 6 },

  // Button
  button: {
    width: '100%',
    backgroundColor: theme.black,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  buttonContent: { flexDirection: 'row', alignItems: 'center' },
  buttonText: { color: theme.blackText, fontSize: 15, fontWeight: '900', letterSpacing: 0.2, marginLeft: 8 },

  // Offline row
  offlineRow: {
    width: '100%',
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
  },
  offlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.pill,
    borderWidth: 1,
    borderColor: theme.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    flexShrink: 1,
    minWidth: 0,
    marginRight: 8,
    maxWidth: '100%',
  },
  offlineTxt: { fontSize: 12, fontWeight: '900', color: theme.text, marginLeft: 6, flexShrink: 1 },
  outlineBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: theme.text, alignSelf: 'flex-end', marginTop: 8 },
  outlineBtnTxt: { color: theme.text, fontSize: 12, fontWeight: '900', letterSpacing: 0.2 },

  footer: { textAlign: 'center', marginTop: 16, fontSize: 12, color: theme.sub, fontWeight: '700' },
});
