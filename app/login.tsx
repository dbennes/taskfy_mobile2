import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import { useRouter } from 'expo-router';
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
import { API_URLS } from '../config/config.js';

const API_URL = API_URLS.token;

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

// Online + offline fallback login
async function login(username: string, password: string): Promise<{ ok: boolean; reason?: string }> {
  const u = username.trim();
  try {
    const res = await axios.post(API_URL, { username: u, password });
    const data = res.data as { access: string; refresh: string };
    await AsyncStorage.setItem('access', data.access);
    await AsyncStorage.setItem('refresh', data.refresh);
    await AsyncStorage.setItem('username', u);
    return { ok: true };
  } catch (e: any) {
    const savedAccess = await AsyncStorage.getItem('access');
    const savedUser = (await AsyncStorage.getItem('username')) || '';
    if (savedAccess && savedUser === u) return { ok: true };
    if (e?.response?.status === 401) return { ok: false, reason: 'Invalid credentials.' };
    return { ok: false, reason: 'Network unavailable or server error.' };
  }
}

export default function LoginScreen() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [secure, setSecure] = useState(true);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // focus states for nicer borders
  const [focus, setFocus] = useState<'username' | 'password' | null>(null);

  // Offline availability
  const [savedUser, setSavedUser] = useState<string | null>(null);
  const [hasOffline, setHasOffline] = useState(false);

  useEffect(() => {
    (async () => {
      const sa = await AsyncStorage.getItem('access');
      const su = await AsyncStorage.getItem('username');
      setSavedUser(su);
      setHasOffline(!!sa && !!su);
    })();
  }, []);

  const handleLogin = async () => {
    setErr(null);
    const u = username.trim();
    if (!u || !password) {
      setErr('Please fill in both fields.');
      return;
    }
    setLoading(true);
    const { ok, reason } = await login(u, password);
    setLoading(false);
    if (ok) router.replace('/home');
    else {
      setErr(reason || 'Login failed.');
      Alert.alert('Login failed', reason || 'Invalid username/password or no saved offline data.');
    }
  };

  const handleOffline = async () => {
    const sa = await AsyncStorage.getItem('access');
    const su = (await AsyncStorage.getItem('username')) || '';
    if (sa && su && su === username.trim()) {
      router.replace('/home');
    } else if (sa && su) {
      Alert.alert('Offline sign-in', `Saved offline session is for: ${su}. Enter that username to continue offline.`);
    } else {
      Alert.alert('Offline sign-in', 'No saved session found on this device.');
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
          <ScrollView
            contentContainerStyle={styles.scroll}
            keyboardShouldPersistTaps="handled"
          >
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

              {/* Username (row layout, no absolute) */}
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
                <Pressable onPress={() => setSecure(s => !s)} android_ripple={{ color: 'rgba(0,0,0,0.08)' }} style={styles.eyeBtn}>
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
                style={({ pressed }) => [
                  styles.button,
                  (loading || pressed) && { opacity: 0.9 },
                ]}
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
                  style={[
                    styles.outlineBtn,
                    !hasOffline && { opacity: 0.5 },
                  ]}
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
  safe: {
    flex: 1,
    backgroundColor: theme.bg,
  },
  scroll: {
    flexGrow: 1,
    padding: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },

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

  // Stable input row (no absolute positioning, no gap)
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
  inputRowFocused: {
    borderColor: theme.black,
  },
  input: {
    flex: 1,
    marginLeft: 10,
    paddingVertical: 10,
    fontSize: 15,
    color: theme.text,
  },
  eyeBtn: {
    padding: 6,
    marginLeft: 6,
    borderRadius: 8,
  },

  error: { width: '100%', color: '#ef4444', fontWeight: '800', marginTop: 2, marginBottom: 6 },

  button: {
    width: '100%',
    backgroundColor: theme.black,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  buttonContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  buttonText: { color: theme.blackText, fontSize: 15, fontWeight: '900', letterSpacing: 0.2, marginLeft: 8 },

  // No gap usage here; use margins
  offlineRow: {
  width: '100%',
  marginTop: 12,
  flexDirection: 'row',
  alignItems: 'flex-start',     // top-align so wrap looks clean
  justifyContent: 'space-between',
  flexWrap: 'wrap',             // <-- allow wrapping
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
  // NEW:
  flexShrink: 1,                // let the chip shrink instead of pushing out
  minWidth: 0,                  // required so text can actually shrink
  marginRight: 8,               // spacing from the button when on same line
  maxWidth: '100%',             // never exceed card width
},

offlineTxt: {
  fontSize: 12,
  fontWeight: '900',
  color: theme.text,
  marginLeft: 6,
  // NEW:
  flexShrink: 1,                // allow text to shrink
},

outlineBtn: {
  paddingHorizontal: 12,
  paddingVertical: 8,
  borderRadius: 999,
  borderWidth: 1,
  borderColor: theme.text,
  // NEW:
  alignSelf: 'flex-end',        // when wrapped, keep it aligned to the right
  marginTop: 8,                 // small gap if it drops to a new line
},
  outlineBtnTxt: { color: theme.text, fontSize: 12, fontWeight: '900', letterSpacing: 0.2 },

  footer: { textAlign: 'center', marginTop: 16, fontSize: 12, color: theme.sub, fontWeight: '700' },
});
