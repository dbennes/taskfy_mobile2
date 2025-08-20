import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  ScrollView,
  Pressable,
  Modal,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { fetchJobcards, postImpediment } from '../services/api';

// 🎨 Tema inspirado no Uber (80% claro, 20% preto)
const theme = {
  bg: '#F9FAFB',
  surface: '#FFFFFF',
  surface2: '#F3F4F6',
  border: '#E5E7EB',
  text: '#111827',
  sub: '#6B7280',
  black: '#000000',
  blackText: '#FFFFFF',
  accentYellow: '#FFD600',
  accentRed: '#EF4444',
  accentGreen: '#10B981',
};

const constraintOptions = [
  { key: 'scaffold', label: 'Scaffold' },
  { key: 'material', label: 'Material' },
  { key: 'engineering', label: 'Engineering' },
  { key: 'mainpower', label: 'Mainpower' },
  { key: 'tools', label: 'Tools' },
  { key: 'access', label: 'Access' },
  { key: 'pwt', label: 'PWT' },
];

const PENDING_KEY = 'pending_impediments';

async function savePendingImpediment(payload: any) {
  try {
    const raw = await AsyncStorage.getItem(PENDING_KEY);
    const list = raw ? JSON.parse(raw) : [];
    list.push({ ...payload, ts: Date.now() });
    await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(list));
  } catch {}
}

export default function ReportConstraintsScreen() {
  const [jobcardNumber, setJobcardNumber] = useState('');
  const [origin, setOrigin] = useState<'CLIENT' | 'MABU' | null>(null);
  const [constraints, setConstraints] = useState<Record<string, boolean>>({});
  const [other, setOther] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmModal, setConfirmModal] = useState(false);
  const [successModal, setSuccessModal] = useState(false);
  const [jobcards, setJobcards] = useState<any[]>([]);
  const [loadingJobcards, setLoadingJobcards] = useState(true);

  useEffect(() => {
    (async () => {
      const data = await fetchJobcards();
      setJobcards(data);
      setLoadingJobcards(false);
    })();
  }, []);

  const handleToggleConstraint = (key: string) => {
    setConstraints(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const handleSubmit = () => {
    if (!jobcardNumber) {
      alert('Please enter the JobCard number.');
      return;
    }
    if (loadingJobcards) {
      alert('Please wait for jobcards to load.');
      return;
    }
    const exists = jobcards.some(jc =>
      jc.job_card_number?.toString().trim().toUpperCase() === jobcardNumber.trim().toUpperCase()
    );
    if (!exists) {
      alert('JobCard not found! Please check the entered number.');
      return;
    }
    setConfirmModal(true);
  };

  const handleConfirmSave = async () => {
    setConfirmModal(false);

    const payload = {
      jobcard_number: jobcardNumber,
      scaffold: constraints.scaffold || false,
      material: constraints.material || false,
      engineering: constraints.engineering || false,
      mainpower: constraints.mainpower || false,
      tools: constraints.tools || false,
      access: constraints.access || false,
      pwt: constraints.pwt || false,
      other,
      notes,
      origin_shell: origin === 'CLIENT',
      origin_utc: origin === 'MABU',
    };

    try {
      const ok = await postImpediment(payload);
      if (ok) {
        setSuccessModal(true);
        resetForm();
      } else {
        await savePendingImpediment(payload);
        alert("Network error. Impediment saved locally and will be synchronized when online.");
        resetForm();
      }
    } catch {
      await savePendingImpediment(payload);
      alert("Network error. Impediment saved locally and will be synchronized when online.");
      resetForm();
    }
  };

  const resetForm = () => {
    setJobcardNumber('');
    setOrigin(null);
    setConstraints({});
    setOther('');
    setNotes('');
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.container}>
        
        {/* Header */}
        <View style={styles.headerCard}>
          <Ionicons name="alert-circle-outline" size={22} color={theme.black} style={{ marginRight: 8 }} />
          <Text style={styles.headerTitle}>Register Constraints</Text>
        </View>

        {/* Form */}
        <View style={styles.formCard}>
          <Text style={styles.label}>JobCard Number</Text>
          <TextInput
            style={styles.input}
            placeholder="Enter JobCard Number"
            value={jobcardNumber}
            onChangeText={setJobcardNumber}
            placeholderTextColor={theme.sub}
          />

          <Text style={styles.label}>Origin</Text>
          <View style={styles.originRow}>
            {['CLIENT', 'MABU'].map(opt => (
              <Pressable
                key={opt}
                style={[styles.originBtn, origin === opt && styles.originBtnActive]}
                onPress={() => setOrigin(opt as 'CLIENT' | 'MABU')}
              >
                <Text style={[styles.originText, origin === opt && styles.originTextActive]}>{opt}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>Constraints</Text>
          <View style={styles.constraintsGrid}>
            {constraintOptions.map(opt => (
              <Pressable
                key={opt.key}
                style={styles.checkboxWrap}
                onPress={() => handleToggleConstraint(opt.key)}
              >
                <View style={[styles.checkbox, constraints[opt.key] && styles.checkboxChecked]}>
                  {constraints[opt.key] && <Ionicons name="checkmark" size={16} color={theme.blackText} />}
                </View>
                <Text style={styles.checkboxLabel}>{opt.label}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>Other Constraints</Text>
          <TextInput
            style={styles.input}
            placeholder="Other impediments..."
            value={other}
            onChangeText={setOther}
            placeholderTextColor={theme.sub}
          />

          <Text style={styles.label}>Notes</Text>
          <TextInput
            style={[styles.input, { minHeight: 80, textAlignVertical: 'top' }]}
            placeholder="Additional notes..."
            value={notes}
            onChangeText={setNotes}
            multiline
            placeholderTextColor={theme.sub}
          />

          <Pressable style={styles.submitBtn} onPress={handleSubmit}>
            <Ionicons name="checkmark-circle" size={18} color="#fff" style={{ marginRight: 6 }} />
            <Text style={styles.submitBtnText}>Submit</Text>
          </Pressable>

          <Pressable
            style={styles.syncBtn}
            onPress={async () => {
              const raw = await AsyncStorage.getItem(PENDING_KEY);
              const list = raw ? JSON.parse(raw) : [];
              let success = 0;
              for (const item of list) {
                const ok = await postImpediment(item);
                if (ok) success++;
              }
              if (success > 0) {
                await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(list.filter((_: any, i: number) => i >= success)));
                alert(`${success} impediment(s) synchronized!`);
              } else {
                alert('No impediments synchronized. Please check your connection.');
              }
            }}
          >
            <Ionicons name="cloud-upload-outline" size={18} color="#fff" />
            <Text style={styles.syncBtnText}>Synchronize</Text>
          </Pressable>
        </View>
      </ScrollView>

      {/* Modals */}
      <Modal visible={confirmModal} transparent animationType="fade">
        <View style={styles.modalBg}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Confirm Save</Text>
            <Text style={styles.modalBody}>Are you sure you want to save the Constraints?</Text>
            <View style={styles.modalFooter}>
              <Pressable style={styles.modalBtnGreen} onPress={handleConfirmSave}>
                <Text style={styles.modalBtnTextWhite}>Yes</Text>
              </Pressable>
              <Pressable style={styles.modalBtn} onPress={() => setConfirmModal(false)}>
                <Text style={styles.modalBtnText}>No</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <Modal visible={successModal} transparent animationType="fade">
        <View style={styles.modalBg}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Saved!</Text>
            <Text style={styles.modalBody}>Constraints registered successfully!</Text>
            <View style={styles.modalFooter}>
              <Pressable style={styles.modalBtnGreen} onPress={() => setSuccessModal(false)}>
                <Text style={styles.modalBtnTextWhite}>OK</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 18, paddingBottom: 40 },
  headerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    backgroundColor: theme.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    marginBottom: 18,
  },
  headerTitle: { fontSize: 18, fontWeight: '800', color: theme.text },
  formCard: {
    backgroundColor: theme.surface,
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderColor: theme.border,
  },
  label: { fontWeight: '700', color: theme.text, marginBottom: 6, fontSize: 14 },
  input: {
    backgroundColor: theme.surface2,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.border,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    color: theme.text,
    marginBottom: 14,
  },
  originRow: { flexDirection: 'row', gap: 12, marginBottom: 16 },
  originBtn: {
    flex: 1,
    backgroundColor: theme.surface2,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: theme.border,
  },
  originBtnActive: { backgroundColor: theme.black, borderColor: theme.black },
  originText: { color: theme.text, fontWeight: '700', fontSize: 14 },
  originTextActive: { color: theme.blackText },
  constraintsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginBottom: 16 },
  checkboxWrap: { flexDirection: 'row', alignItems: 'center', flexBasis: '45%', marginBottom: 10 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    backgroundColor: theme.surface2,
    borderWidth: 2,
    borderColor: theme.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
  },
  checkboxChecked: { backgroundColor: theme.black, borderColor: theme.black },
  checkboxLabel: { fontSize: 13, color: theme.text, fontWeight: '600' },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.black,
    borderRadius: 12,
    paddingVertical: 14,
    justifyContent: 'center',
    marginTop: 20,
  },
  submitBtnText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  syncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.text,
    borderRadius: 12,
    paddingVertical: 12,
    justifyContent: 'center',
    marginTop: 12,
    gap: 8,
  },
  syncBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  modalBg: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.25)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalCard: {
    backgroundColor: theme.surface,
    borderRadius: 14,
    padding: 20,
    minWidth: 280,
    borderWidth: 1,
    borderColor: theme.border,
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: theme.text, marginBottom: 10 },
  modalBody: { fontSize: 14, color: theme.sub, textAlign: 'center', marginBottom: 16 },
  modalFooter: { flexDirection: 'row', justifyContent: 'center', gap: 14 },
  modalBtn: {
    backgroundColor: theme.surface2,
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 20,
    alignItems: 'center',
  },
  modalBtnGreen: {
    backgroundColor: theme.black,
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 20,
    alignItems: 'center',
  },
  modalBtnText: { color: theme.text, fontWeight: '700', fontSize: 14 },
  modalBtnTextWhite: { color: '#fff', fontWeight: '700', fontSize: 14 },
});
