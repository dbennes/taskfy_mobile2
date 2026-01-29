import React, { useEffect, useMemo, useState } from 'react';
import {
  SafeAreaView,
  StatusBar,
  FlatList,
  View,
  Text,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { fetchJobcards, getValidAccessToken } from '../services/api';

// ✅ cache leve (stats) + lista grande em arquivo
import { readJobcardsStats, writeJobcardsCache, JobcardsStats } from '../utils/fsCache';

type Variant = 'light' | 'inverted';

type RawStatus =
  | 'NOT CHECKED'
  | 'PRELIMINARY JOBCARD CHECKED'
  | 'DED JOBCARD CHECKED'
  | 'AFC JOBCARD CHECKED'
  | 'PLANNING JOBCARD CHECKED'
  | 'OFFSHORE FIELD JOBCARD CHECKED'
  | 'RELEASED FOR EXECUTION'
  | 'JOBCARD FINALIZED'
  | 'CANCELED';

function normalizeStatus(input?: string): RawStatus {
  const s = (input || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[.]+$/g, '')
    .toUpperCase();

  const map: Record<string, RawStatus> = {
    '': 'NOT CHECKED',
    'NO CHECKED': 'NOT CHECKED',
    'NOT CHECKED': 'NOT CHECKED',
    'OPEN': 'NOT CHECKED',

    'PRELIMINARY JOBCARD CHECKED': 'PRELIMINARY JOBCARD CHECKED',
    'PRELIMINARY CHECKED': 'PRELIMINARY JOBCARD CHECKED',

    'DED JOBCARD CHECKED': 'DED JOBCARD CHECKED',
    'DED CHECKED': 'DED JOBCARD CHECKED',

    'AFC JOBCARD CHECKED': 'AFC JOBCARD CHECKED',
    'AFC CHECKED': 'AFC JOBCARD CHECKED',

    'PLANNING JOBCARD CHECKED': 'PLANNING JOBCARD CHECKED',
    'PLANNING CHECKED': 'PLANNING JOBCARD CHECKED',

    'OFFSHORE FIELD JOBCARD CHECKED': 'OFFSHORE FIELD JOBCARD CHECKED',
    'OFFSHORE CHECKED': 'OFFSHORE FIELD JOBCARD CHECKED',

    'RELEASED FOR EXECUTION': 'RELEASED FOR EXECUTION',
    'RELEASED FOR EXECUTE': 'RELEASED FOR EXECUTION',
    'APPROVED TO EXECUTE': 'RELEASED FOR EXECUTION',
    'APPROVED FOR EXECUTION': 'RELEASED FOR EXECUTION',

    'JOBCARD FINALIZED': 'JOBCARD FINALIZED',
    'JOB CARD FINALIZED': 'JOBCARD FINALIZED',
    'FINALIZED': 'JOBCARD FINALIZED',
    'COMPLETED': 'JOBCARD FINALIZED',
    'FINISHED': 'JOBCARD FINALIZED',
    'DONE': 'JOBCARD FINALIZED',

    'CANCELED': 'CANCELED',
    'CANCELLED': 'CANCELED',
  };

  return map[s] || 'NOT CHECKED';
}

// Paginação DRF: {count,next,results}
async function fetchAllJobcardsSmart(): Promise<any[]> {
  const first = (await fetchJobcards()) as any;

  if (Array.isArray(first)) return first;

  let all: any[] = Array.isArray(first?.results) ? [...first.results] : [];
  let next: string | null = first?.next || null;

  const access = await getValidAccessToken();
  const headers = access ? { Authorization: `Bearer ${access}` } : {};

  while (next) {
    try {
      const res = await fetch(next, { headers });
      if (!res.ok) break;
      const page = await res.json().catch(() => null);
      if (Array.isArray(page?.results)) all.push(...page.results);
      next = page?.next || null;
    } catch {
      break;
    }
  }

  const table = (console as any).table;
  if (typeof table === 'function') {
    console.log('[JC] count:', first?.count, 'acc:', all.length);
  } else {
    console.log('[JC] total:', all.length);
  }

  return all;
}

function computeStatsFromList(list: any[]): JobcardsStats {
  let open = 0,
    preliminary = 0,
    ded = 0,
    afc = 0,
    planning = 0,
    offshore = 0,
    released = 0,
    finalized = 0,
    canceled = 0;

  for (const jc of list || []) {
    const st = normalizeStatus(jc?.jobcard_status);
    if (st === 'NOT CHECKED') open++;
    else if (st === 'PRELIMINARY JOBCARD CHECKED') preliminary++;
    else if (st === 'DED JOBCARD CHECKED') ded++;
    else if (st === 'AFC JOBCARD CHECKED') afc++;
    else if (st === 'PLANNING JOBCARD CHECKED') planning++;
    else if (st === 'OFFSHORE FIELD JOBCARD CHECKED') offshore++;
    else if (st === 'RELEASED FOR EXECUTION') released++;
    else if (st === 'JOBCARD FINALIZED') finalized++;
    else if (st === 'CANCELED') canceled++;
  }

  return {
    total: (list || []).length, // total geral (inclui canceladas)
    open,
    preliminary,
    ded,
    afc,
    planning,
    offshore,
    released,
    finalized,
    canceled,
    updatedAt: Date.now(),
  };
}

export default function HomeScreen() {
  const router = useRouter();
  const { height } = useWindowDimensions();

  const [statsSnap, setStatsSnap] = useState<JobcardsStats>({
    total: 0,
    open: 0,
    preliminary: 0,
    ded: 0,
    afc: 0,
    planning: 0,
    offshore: 0,
    released: 0,
    finalized: 0,
    canceled: 0,
    updatedAt: 0,
  });

  // ✅ controla loading/sync (para mostrar animação)
  const [isSyncing, setIsSyncing] = useState(false);
  const [bootLoading, setBootLoading] = useState(true);

  const theme = {
    bg: '#F7F8FA',
    surface: '#FFFFFF',
    surface2: '#F1F3F6',
    border: '#E5E7EB',
    text: '#0E1111',
    sub: '#475569',
    black: '#000000',
    blackText: '#FFFFFF',
    pillLight: '#EEF1F6',
    rippleDark: 'rgba(0,0,0,0.08)',
    rippleLight: 'rgba(255,255,255,0.12)',
    accentYellow: '#ff9901e5',
  };

  type AllowedRoutes =
    | '/jobcards'
    | '/home'
    | '/warehouse'
    | '/offshore_field'
    | '/report_constraints'
    | '/jobcard_appropriation';

  const modules: Array<{
    key: string;
    title: string;
    subtitle: string;
    icon: keyof typeof Ionicons.glyphMap;
    route: AllowedRoutes;
    variant: Variant;
  }> = [
    { key: 'offshore', title: 'Offshore Field Check', subtitle: 'Field jobcard validation', icon: 'checkmark-done-outline', route: '/offshore_field', variant: 'light' },
    { key: 'jobcards', title: 'Jobcards Progress', subtitle: 'Advance and track tasks', icon: 'document-text-outline', route: '/jobcards', variant: 'inverted' },
    { key: 'hh', title: 'HH Appropriation', subtitle: 'Register working hours', icon: 'time-outline', route: '/jobcard_appropriation', variant: 'light' },
    { key: 'warehouse', title: 'Warehouse', subtitle: 'Check inventory status', icon: 'cube-outline', route: '/warehouse', variant: 'light' },
    { key: 'constraints', title: 'Report Constraints', subtitle: 'Register impediments', icon: 'warning-outline', route: '/report_constraints', variant: 'light' },
  ];

  useEffect(() => {
    let alive = true;

    (async () => {
      // 1) stats do cache (instantâneo)
      const cachedStats = await readJobcardsStats();
      if (alive) {
        setStatsSnap(cachedStats);
        setBootLoading(false);
      }

      // 2) tenta online em background (mostra syncing)
      setIsSyncing(true);
      try {
        const all = await fetchAllJobcardsSmart();
        if (!alive) return;

        await writeJobcardsCache(all);
        setStatsSnap(computeStatsFromList(all));
      } catch {
        // mantém cache
      } finally {
        if (alive) setIsSyncing(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, []);

  const handleUpdate = async () => {
    if (isSyncing) return;
    setIsSyncing(true);
    try {
      const all = await fetchAllJobcardsSmart();
      await writeJobcardsCache(all);
      setStatsSnap(computeStatsFromList(all));
    } catch (error) {
      console.log('Erro ao atualizar jobcards:', error);
    } finally {
      setIsSyncing(false);
    }
  };

  // ✅ Total ATIVO = total geral - canceladas
  const counts = useMemo(() => {
    const totalAll = statsSnap.total;
    const canceled = statsSnap.canceled;
    const totalActive = Math.max(0, totalAll - canceled);

    return {
      totalAll,
      totalActive, // ✅ usado nos cards (SEM canceladas)
      canceled,    // ✅ só no chip “Jobcards Canceled”

      open: statsSnap.open,
      preliminary: statsSnap.preliminary,
      ded: statsSnap.ded,
      afc: statsSnap.afc,
      released: statsSnap.released,
      finalized: statsSnap.finalized,
    };
  }, [statsSnap]);

  // ✅ valor amigável quando está carregando (mantém " / " para seu split)
  const valueStr = (v: number) => {
    if (counts.totalActive > 0) return `${v} / ${counts.totalActive}`;
    if (bootLoading || isSyncing) return `... / ...`;
    return `0 / 0`;
  };

  const actions = [
    { key: 'new', label: 'New Jobcard', icon: 'add-outline' as const, kind: 'black' as const, onPress: () => router.push('/home') },
    { key: 'reports', label: 'Reports', icon: 'bar-chart-outline' as const, kind: 'light' as const, onPress: () => router.push('/home') },
    {
      key: 'sync',
      label: isSyncing ? 'Updating...' : 'Update',
      icon: isSyncing ? ('sync-outline' as const) : ('refresh-outline' as const),
      kind: 'light' as const,
      onPress: () => handleUpdate(),
    },
  ];

  // ✅ 6 CARDS com os NOVOS STATUS (denominador = totalActive)
  const stats = [
    { key: 'open', label: 'Not Checked', value: valueStr(counts.open), icon: 'briefcase-outline' as const },
    { key: 'preliminary', label: 'Preliminary Checked', value: valueStr(counts.preliminary), icon: 'git-pull-request-outline' as const },
    { key: 'ded', label: 'DED Checked', value: valueStr(counts.ded), icon: 'construct-outline' as const },

    { key: 'afc', label: 'AFC Checked', value: valueStr(counts.afc), icon: 'shield-checkmark-outline' as const },
    { key: 'released', label: 'Released for Execution', value: valueStr(counts.released), icon: 'play-outline' as const },
    { key: 'finalized', label: 'Jobcard Finalized', value: valueStr(counts.finalized), icon: 'checkmark-circle-outline' as const },
  ];

  const statsRow1 = stats.slice(0, 3);
  const statsRow2 = stats.slice(3, 6);

  const header = useMemo(() => {
    return (
      <View style={{ paddingHorizontal: 18, paddingTop: 8 }}>
        <View style={styles.topBar}>
          <Text style={[styles.header, { color: theme.text }]}>Welcome</Text>
          <Pressable
            onPress={() => router.push('/home')}
            android_ripple={{ color: theme.rippleDark, borderless: true }}
            style={[styles.avatar, { borderColor: theme.border, backgroundColor: theme.surface }]}
            accessibilityRole="button"
            accessibilityLabel="Profile"
          >
            <Ionicons name="person-outline" size={18} color={theme.text} />
          </Pressable>
        </View>

        <Text style={[styles.subHeader, { color: theme.sub }]}>Choose a module to start</Text>

        <View style={styles.chipsRow}>
          {actions.map(a => {
            const isBlack = a.kind === 'black';
            const disabled = a.key === 'sync' && isSyncing;

            return (
              <Pressable
                key={a.key}
                onPress={disabled ? undefined : a.onPress}
                android_ripple={{ color: isBlack ? theme.rippleLight : theme.rippleDark }}
                style={({ pressed }) => [
                  styles.chip,
                  isBlack
                    ? { backgroundColor: theme.black }
                    : { backgroundColor: theme.pillLight, borderColor: theme.border, borderWidth: 1 },
                  { opacity: disabled ? 0.75 : 1 },
                  { transform: [{ scale: pressed ? 0.98 : 1 }] },
                ]}
              >
                {a.key === 'sync' && isSyncing ? (
                  <ActivityIndicator size="small" color={theme.text} />
                ) : (
                  <Ionicons name={a.icon} size={14} color={isBlack ? theme.blackText : theme.text} />
                )}
                <Text style={[styles.chipText, { color: isBlack ? theme.blackText : theme.text }]}>{a.label}</Text>
              </Pressable>
            );
          })}

          {isSyncing && (
            <View
              style={[
                styles.chip,
                { backgroundColor: theme.pillLight, borderColor: theme.border, borderWidth: 1 },
              ]}
            >
              <ActivityIndicator size="small" color={theme.text} />
              <Text style={[styles.chipText, { color: theme.text }]}>Syncing data</Text>
            </View>
          )}

          {/* ✅ Canceladas aparecem SOMENTE aqui */}
          <View style={{
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: theme.black,
            borderRadius: 999,
            paddingHorizontal: 14,
            paddingVertical: 8,
            marginLeft: 4,
          }}>
            <Ionicons name="close-circle-outline" size={14} color={theme.blackText} />
            <Text style={[styles.chipText, { color: theme.blackText, marginLeft: 6 }]}>
              Jobcards Canceled
            </Text>
            <View style={{
              marginLeft: 8,
              backgroundColor: theme.surface,
              borderRadius: 999,
              paddingHorizontal: 7,
              paddingVertical: 2,
              minWidth: 28,
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <Text style={{ color: theme.black, fontWeight: 'bold', fontSize: 12 }}>
                {counts.canceled}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.statsGrid}>
          <View style={styles.statsRow}>
            {statsRow1.map(s => (
              <View key={s.key} style={[styles.statCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={[styles.statIcon, { backgroundColor: theme.surface2, borderColor: theme.border }]}>
                  <Ionicons name={s.icon} size={16} color={theme.black} />
                </View>
                <Text style={[styles.statValue, { color: theme.text }]}>
                  {s.value.split(' / ')[0]}
                  <Text style={{ color: theme.sub, fontSize: 13, fontWeight: '700' }}>
                    {' / ' + s.value.split(' / ')[1]}
                  </Text>
                </Text>
                <Text style={[styles.statLabel, { color: theme.sub }]} numberOfLines={1}>{s.label}</Text>
              </View>
            ))}
          </View>

          <View style={styles.statsRow}>
            {statsRow2.map(s => (
              <View key={s.key} style={[styles.statCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={[styles.statIcon, { backgroundColor: theme.surface2, borderColor: theme.border }]}>
                  <Ionicons name={s.icon} size={16} color={theme.black} />
                </View>
                <Text style={[styles.statValue, { color: theme.text }]}>
                  {s.value.split(' / ')[0]}
                  <Text style={{ color: theme.sub, fontSize: 13, fontWeight: '700' }}>
                    {' / ' + s.value.split(' / ')[1]}
                  </Text>
                </Text>
                <Text style={[styles.statLabel, { color: theme.sub }]} numberOfLines={1}>{s.label}</Text>
              </View>
            ))}
          </View>
        </View>

        <Text style={[styles.sectionTitle, { color: theme.sub }]}>Modules</Text>
      </View>
    );
  }, [counts, theme, isSyncing, bootLoading]);

  const footer = (
    <View style={{ paddingHorizontal: 18, paddingVertical: 18 }}>
      <View style={[styles.footerCard, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Text style={[styles.footerTitle, { color: theme.text }]}>Taskfy</Text>
        <Text style={[styles.footerSub, { color: theme.sub }]}>v1.0 • Reliable planning, simple execution</Text>
      </View>
    </View>
  );

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: theme.bg }]}>
      <StatusBar barStyle="dark-content" />
      <FlatList
        ListHeaderComponent={header}
        ListFooterComponent={footer}
        data={modules}
        keyExtractor={(item) => item.key}
        contentContainerStyle={{ paddingBottom: Math.max(0, 0.08 * height) }}
        renderItem={({ item }) => {
          const inverted = item.variant === 'inverted';
          const isConstraints = item.key === 'constraints';
          return (
            <Pressable
              onPress={() => router.push(item.route as const)}
              android_ripple={{ color: inverted ? theme.rippleLight : theme.rippleDark }}
              style={({ pressed }) => [
                styles.rowCard,
                inverted
                  ? { backgroundColor: theme.black, borderColor: theme.black }
                  : { backgroundColor: theme.surface, borderColor: theme.border },
                { transform: [{ scale: pressed ? 0.995 : 1 }] },
              ]}
              accessibilityRole="button"
              accessibilityLabel={item.title}
            >
              <View
                style={[
                  styles.iconWrap,
                  inverted
                    ? { backgroundColor: 'rgba(255,255,255,0.08)', borderColor: 'rgba(255,255,255,0.14)' }
                    : { backgroundColor: theme.surface2, borderColor: theme.border },
                ]}
              >
                <Ionicons
                  name={item.icon}
                  size={20}
                  color={isConstraints ? theme.accentYellow : (inverted ? theme.blackText : theme.black)}
                />
              </View>

              <View style={styles.rowTextWrap}>
                <Text style={[styles.rowTitle, { color: inverted ? theme.blackText : theme.text }]} numberOfLines={1}>
                  {item.title}
                </Text>
                <Text style={[styles.rowSub, { color: inverted ? 'rgba(255,255,255,0.8)' : theme.sub }]} numberOfLines={1}>
                  {item.subtitle}
                </Text>
              </View>

              <Ionicons name="chevron-forward" size={18} color={inverted ? 'rgba(255,255,255,0.85)' : theme.sub} />
            </Pressable>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },

  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  avatar: {
    width: 32, height: 32, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1,
  },
  header: { fontSize: 30, fontWeight: '900', letterSpacing: -0.2 },
  subHeader: { marginTop: 6, fontSize: 14, fontWeight: '600' },

  chipsRow: { flexDirection: 'row', gap: 8, marginTop: 14, flexWrap: 'wrap' },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999,
  },
  chipText: { fontSize: 13, fontWeight: '800', letterSpacing: 0.2 },

  statsGrid: { marginTop: 14 },
  statsRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  statCard: {
    flex: 1, borderRadius: 14, borderWidth: 1,
    paddingVertical: 12, paddingHorizontal: 12,
  },
  statIcon: {
    width: 28, height: 28, borderRadius: 8, borderWidth: 1,
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 8,
  },
  statValue: { fontSize: 18, fontWeight: '900', marginBottom: 2, letterSpacing: 0.2 },
  statLabel: { fontSize: 12, fontWeight: '700', letterSpacing: 0.2 },

  rowCard: {
    marginHorizontal: 18,
    marginTop: 10,
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconWrap: {
    width: 44, height: 44, borderRadius: 12,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1,
  },
  rowTextWrap: { flex: 1 },
  rowTitle: { fontSize: 17, fontWeight: '900', letterSpacing: 0.2 },
  rowSub: { fontSize: 13, fontWeight: '700', marginTop: 2 },

  sectionTitle: { marginTop: 18, marginBottom: 6, fontSize: 12, fontWeight: '900', letterSpacing: 0.8, textTransform: 'uppercase' },
  footerCard: { borderRadius: 16, borderWidth: 1, padding: 14 },
  footerTitle: { fontSize: 16, fontWeight: '900', letterSpacing: 0.2 },
  footerSub: { fontSize: 12, fontWeight: '700', marginTop: 2 },
});
