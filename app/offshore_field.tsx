import React, { useEffect, useMemo, useState } from 'react';
import {
  SafeAreaView,
  View,
  Text,
  FlatList,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  TextInput,
  DeviceEventEmitter,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { fetchJobcards } from '../services/api';
import { readJobcardsCache } from '../utils/fsCache';

type StatusCard = {
  status: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
};

const STATUS_CARDS: StatusCard[] = [
  { status: 'PLANNING JOBCARD CHECKED', label: 'Planning Checked', icon: 'calendar-outline' },
  { status: 'OFFSHORE FIELD JOBCARD CHECKED', label: 'Offshore Checked', icon: 'checkmark-done-outline' },
];

function normStatus(input?: string) {
  return (input || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[.]+$/g, '')
    .toUpperCase();
}

export default function JobcardsScreen() {
  const router = useRouter();

  const [jobcards, setJobcards] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>(STATUS_CARDS[0].status);

  const [loading, setLoading] = useState(true);     // só para 1º load sem cache
  const [updating, setUpdating] = useState(false);  // sync online (loader pequeno)

  const [searchText, setSearchText] = useState('');

  // Cache-first + refresh online
  useEffect(() => {
    let alive = true;

    const load = async () => {
      // 1) cache primeiro (pra não ficar vazio)
      const cached = await readJobcardsCache();
      if (!alive) return;

      if (cached.length) {
        setJobcards(cached);
        setLoading(false);
      } else {
        setLoading(true);
      }

      // 2) online em background
      setUpdating(true);
      try {
        const fresh = await fetchJobcards();
        if (!alive) return;
        if (Array.isArray(fresh) && fresh.length) {
          setJobcards(fresh);
        }
      } catch {
        // mantém cache
      } finally {
        if (alive) {
          setUpdating(false);
          setLoading(false);
        }
      }
    };

    load();

    // Atualização por evento (ex: avançou status em outra tela)
    const subscription = DeviceEventEmitter.addListener('jobcardsUpdated', async () => {
      const cached = await readJobcardsCache();
      if (alive && cached.length) setJobcards(cached);

      setUpdating(true);
      try {
        const fresh = await fetchJobcards();
        if (alive && Array.isArray(fresh)) setJobcards(fresh);
      } finally {
        if (alive) setUpdating(false);
      }
    });

    return () => {
      alive = false;
      subscription.remove();
    };
  }, []);

  const countsByStatus = useMemo(() => {
    const map: Record<string, number> = {};
    for (const sc of STATUS_CARDS) map[sc.status] = 0;

    for (const jc of jobcards) {
      const st = normStatus(jc?.jobcard_status);
      if (map[st] !== undefined) map[st] += 1;
    }
    return map;
  }, [jobcards]);

  const filteredJobcards = useMemo(() => {
    const filterNorm = normStatus(statusFilter);
    const query = searchText.trim().toLowerCase();

    let list = jobcards.filter((jc) => normStatus(jc?.jobcard_status) === filterNorm);

    if (query) {
      list = list.filter((jc) => {
        const jobNo = (jc?.job_card_number || '').toString().toLowerCase();
        const title = (jc?.job_title || '').toString().toLowerCase();
        return jobNo.includes(query) || title.includes(query);
      });
    }

    return list;
  }, [jobcards, statusFilter, searchText]);

  const renderStatusCard = ({ item }: { item: StatusCard }) => {
    const isActive = statusFilter === item.status;
    const count = countsByStatus[item.status] ?? 0;

    return (
      <Pressable
        onPress={() => setStatusFilter(item.status)}
        style={[
          styles.statusCard,
          isActive ? styles.statusCardActive : styles.statusCardInactive,
        ]}
      >
        <Ionicons
          name={item.icon}
          size={18}
          color={isActive ? '#fff' : '#000'}
          style={{ marginBottom: 6 }}
        />
        <Text style={[styles.statusLabel, { color: isActive ? '#fff' : '#000' }]}>
          {item.label}
        </Text>
        <Text style={[styles.statusCount, { color: isActive ? '#fff' : '#000' }]}>
          {count}
        </Text>
      </Pressable>
    );
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <Text style={styles.title}>Offshore Field Check</Text>
        <Text style={styles.subtitle}>Review Jobcards by status</Text>
      </View>

      <View style={styles.searchRow}>
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={16} color="#444" style={{ marginRight: 8 }} />
          <TextInput
            value={searchText}
            onChangeText={setSearchText}
            placeholder="Search jobcard..."
            placeholderTextColor="#666"
            style={styles.searchInput}
          />
        </View>

        <Pressable
          style={styles.downloadButton}
          onPress={() => router.push('/offshore_jobcard_check')}
        >
          <Ionicons name="download-outline" size={18} color="#fff" />
        </Pressable>
      </View>

      <View style={styles.localRow}>
        <Text style={styles.localCount}>
          {filteredJobcards.length} jobcards
        </Text>

        {updating && (
          <View style={styles.syncPill}>
            <ActivityIndicator size="small" color="#0E1111" />
            <Text style={styles.syncPillText}>Loading…</Text>
          </View>
        )}
      </View>

      <FlatList
        data={STATUS_CARDS}
        horizontal
        keyExtractor={(item) => item.status}
        renderItem={renderStatusCard}
        contentContainerStyle={{ paddingHorizontal: 16 }}
        showsHorizontalScrollIndicator={false}
        style={{ marginBottom: 12 }}
      />

      <FlatList
        data={filteredJobcards}
        keyExtractor={(item) => item?.id?.toString() ?? item?.job_card_number?.toString() ?? Math.random().toString()}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 20 }}
        ListEmptyComponent={() => (
          <View style={{ paddingTop: 24, alignItems: 'center' }}>
            {loading ? <ActivityIndicator size="large" color="#000" /> : null}
            <Text style={{ marginTop: 12, color: '#444', fontWeight: '700' }}>
              {loading ? 'Loading jobcards…' : 'No jobcards in this status.'}
            </Text>
          </View>
        )}
        renderItem={({ item }) => (
          <Pressable
            style={styles.card}
            onPress={() => router.push({ pathname: '/jobcard-detail', params: { jobcard: JSON.stringify(item) } })}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.cardTitle} numberOfLines={1}>
                {item.job_card_number}
              </Text>
              <Text style={styles.cardSubtitle} numberOfLines={1}>
                {item.job_title || 'No title'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color="#777" />
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F7F8FA' },

  header: { paddingHorizontal: 18, paddingTop: 10, paddingBottom: 8 },
  title: { fontSize: 22, fontWeight: '900', color: '#0E1111' },
  subtitle: { marginTop: 4, fontSize: 13, fontWeight: '700', color: '#475569' },

  searchRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, marginTop: 10 },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  searchInput: { flex: 1, color: '#0E1111', fontWeight: '700' },

  downloadButton: {
    marginLeft: 10,
    backgroundColor: '#000',
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },

  localRow: {
    paddingHorizontal: 18,
    marginTop: 10,
    marginBottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  localCount: { fontSize: 12, fontWeight: '900', color: '#475569' },

  syncPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EEF1F6',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  syncPillText: { fontSize: 12, fontWeight: '900', color: '#0E1111' },

  statusCard: {
    width: 140,
    marginRight: 12,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 12,
    alignItems: 'center',
    borderWidth: 1,
  },
  statusCardActive: { backgroundColor: '#000', borderColor: '#000' },
  statusCardInactive: { backgroundColor: '#fff', borderColor: '#E5E7EB' },

  statusLabel: { fontSize: 12, fontWeight: '900', textAlign: 'center' },
  statusCount: { marginTop: 4, fontSize: 18, fontWeight: '900' },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
    gap: 12,
  },
  cardTitle: { fontSize: 16, fontWeight: '900', color: '#0E1111' },
  cardSubtitle: { marginTop: 4, fontSize: 12, fontWeight: '700', color: '#475569' },
});
