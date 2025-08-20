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
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { fetchJobcards } from '../services/api';

type Variant = 'light' | 'inverted';

export default function HomeScreen() {
  const router = useRouter();
  const { height } = useWindowDimensions();
  const [jobcards, setJobcards] = useState<any[]>([]);

  useEffect(() => {
    (async () => {
      const data = await fetchJobcards();
      setJobcards(data);
    })();
  }, []);

  // 80% light, black accents
  const theme = {
    bg: '#F7F8FA',
    surface: '#FFFFFF',
    surface2: '#F1F3F6',
    border: '#E5E7EB',
    text: '#0E1111',
    sub: '#475569',
    black: '#000000',               // primary accent (black)
    blackText: '#FFFFFF',
    pillLight: '#EEF1F6',
    rippleDark: 'rgba(0,0,0,0.08)',
    rippleLight: 'rgba(255,255,255,0.12)',
    accentYellow: '#ff9901e5',        // added yellow accent
  };

  type AllowedRoutes = '/jobcards' | '/home' | '/warehouse'  | '/offshore_field' | '/report_constraints' | '/jobcard_appropriation';

  const modules: Array<{
    key: string; title: string; subtitle: string; icon: keyof typeof Ionicons.glyphMap;
    route: AllowedRoutes; variant: Variant;
  }> = [
    { key: 'offshore', title: 'Offshore Field Check', subtitle: 'Field jobcard validation', icon: 'checkmark-done-outline', route: '/offshore_field', variant: 'light' },
    { key: 'jobcards', title: 'Jobcards Progress', subtitle: 'Advance and track tasks', icon: 'document-text-outline', route: '/jobcards', variant: 'inverted' },
    { key: 'hh',       title: 'HH Appropriation',  subtitle: 'Register working hours',  icon: 'time-outline',          route: '/jobcard_appropriation',     variant: 'light'    },
    { key: 'warehouse',title: 'Warehouse',         subtitle: 'Check inventory status',  icon: 'cube-outline',          route: '/warehouse',variant: 'light'    },
    { key: 'constraints', title: 'Report Constraints', subtitle: 'Register impediments', icon: 'warning-outline', route: '/report_constraints', variant: 'light' },
  ];

  // Calcule os totais reais conforme os status
  const openCount      = jobcards.filter(jc => jc.jobcard_status === 'NOT CHECKED').length;
  const pendingCount   = jobcards.filter(jc => jc.jobcard_status === 'PRELIMINARY JOBCARD CHECKED').length;
  const planningCount  = jobcards.filter(jc => jc.jobcard_status === 'PLANNING JOBCARD CHECKED').length;
  const offshoreCount  = jobcards.filter(jc => jc.jobcard_status === 'OFFSHORE FIELD JOBCARD CHECKED').length;
  const approvedCount  = jobcards.filter(jc => jc.jobcard_status === 'APPROVED TO EXECUTE').length;
  const finalizedCount = jobcards.filter(jc => jc.jobcard_status === 'JOBCARD FINALIZED').length;

  // Stats com dados reais
  const stats = [
    { key: 'open',      label: 'Not Checked',         value: String(openCount),      icon: 'briefcase-outline' as const },
    { key: 'pending',   label: 'Preliminary Checked', value: String(pendingCount),   icon: 'git-pull-request-outline' as const },
    { key: 'planning',  label: 'Planning Checked',    value: String(planningCount),  icon: 'calendar-outline' as const },
    { key: 'offshore',  label: 'Offshore Checked',    value: String(offshoreCount),  icon: 'checkmark-done-outline' as const },
    { key: 'approved',  label: 'To Execute',          value: String(approvedCount),  icon: 'play-outline' as const },
    { key: 'finalized', label: 'Finalized',           value: String(finalizedCount), icon: 'checkmark-circle-outline' as const },
  ];

  const actions = [
    { key: 'new',     label: 'New Jobcard', icon: 'add-outline' as const,      kind: 'black' as const, onPress: () => router.push('/home') },
    { key: 'reports', label: 'Reports',     icon: 'bar-chart-outline' as const, kind: 'light' as const, onPress: () => router.push('/home') },
    { key: 'sync',    label: 'Sync',        icon: 'sync-outline' as const,      kind: 'light' as const, onPress: () => router.push('/home') },
  ];

  const statsRow1 = stats.slice(0, 3);
  const statsRow2 = stats.slice(3, 6);

  const header = useMemo(() => {
    return (
      <View style={{ paddingHorizontal: 18, paddingTop: 8 }}>
        {/* Top bar */}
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

        {/* Action pills */}
        <View style={styles.chipsRow}>
          {actions.map(a => {
            const isBlack = a.kind === 'black';
            return (
              <Pressable
                key={a.key}
                onPress={a.onPress}
                android_ripple={{ color: isBlack ? theme.rippleLight : theme.rippleDark }}
                style={({ pressed }) => [
                  styles.chip,
                  isBlack
                    ? { backgroundColor: theme.black }
                    : { backgroundColor: theme.pillLight, borderColor: theme.border, borderWidth: 1 },
                  { transform: [{ scale: pressed ? 0.98 : 1 }] },
                ]}
              >
                <Ionicons name={a.icon} size={14} color={isBlack ? theme.blackText : theme.text} />
                <Text style={[styles.chipText, { color: isBlack ? theme.blackText : theme.text }]}>{a.label}</Text>
              </Pressable>
            );
          })}
        </View>

        {/* Stats em duas linhas */}
        <View style={styles.statsGrid}>
          <View style={styles.statsRow}>
            {statsRow1.map(s => (
              <View
                key={s.key}
                style={[
                  styles.statCard,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <View style={[styles.statIcon, { backgroundColor: theme.surface2, borderColor: theme.border }]}>
                  <Ionicons name={s.icon} size={16} color={theme.black} />
                </View>
                <Text style={[styles.statValue, { color: theme.text }]}>{s.value}</Text>
                <Text style={[styles.statLabel, { color: theme.sub }]} numberOfLines={1}>{s.label}</Text>
              </View>
            ))}
          </View>
          <View style={styles.statsRow}>
            {statsRow2.map(s => (
              <View
                key={s.key}
                style={[
                  styles.statCard,
                  { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <View style={[styles.statIcon, { backgroundColor: theme.surface2, borderColor: theme.border }]}>
                  <Ionicons name={s.icon} size={16} color={theme.black} />
                </View>
                <Text style={[styles.statValue, { color: theme.text }]}>{s.value}</Text>
                <Text style={[styles.statLabel, { color: theme.sub }]} numberOfLines={1}>{s.label}</Text>
              </View>
            ))}
          </View>
        </View>

        <Text style={[styles.sectionTitle, { color: theme.sub }]}>Modules</Text>
      </View>
    );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openCount, pendingCount, planningCount, offshoreCount, approvedCount, finalizedCount]);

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
                <Text
                  style={[
                    styles.rowTitle,
                    { color: inverted ? theme.blackText : theme.text },
                  ]}
                  numberOfLines={1}
                >
                  {item.title}
                </Text>
                <Text
                  style={[
                    styles.rowSub,
                    { color: inverted ? 'rgba(255,255,255,0.8)' : theme.sub },
                  ]}
                  numberOfLines={1}
                >
                  {item.subtitle}
                </Text>
              </View>

              <Ionicons
                name="chevron-forward"
                size={18}
                color={inverted ? 'rgba(255,255,255,0.85)' : theme.sub}
              />
            </Pressable>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },

  // Top
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  avatar: {
    width: 32, height: 32, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1,
  },
  header: { fontSize: 30, fontWeight: '900', letterSpacing: -0.2 },
  subHeader: { marginTop: 6, fontSize: 14, fontWeight: '600' },

  // Chips
  chipsRow: { flexDirection: 'row', gap: 8, marginTop: 14, flexWrap: 'wrap' },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999,
  },
  chipText: { fontSize: 13, fontWeight: '800', letterSpacing: 0.2 },

  // Stats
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

  // Rows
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

  // Section / Footer
  sectionTitle: { marginTop: 18, marginBottom: 6, fontSize: 12, fontWeight: '900', letterSpacing: 0.8, textTransform: 'uppercase' },
  footerCard: { borderRadius: 16, borderWidth: 1, padding: 14 },
  footerTitle: { fontSize: 16, fontWeight: '900', letterSpacing: 0.2 },
  footerSub: { fontSize: 12, fontWeight: '700', marginTop: 2 },
});
