import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  DeviceEventEmitter,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { fetchJobcards } from '../services/api';
import { syncJobcardPDFs, listLocalPDFs } from '../utils/pdfManager';

type StatusType =
  | 'PRELIMINARY JOBCARD CHECKED'
  | 'PLANNING JOBCARD CHECKED'
  | 'COMPLETED'
  | 'OFFSHORE FIELD JOBCARD CHECKED';

type Variant = 'light' | 'inverted';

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
  accentYellow: '#FFD600',
  accentYellowBg: 'rgba(255,214,0,0.16)',
};

const STATUS_CARDS: Array<{
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  status: StatusType;
  variant: Variant;
}> = [
  { label: 'Planning', icon: 'calendar-outline', status: 'PLANNING JOBCARD CHECKED', variant: 'light' },
  { label: 'Offshore Checked', icon: 'checkmark-done-outline', status: 'OFFSHORE FIELD JOBCARD CHECKED', variant: 'inverted' }, // <- variant 'inverted' para preto
];

export default function JobcardsScreen() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [jobcards, setJobcards] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusType>('PLANNING JOBCARD CHECKED');

  // NEW: local PDF tracking + banner
  const [localPdfCount, setLocalPdfCount] = useState<number>(0);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const bannerTimer = useRef<number | null>(null);

  // helper to read count from listLocalPDFs() no matter the return shape
  const extractCount = (val: any): number => {
    if (Array.isArray(val)) return val.length;
    if (val && typeof val === 'object') {
      // try common shapes
      if (typeof (val as any).length === 'number') return (val as any).length;
      if (typeof (val as any).count === 'number') return (val as any).count;
    }
    return 0;
  };

  const refreshLocalPdfCount = useCallback(async () => {
    try {
      const res = await listLocalPDFs();
      setLocalPdfCount(extractCount(res));
    } catch {
      // ignore silently
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      (async () => {
        setLoading(true);
        try {
          const data = await fetchJobcards();
          if (active) setJobcards(data);
          await refreshLocalPdfCount();
        } finally {
          if (active) setLoading(false);
        }
      })();
      return () => {
        active = false;
        if (bannerTimer.current) {
          clearTimeout(bannerTimer.current);
          bannerTimer.current = null;
        }
      };
    }, [refreshLocalPdfCount])
  );

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('jobcardUpdated', ({ id, status }) => {
      setJobcards(prev =>
        prev.map((jc: any) =>
          jc.job_card_number === id || jc.id === id || jc.pk === id
            ? { ...jc, jobcard_status: status }
            : jc
        )
      );
    });
    return () => sub.remove();
  }, []);

  const filteredJobcards = useMemo(() => {
    return jobcards.filter(item => {
      const status = item.jobcard_status?.toUpperCase() ?? '';
      const matchesStatus = status === statusFilter;
      const q = search.trim().toLowerCase();
      const matchesSearch =
        !q ||
        item.job_card_number?.toLowerCase().includes(q) ||
        item.discipline_code?.toLowerCase().includes(q);
      return matchesStatus && matchesSearch;
    });
  }, [jobcards, search, statusFilter]);

  // DOWNLOAD PDFs
  const handleDownloadPdfs = async () => {
    setSyncing(true);
    try {
      await syncJobcardPDFs();
      const res = await listLocalPDFs();
      const count = extractCount(res);
      setLocalPdfCount(count);
      setLastSyncAt(new Date().toLocaleString());
      setBanner(`Downloaded PDFs • Total stored: ${count}`);
      if (bannerTimer.current) clearTimeout(bannerTimer.current);
      bannerTimer.current = setTimeout(() => setBanner(null), 2500);
    } finally {
      setSyncing(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={theme.black} />
      </View>
    );
  }

  const renderItem = ({ item }: { item: any }) => {
    const status = (item.jobcard_status || '').toUpperCase();
    const isCompleted = status === 'COMPLETED';
    const isPlanning = status === 'PLANNING JOBCARD CHECKED';
    const isPreliminary = status === 'PRELIMINARY JOBCARD CHECKED';

    return (
      <Pressable
        onPress={async () => {
          await syncJobcardPDFs();
          await refreshLocalPdfCount();
          router.push({ pathname: '/offshore_jobcard_check', params: { jobcard: JSON.stringify(item) } });
        }}
        android_ripple={{ color: theme.rippleDark }}
        style={({ pressed }) => [styles.rowCard, { transform: [{ scale: pressed ? 0.995 : 1 }] }]}
        accessibilityRole="button"
        accessibilityLabel={`Open ${item.job_card_number || 'jobcard'}`}
      >
        <View style={[styles.iconWrap, { backgroundColor: theme.surface2 }]}>
          <Ionicons name="document-outline" size={18} color={theme.black} />
        </View>

        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{item.job_card_number || 'No Number'}</Text>
          <Text style={styles.meta}>
            Start: {item.start ? new Date(item.start).toLocaleDateString() : 'No Date'} •
            {' '}Finish: {item.finish ? new Date(item.finish).toLocaleDateString() : 'No Date'}
          </Text>
          <Text style={styles.meta}>Discipline: {item.discipline_code || '—'}</Text>

          <View style={{ marginTop: 8 }}>
            <View
              style={[
                styles.badge,
                isCompleted ? styles.badgeBlack :
                isPreliminary ? styles.badgeYellow :
                isPlanning ? styles.badgeLight : styles.badgeOutline,
              ]}
            >
              <Text
                style={[
                  styles.badgeText,
                  isCompleted ? { color: theme.blackText } :
                  isPreliminary ? { color: theme.text } : { color: theme.text },
                ]}
                numberOfLines={1}
              >
                {item.jobcard_status || 'Unknown'}
              </Text>
            </View>
          </View>
        </View>

        <Ionicons name="chevron-forward" size={18} color={theme.sub} />
      </Pressable>
    );
  };

  return (
    <View style={styles.container}>
      {/* Toast banner */}
      {banner && (
        <View style={styles.banner}>
          <Ionicons name="cloud-download-outline" size={16} color={theme.blackText} />
          <Text style={styles.bannerText}>{banner}</Text>
        </View>
      )}

      {/* Status cards */}
      <View style={styles.statusRow}>
        {STATUS_CARDS.map(card => {
          const count = jobcards.filter(
            jc => (jc.jobcard_status?.toUpperCase() || '') === card.status
          ).length;
          const inverted = card.variant === 'inverted';
          return (
            <View
              key={card.label}
              style={[
                styles.statusCard,
                inverted
                  ? { backgroundColor: theme.black, borderColor: theme.black }
                  : { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              <View
                style={[
                  styles.statusIcon,
                  inverted
                    ? { backgroundColor: 'rgba(255,255,255,0.1)' }
                    : { backgroundColor: theme.surface2 },
                ]}
              >
                <Ionicons
                  name={card.icon}
                  size={18}
                  color={inverted ? theme.blackText : theme.black}
                />
              </View>
              <Text style={[styles.statusValue, { color: inverted ? theme.blackText : theme.text }]}>{count}</Text>
              <Text style={[styles.statusLabel, { color: inverted ? 'rgba(255,255,255,0.85)' : theme.sub }]} numberOfLines={1}>
                {card.label}
              </Text>
            </View>
          );
        })}
      </View>

      {/* Search + Download PDFs */}
      <View style={styles.searchRow}>
        <View style={styles.searchIcon}>
          <Ionicons name="search" size={18} color="#9ba4ae" />
        </View>
        <TextInput
          style={styles.searchInput}
          placeholder="Search jobcard..."
          value={search}
          onChangeText={setSearch}
          autoCapitalize="none"
          placeholderTextColor="#9ba4ae"
        />

        <Pressable
          onPress={handleDownloadPdfs}
          android_ripple={{ color: theme.rippleLight }}
          disabled={syncing}
          accessibilityRole="button"
          accessibilityLabel="Download PDFs"
          style={({ pressed }) => [styles.syncButton, { opacity: syncing || pressed ? 0.9 : 1 }]}
        >
          {syncing ? (
            <ActivityIndicator size="small" color={theme.blackText} />
          ) : (
            <Ionicons name="cloud-download-outline" size={18} color={theme.blackText} />
          )}
          <Text style={styles.syncText}>{syncing ? 'Downloading...' : 'Download PDFs'}</Text>
        </Pressable>
      </View>

      {/* Local PDFs summary */}
      <View style={styles.localRow}>
        <Text style={styles.localText}>
          <Text style={{ fontWeight: '900' }}>{localPdfCount}</Text> PDFs stored locally
          {lastSyncAt ? ` • Last sync: ${lastSyncAt}` : ''}
        </Text>
      </View>

      {/* Filter chips */}
      <View style={styles.filterRow}>
        {STATUS_CARDS.map(card => {
          const active = statusFilter === card.status;
          const isOffshore = card.status === 'OFFSHORE FIELD JOBCARD CHECKED';
          const activeStyle = isOffshore
            ? { backgroundColor: theme.accentYellow, borderColor: theme.accentYellow }
            : card.status === 'PRELIMINARY JOBCARD CHECKED'
            ? { backgroundColor: theme.accentYellow, borderColor: theme.accentYellow }
            : card.status === 'PLANNING JOBCARD CHECKED'
            ? { backgroundColor: theme.pillLight, borderColor: theme.border }
            : { backgroundColor: theme.black, borderColor: theme.black };
          const activeText = isOffshore
            ? { color: theme.text }
            : card.status === 'PRELIMINARY JOBCARD CHECKED'
            ? { color: theme.text }
            : card.status === 'PLANNING JOBCARD CHECKED'
            ? { color: theme.text }
            : { color: theme.blackText };

          return (
            <Pressable
              key={card.label}
              onPress={() => setStatusFilter(card.status as StatusType)}
              android_ripple={{ color: theme.rippleDark }}
              style={[
                styles.chip,
                active
                  ? activeStyle
                  : { backgroundColor: theme.pillLight, borderColor: theme.border },
              ]}
            >
              <Text style={[styles.chipText, active ? activeText : { color: theme.text }]}>
                {card.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.header}>Total Jobcards: {filteredJobcards.length}</Text>

      <FlatList
        data={filteredJobcards}
        keyExtractor={(item, index) =>
          String(item.job_card_number ?? item.id ?? item.pk ?? index)
        }
        renderItem={renderItem}
        contentContainerStyle={{ paddingBottom: 16 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: theme.bg, padding: 18 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: { fontSize: 15, fontWeight: '900', color: theme.text, marginBottom: 8, letterSpacing: 0.2 },

  // Toast banner
  banner: {
    position: 'absolute',
    top: 10,
    left: 18,
    right: 18,
    zIndex: 10,
    backgroundColor: theme.black,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  bannerText: { color: theme.blackText, fontSize: 13, fontWeight: '900', letterSpacing: 0.2 },

  // Status cards
  statusRow: { flexDirection: 'row', gap: 12, marginBottom: 18, paddingTop: 40 /* space for banner */ },
  statusCard: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  statusIcon: {
    width: 30, height: 30, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center',
    marginBottom: 8,
  },
  statusValue: { fontSize: 20, fontWeight: '900', marginBottom: 2, letterSpacing: 0.2 },
  statusLabel: { fontSize: 12, fontWeight: '800', letterSpacing: 0.2, textTransform: 'uppercase' },

  // Search + Download PDFs
  searchRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  searchIcon: { position: 'absolute', left: 14, zIndex: 1 },
  searchInput: {
    flex: 1,
    backgroundColor: theme.surface,
    borderRadius: 12,
    paddingLeft: 40,
    paddingRight: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: theme.border,
    fontSize: 15,
    color: theme.text,
  },
  syncButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.black,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 999,
    marginLeft: 8,
  },
  syncText: { color: theme.blackText, fontSize: 13, fontWeight: '900', letterSpacing: 0.2 },

  // Local PDFs summary
  localRow: { marginBottom: 10 },
  localText: { fontSize: 12, color: theme.sub, fontWeight: '800' },

  // Filter chips
  filterRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap' },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    marginRight: 8,
    marginBottom: 8,
    borderWidth: 1,
  },
  chipText: { fontSize: 13, fontWeight: '900', letterSpacing: 0.2 },

  // List rows
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: theme.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    paddingVertical: 14,
    paddingHorizontal: 14,
    marginBottom: 10,
  },
  iconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 17, fontWeight: '900', letterSpacing: 0.2, color: theme.text },
  meta: { fontSize: 13, color: theme.sub, fontWeight: '700', marginTop: 2 },

  // Badges
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    alignSelf: 'flex-start',
    borderWidth: 1,
  },
  badgeBlack: { backgroundColor: theme.black, borderColor: theme.black },
  badgeYellow: { backgroundColor: theme.accentYellow, borderColor: theme.accentYellow },
  badgeLight: { backgroundColor: theme.pillLight, borderColor: theme.border },
  badgeOutline: { backgroundColor: theme.surface, borderColor: theme.border },
  badgeText: { fontSize: 12, fontWeight: '900', letterSpacing: 0.2 },
});
