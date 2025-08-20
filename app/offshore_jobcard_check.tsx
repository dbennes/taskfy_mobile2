import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  DeviceEventEmitter,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  RefreshControl,
  Share,
} from 'react-native';
import { postJobcardAdvance } from '../services/api';
import { openLocalPDF, syncJobcardPDFs, listLocalPDFs } from '../utils/pdfManager';

type PendingAction = { type: 'advance'; jobcardId: string; payload?: any; ts: number };
const PENDING_KEY = 'pending_jobcard_actions';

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
  accentYellow: '#FFD600',                // Preliminary
  accentYellowBg: 'rgba(255,214,0,0.16)',
};

export default function JobcardDetailScreen() {
  const { jobcard } = useLocalSearchParams();
  const router = useRouter();
  const jobcardData = jobcard ? JSON.parse(jobcard as string) : {};
  const jobcardId = jobcardData.job_card_number ?? jobcardData.id ?? jobcardData.pk ?? '';

  const [showOtherDetails, setShowOtherDetails] = useState(false);
  const [statusLocal, setStatusLocal] = useState<string>(jobcardData.jobcard_status || 'UNKNOWN');
  const [syncing, setSyncing] = useState(false);
  const [posting, setPosting] = useState(false);
  const [localPdfCount, setLocalPdfCount] = useState<number>(0);

  // Extras (no new deps)
  const [hasPdf, setHasPdf] = useState<boolean>(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [pendingCount, setPendingCount] = useState<number>(0);

  // Sections
  const entries = useMemo(() => Object.entries(jobcardData), [jobcardData]);
  const generalFields = new Set(['job_card_number', 'discipline_code', 'jobcard_status', 'description']);
  const dateFields = new Set(['start', 'finish', 'start_date', 'end_date', 'created_at', 'updated_at']);
  const hiddenFields = new Set(['id', 'pk', 'created_by', 'updated_by', 'internal_notes', 'pdf_blob']);
  const filteredEntries = entries.filter(([k]) => !hiddenFields.has(k));
  const sections = [
    { title: 'General Information', fields: filteredEntries.filter(([k]) => generalFields.has(k)), collapsible: false },
    { title: 'Dates & Deadlines',   fields: filteredEntries.filter(([k]) => dateFields.has(k)),   collapsible: false },
    { title: 'Other Details',       fields: filteredEntries.filter(([k]) => !generalFields.has(k) && !dateFields.has(k)), collapsible: true },
  ];

  // Helpers
  const formatLabel = (key: string) => key.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  const prettyStatus = (raw?: string) => {
    const s = (raw || '').toUpperCase();
    if (s === 'PLANNING JOBCARD CHECKED') return 'Planned Jobcards';
    if (s === 'PRELIMINARY JOBCARD CHECKED') return 'Preliminary';
    if (s === 'COMPLETED') return 'Completed';
    return raw || 'Unknown';
  };

  const enqueueAction = async (action: PendingAction) => {
    const raw = (await AsyncStorage.getItem(PENDING_KEY)) || '[]';
    const arr: PendingAction[] = JSON.parse(raw);
    arr.push(action);
    await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(arr));
  };

  const syncPending = async () => {
    const raw = (await AsyncStorage.getItem(PENDING_KEY)) || '[]';
    const queue: PendingAction[] = JSON.parse(raw);
    if (!queue.length) { setPendingCount(0); return; }
    const remaining: PendingAction[] = [];
    for (const act of queue) {
      try {
        if (act.type === 'advance') {
          const ok = await postJobcardAdvance(act.jobcardId, act.payload ?? {});
          if (!ok) remaining.push(act);
        } else {
          remaining.push(act);
        }
      } catch {
        remaining.push(act);
      }
    }
    await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(remaining));
    setPendingCount(remaining.length);
  };

  const refreshLocalPdfCount = async () => {
    try {
      const res = await listLocalPDFs();
      const count = Array.isArray(res) ? res.length : (typeof (res as any)?.count === 'number' ? (res as any).count : 0);
      setLocalPdfCount(count);
      const names = Array.isArray(res) ? res : (Array.isArray((res as any)?.files) ? (res as any).files : []);
      const fileName = jobcardData.pdf_name || `${jobcardId}.pdf`;
      setHasPdf(names.includes(fileName));
    } catch {
      setHasPdf(false);
    }
  };

  useEffect(() => {
    (async () => {
      await syncPending().catch(() => {});
      await refreshLocalPdfCount();
    })();
  }, []);

  const openPdf = async () => {
    const fileName = jobcardData.pdf_name || `${jobcardId}.pdf`;
    try { await openLocalPDF(fileName); }
    catch { Alert.alert('PDF', 'Could not open PDF. Check if the file exists.'); }
  };

  const handleDownloadPdfs = async () => {
    setSyncing(true);
    try {
      await syncJobcardPDFs();
      await refreshLocalPdfCount();
      Alert.alert('Download PDFs', 'PDFs downloaded successfully.');
    } finally {
      setSyncing(false);
    }
  };

  const markCompleted = async () => {
    if (!jobcardId) { Alert.alert('Jobcard', 'Invalid Jobcard ID.'); return; }
    if (statusLocal === 'COMPLETED' || posting) return;

    setPosting(true);
    setStatusLocal('COMPLETED');
    jobcardData.jobcard_status = 'COMPLETED';

    try {
      const raw = await AsyncStorage.getItem('jobcards');
      if (raw) {
        const list = JSON.parse(raw);
        const idx = list.findIndex((it: any) => it.job_card_number === jobcardId || it.id === jobcardId || it.pk === jobcardId);
        if (idx >= 0) { list[idx].jobcard_status = 'COMPLETED'; await AsyncStorage.setItem('jobcards', JSON.stringify(list)); }
      }
    } catch {}

    try {
      const ok = await postJobcardAdvance(jobcardId, { status: 'COMPLETED' });
      if (ok) {
        DeviceEventEmitter.emit('jobcardUpdated', { id: jobcardId, status: 'COMPLETED' });
        Alert.alert('Jobcard', 'Marked as completed.');
      } else {
        await enqueueAction({ type: 'advance', jobcardId, payload: { status: 'COMPLETED' }, ts: Date.now() });
        setPendingCount(p => p + 1);
        Alert.alert('Offline', 'No connection. The action was saved and will sync automatically.');
      }
    } finally {
      setPosting(false);
    }
  };

  const isOffshoreChecked = statusLocal?.toUpperCase() === 'OFFSHORE FIELD JOBCARD CHECKED';

  const markOffshoreChecked = async () => {
    if (!jobcardId) { Alert.alert('Jobcard', 'Invalid Jobcard ID.'); return; }
    if (isOffshoreChecked || posting) return;

    setPosting(true);
    setStatusLocal('OFFSHORE FIELD JOBCARD CHECKED');
    jobcardData.jobcard_status = 'OFFSHORE FIELD JOBCARD CHECKED';

    try {
      const raw = await AsyncStorage.getItem('jobcards');
      if (raw) {
        const list = JSON.parse(raw);
        const idx = list.findIndex((it: any) => it.job_card_number === jobcardId || it.id === jobcardId || it.pk === jobcardId);
        if (idx >= 0) { list[idx].jobcard_status = 'OFFSHORE FIELD JOBCARD CHECKED'; await AsyncStorage.setItem('jobcards', JSON.stringify(list)); }
      }
    } catch {}

    try {
      const ok = await postJobcardAdvance(jobcardId, { status: 'OFFSHORE FIELD JOBCARD CHECKED' });
      if (ok) {
        DeviceEventEmitter.emit('jobcardUpdated', { id: jobcardId, status: 'OFFSHORE FIELD JOBCARD CHECKED' });
        Alert.alert('Jobcard', 'Marked as Offshore Checked.');
      } else {
        await enqueueAction({ type: 'advance', jobcardId, payload: { status: 'OFFSHORE FIELD JOBCARD CHECKED' }, ts: Date.now() });
        setPendingCount(p => p + 1);
        Alert.alert('Offline', 'No connection. The action was saved and will sync automatically.');
      }
    } finally {
      setPosting(false);
    }
  };

  // Dates & progress
  const toDate = (v: any) => (v ? new Date(v) : null);
  const startAt  = toDate(jobcardData.start || jobcardData.start_date);
  const finishAt = toDate(jobcardData.finish || jobcardData.end_date);
  const today = new Date();
  const totalMs = startAt && finishAt ? Math.max(0, finishAt.getTime() - startAt.getTime()) : 0;
  const doneMs  = startAt && finishAt ? Math.min(totalMs, Math.max(0, today.getTime() - startAt.getTime())) : 0;
  const pct = totalMs ? Math.round((doneMs / totalMs) * 100) : 0;

  const isCompleted = statusLocal?.toUpperCase() === 'COMPLETED';
  const isPrelim    = statusLocal?.toUpperCase() === 'PRELIMINARY JOBCARD CHECKED';
  const isPlanning  = statusLocal?.toUpperCase() === 'PLANNING JOBCARD CHECKED';
  const stepIndex = isCompleted ? 2 : isPlanning ? 1 : isPrelim ? 0 : -1;

  // Pull-to-refresh
  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await syncPending();
      await refreshLocalPdfCount();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <View style={styles.screen}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} android_ripple={{ color: theme.rippleDark }} style={styles.backButton}>
          <Ionicons name="chevron-back" size={20} color={theme.text} />
        </Pressable>

        <Text style={styles.headerTitle}>Jobcard Report</Text>

        <Pressable
          onPress={handleDownloadPdfs}
          android_ripple={{ color: theme.rippleLight }}
          disabled={syncing}
          style={({ pressed }) => [styles.headerPill, { opacity: syncing || pressed ? 0.9 : 1 }]}
        >
          {syncing ? (
            <Ionicons name="time-outline" size={16} color={theme.blackText} />
          ) : (
            <Ionicons name="cloud-download-outline" size={16} color={theme.blackText} />
          )}
          <Text style={styles.headerPillText}>{syncing ? 'Downloading…' : 'Download PDFs'}</Text>

          {/* Pending queue badge */}
          {pendingCount > 0 && (
            <View style={styles.badgeDot}>
              <Text style={styles.badgeDotTxt}>{Math.min(pendingCount, 99)}</Text>
            </View>
          )}
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {/* Title card */}
        <View style={styles.titleCard}>
          <View style={{ flex: 1 }}>
            <View style={styles.titleRow}>
              <Text style={styles.reportTitle}>{jobcardId || 'No Number'}</Text>
              <Pressable
                onPress={() => Share.share({ message: `Jobcard ID: ${jobcardId}` })}
                android_ripple={{ color: theme.rippleDark }}
                style={styles.copyBtn}
              >
                <Ionicons name="share-social-outline" size={14} color={theme.text} />
                <Text style={styles.copyBtnTxt}>Share ID</Text>
              </Pressable>
            </View>

            <View style={styles.badgeRow}>
              <View
                style={[
                  styles.badge,
                  isCompleted ? styles.badgeBlack
                    : isPrelim ? styles.badgeYellow
                    : isPlanning ? styles.badgeLight
                    : styles.badgeOutline,
                ]}
              >
                <Text
                  style={[
                    styles.badgeText,
                    isCompleted ? { color: theme.blackText } : isPrelim ? { color: theme.text } : { color: theme.text },
                  ]}
                  numberOfLines={1}
                >
                  {prettyStatus(statusLocal)}
                </Text>
              </View>

              {jobcardData.discipline_code ? (
                <View style={styles.infoChip}>
                  <Ionicons name="construct-outline" size={14} color={theme.text} />
                  <Text style={styles.infoChipText}>{jobcardData.discipline_code}</Text>
                </View>
              ) : null}

              {/* PDF presence chip */}
              <View style={[styles.infoChip, hasPdf ? styles.infoChipBlack : {}]}>
                <Ionicons
                  name={hasPdf ? 'document-attach-outline' : 'cloud-offline-outline'}
                  size={14}
                  color={hasPdf ? theme.blackText : theme.text}
                />
                <Text style={[styles.infoChipText, hasPdf ? { color: theme.blackText } : null]}>
                  {hasPdf ? 'PDF Saved' : 'No PDF Saved'}
                </Text>
              </View>
            </View>

            {/* Status Stepper */}
            <View style={styles.stepperRow}>
              {[
                { key: 'PRELIMINARY JOBCARD CHECKED', label: 'Preliminary' },
                { key: 'PLANNING JOBCARD CHECKED',    label: 'Planned Jobcards' },
                { key: 'OFFSHORE FIELD JOBCARD CHECKED', label: 'Offshore Checked' }, // Novo passo
              ].map((s, idx, arr) => {
                const active = statusLocal?.toUpperCase() === s.key;
                const done = arr.findIndex(step => statusLocal?.toUpperCase() === step.key) > idx;
                const circleStyle =
                  active && s.key === 'PRELIMINARY JOBCARD CHECKED'
                    ? styles.stepCircleYellow
                    : (active || done) ? styles.stepCircleBlack : styles.stepCircleIdle;

                return (
                  <View key={s.key} style={styles.stepItem}>
                    <View style={[styles.stepCircle, circleStyle]} />
                    <Text style={[styles.stepLabel, (active || done) ? styles.stepLabelActive : null]} numberOfLines={1}>
                      {s.label}
                    </Text>
                    {idx < arr.length - 1 && (
                      <View style={[styles.stepConnector, (done) ? styles.stepConnectorActive : null]} />
                    )}
                  </View>
                );
              })}
            </View>

            {/* Date progress bar */}
            <View style={styles.progressWrap}>
              <View style={styles.progressBar}>
                <View style={[styles.progressFill, { width: `${pct}%` }]} />
              </View>
              <View style={styles.progressMeta}>
                <Text style={styles.progressText}>{startAt ? new Date(startAt).toLocaleDateString() : '—'}</Text>
                <Text style={styles.progressPct}>{totalMs ? `${pct}%` : '—'}</Text>
                <Text style={styles.progressText}>{finishAt ? new Date(finishAt).toLocaleDateString() : '—'}</Text>
              </View>
            </View>
          </View>
        </View>

        {/* Sections */}
        {sections.map(section => {
          if (!section.fields.length) return null;
          const isVisible = !section.collapsible || showOtherDetails;
          return (
            <View style={styles.section} key={section.title}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>{section.title}</Text>
                {section.collapsible && (
                  <Pressable
                    onPress={() => setShowOtherDetails(v => !v)}
                    android_ripple={{ color: theme.rippleDark }}
                    style={styles.toggleBtn}
                  >
                    <Text style={styles.toggleText}>
                      {showOtherDetails ? 'Hide' : `Show more (${section.fields.length})`}
                    </Text>
                    <Ionicons
                      name={showOtherDetails ? 'chevron-up' : 'chevron-down'}
                      size={18}
                      color={theme.text}
                      style={{ marginLeft: 6 }}
                    />
                  </Pressable>
                )}
              </View>

              {isVisible && (
                <View style={styles.fieldGrid}>
                  {section.fields.map(([key, value]) => (
                    <View style={styles.fieldBox} key={key}>
                      <Text style={styles.label}>{formatLabel(key)}</Text>
                      <View style={[styles.valueBox, !value && styles.emptyValueBox]}>
                        <Text style={[styles.valueText, !value && styles.emptyValueText]}>
                          {value ? String(value) : '—'}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          );
        })}

        {/* Spacer for sticky bar */}
        <View style={{ height: 90 }} />
      </ScrollView>

      {/* Sticky bottom action bar */}
      <View style={styles.stickyBar}>
        <Pressable onPress={openPdf} android_ripple={{ color: theme.rippleLight }} style={styles.stickyBlack}>
          <Ionicons name="document-text-outline" size={16} color={theme.blackText} />
          <Text style={styles.stickyBlackText}>View PDF</Text>
        </Pressable>

        <Pressable
          onPress={markOffshoreChecked}
          android_ripple={{ color: theme.rippleDark }}
          disabled={isOffshoreChecked || posting}
          style={[styles.stickyYellow, (isOffshoreChecked || posting) && { opacity: 0.6 }]}
        >
          <Ionicons name={isOffshoreChecked ? 'checkmark-circle' : 'checkmark-circle-outline'} size={16} color={theme.text} />
          <Text style={styles.stickyYellowText}>
            {isOffshoreChecked ? 'Offshore Checked' : 'Mark as Offshore Checked'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },

  // Header
  header: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: theme.surface,
    paddingHorizontal: 16, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: theme.border,
  },
  backButton: {
    width: 36, height: 36, borderRadius: 10,
    backgroundColor: theme.surface2,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: theme.border,
  },
  headerTitle: { color: theme.text, fontSize: 18, fontWeight: '900', marginLeft: 10, letterSpacing: 0.2, flex: 1 },
  headerPill: {
    position: 'relative',
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: theme.black,
    paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: 999,
  },
  headerPillText: { color: theme.blackText, fontSize: 12, fontWeight: '900', letterSpacing: 0.2 },
  badgeDot: {
    position: 'absolute', top: -6, right: -6,
    minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4,
    backgroundColor: theme.accentYellow,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: theme.black,
  },
  badgeDotTxt: { color: theme.text, fontSize: 10, fontWeight: '900' },

  container: { padding: 16 },

  // Title card
  titleCard: {
    backgroundColor: theme.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1, borderColor: theme.border,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  reportTitle: { fontSize: 22, fontWeight: '900', color: theme.text, letterSpacing: 0.2, flex: 1 },
  copyBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: theme.surface2, borderWidth: 1, borderColor: theme.border,
    paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999,
  },
  copyBtnTxt: { fontSize: 12, fontWeight: '900', color: theme.text },

  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10, flexWrap: 'wrap' },
  badge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, alignSelf: 'flex-start', borderWidth: 1 },
  badgeBlack:  { backgroundColor: theme.black,        borderColor: theme.black },
  badgeYellow: { backgroundColor: theme.accentYellow, borderColor: theme.accentYellow },
  badgeLight:  { backgroundColor: theme.pillLight,    borderColor: theme.border },
  badgeOutline:{ backgroundColor: theme.surface,      borderColor: theme.border },
  badgeText:   { fontWeight: '900', fontSize: 12, letterSpacing: 0.2 },

  infoChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: theme.surface2, borderWidth: 1, borderColor: theme.border,
    paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999,
  },
  infoChipBlack: { backgroundColor: theme.black, borderColor: theme.black },
  infoChipText: { fontSize: 12, fontWeight: '900', color: theme.text, letterSpacing: 0.2 },

  // Stepper
  stepperRow: { flexDirection: 'row', alignItems: 'center', marginTop: 14 },
  stepItem: { flexDirection: 'row', alignItems: 'center', flex: 1 },
  stepCircle: { width: 12, height: 12, borderRadius: 6, borderWidth: 1, borderColor: theme.border },
  stepCircleYellow: { backgroundColor: theme.accentYellow, borderColor: theme.accentYellow },
  stepCircleBlack: { backgroundColor: theme.black, borderColor: theme.black },
  stepCircleIdle: { backgroundColor: theme.surface2, borderColor: theme.border },
  stepLabel: { marginLeft: 8, fontSize: 12, color: theme.sub, fontWeight: '900' },
  stepLabelActive: { color: theme.text },
  stepConnector: { height: 2, backgroundColor: theme.border, flex: 1, marginLeft: 8, marginRight: 8, borderRadius: 2 },
  stepConnectorActive: { backgroundColor: theme.black },

  // Progress
  progressWrap: { marginTop: 14 },
  progressBar: {
    height: 10, borderRadius: 999,
    backgroundColor: theme.surface2, borderWidth: 1, borderColor: theme.border,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: theme.black },
  progressMeta: { marginTop: 6, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  progressText: { fontSize: 12, fontWeight: '900', color: theme.sub },
  progressPct: { fontSize: 12, fontWeight: '900', color: theme.text },

  // Sections
  section: { backgroundColor: theme.surface, borderRadius: 16, padding: 14, marginTop: 10, borderWidth: 1, borderColor: theme.border },
  sectionHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingBottom: 8, marginBottom: 8, borderBottomColor: theme.border, borderBottomWidth: StyleSheet.hairlineWidth,
  },
  sectionTitle: { fontSize: 15, fontWeight: '900', color: theme.text, letterSpacing: 0.3 },
  toggleBtn: {
    flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: 10, paddingVertical: 6,
    borderRadius: 10, backgroundColor: theme.surface2,
    borderWidth: 1, borderColor: theme.border,
  },
  toggleText: { fontSize: 12, color: theme.text, fontWeight: '900' },
  fieldGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  fieldBox: { width: '48%', marginBottom: 12 },
  label: { fontSize: 12, color: theme.sub, fontWeight: '900', marginBottom: 6 },
  valueBox: { backgroundColor: theme.surface2, borderWidth: 1, borderColor: theme.border, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 12 },
  emptyValueBox: { backgroundColor: '#FAFAFA' },
  valueText: { fontSize: 14, color: theme.text, letterSpacing: 0.2 },
  emptyValueText: { color: '#9aa0a6', fontStyle: 'italic', fontWeight: '700' },

  // Sticky bottom actions
  stickyBar: {
    position: 'absolute', left: 10, right: 10, bottom: 55,
    backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border,
    borderRadius: 16, padding: 10,
    flexDirection: 'row', gap: 10,
    shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 10, shadowOffset: { width: 0, height: 4 },
  },
  stickyBlack: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: theme.black, borderRadius: 12, paddingVertical: 12 },
  stickyBlackText: { color: theme.blackText, fontSize: 13, fontWeight: '900', letterSpacing: 0.2 },
  stickyYellow: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: theme.accentYellow, borderRadius: 12, paddingVertical: 12 },
  stickyYellowText: { color: theme.text, fontSize: 13, fontWeight: '900', letterSpacing: 0.2 },
});
