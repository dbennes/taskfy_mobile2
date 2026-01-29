// app/appropriation_detail.tsx
import React, { useEffect, useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Pressable,
  TextInput,
  ActivityIndicator,
  Modal,
  FlatList,
  Alert,
  Platform,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fetchJobcardManpowers, postCloseDFR } from "../services/api";
import DateTimePicker from "@react-native-community/datetimepicker";

// ✅ NÃO usar AsyncStorage aqui (evita SQLITE_FULL)
import {
  readJobcardManpowersCache,
  writeJobcardManpowersCache,
} from "../utils/fsCache";

type Grouped = Record<string, Array<any>>;

// Light palette (≈80%) + black accents (no bold)
const ui = {
  bg: "#F7F8FA",
  card: "#FFFFFF",
  card2: "#F1F3F6",
  border: "#E5E7EB",
  text: "#0E1111",
  sub: "#475569",
  black: "#000000",
  glass: "rgba(0,0,0,0.04)",
  blueSoft: "#E8F2FF",
  blueBorder: "#CFE4FF",
  redSoft: "#FDECEC",
  redBorder: "#F8C6C6",
};

const STEP_DEC = 0.5; // 30 minutes

// ==== Hours helpers (HH:MM <-> decimal) ====
function decToHHMM(dec: number): string {
  if (!isFinite(dec)) return "0:00";
  const sign = dec < 0 ? "-" : "";
  const abs = Math.abs(dec);
  const totalMin = Math.round(abs * 60);
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  return `${sign}${hh}:${mm.toString().padStart(2, "0")}`;
}

// accepts "1.5", "1:30", "90" (minutes), "1:80" -> normalizes to 2:20
function parseFlexibleToDec(raw: string | number): number {
  if (typeof raw === "number") return raw;
  let s = (raw || "").toString().trim();
  if (!s) return 0;

  // only digits => minutes
  if (/^\d+$/.test(s)) {
    const mins = parseInt(s, 10);
    return +(mins / 60).toFixed(4);
  }

  if (s.includes(":")) {
    const [hStr, mStr = "0"] = s.split(":");
    let h = parseInt((hStr || "0").replace(/[^\d-]/g, ""), 10) || 0;
    let m = parseInt((mStr || "0").replace(/[^\d]/g, ""), 10) || 0;
    if (m >= 60) {
      h += Math.floor(m / 60);
      m = m % 60;
    }
    const dec = h + m / 60;
    return +dec.toFixed(4);
  }

  s = s.replace(",", ".");
  const num = parseFloat(s);
  if (!isNaN(num)) return +num.toFixed(4);

  return 0;
}

function initials(name: string) {
  return (name || "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

// ---- achata groups -> items para salvar no backend ----
function flattenGroupsToItems(groups: Record<string, Array<any>>) {
  const items: Array<{
    task_description: string;
    task_order?: number | null;
    direct_labor: string;
    hours: number;
    qty: number;
    jobcard_number?: string;
    discipline?: string;
    working_code?: string;
    source?: string;
  }> = [];

  Object.entries(groups).forEach(([task, arr]) => {
    arr.forEach((it) => {
      const hoursDec = Number(it.worked_hours) || 0;
      if (hoursDec <= 0) return; // ignora 0h (mantido)
      items.push({
        task_description: task,
        task_order: it.task_order ?? null,
        direct_labor: it.direct_labor,
        hours: Math.round(hoursDec * 100) / 100,
        qty: 1,
        jobcard_number: it.jobcard_number,
        discipline: it.discipline,
        working_code: it.working_code,
        source: it._temp ? "MANUAL" : "ALLOCATED",
      });
    });
  });

  return items;
}

export default function AppropriationDetail() {
  const { jobcardNumber } = useLocalSearchParams<{ jobcardNumber: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [meta, setMeta] = useState<any>(null);
  const [groups, setGroups] = useState<Grouped>({});
  const [catalog, setCatalog] = useState<string[]>([]); // catálogo global de labors (sem repetir)

  // modal add labor
  const [modalOpen, setModalOpen] = useState<{ task: string } | null>(null);
  const [search, setSearch] = useState("");

  // inline editing temporária
  const [editing, setEditing] = useState<Record<string, string>>({});

  const [date, setDate] = useState(new Date());
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [notes, setNotes] = useState("");

  useEffect(() => {
    (async () => {
      let res: any = null;

      try {
        // ✅ online
        res = await fetchJobcardManpowers(jobcardNumber);

        // ✅ cache no FileSystem (não SQLite)
        await writeJobcardManpowersCache(String(jobcardNumber), res);
      } catch (err) {
        // ✅ offline: cache no FileSystem
        const cached = await readJobcardManpowersCache(String(jobcardNumber));
        if (cached) {
          res = cached;
        } else {
          setLoading(false);
          Alert.alert("Offline", "No local data available for this jobcard.");
          return;
        }
      }

      setMeta(res);

      // monta grupos e repete por qty (>1 => N linhas)
      const g: Grouped = {};
      const uniqueFromJobcard = new Set<string>();

      (res.manpowers || []).forEach((m: any) => {
        const key = m.task_description || "Task without description";
        if (!g[key]) g[key] = [];

        const qtyRaw =
          typeof m.qty === "string" ? parseFloat(m.qty) : Number(m.qty || 1);
        const qty = Math.max(1, isFinite(qtyRaw) ? Math.trunc(qtyRaw) : 1);

        for (let i = 0; i < qty; i++) {
          g[key].push({
            ...m,
            _instance: i + 1,
            worked_hours: typeof m.hours === "number" ? m.hours : 0,
          });
        }

        if (m.direct_labor) uniqueFromJobcard.add(m.direct_labor);
      });

      setGroups(g);

      // Catálogo global de labors
      const fromApi = Array.isArray(res.all_labors) ? res.all_labors : [];
      const rawList = fromApi.length ? fromApi : Array.from(uniqueFromJobcard);

      const uniqueCatalog: string[] = Array.from(
        new Set<string>(
          rawList
            .map((x: string) => (x || "").toString().trim())
            .filter(Boolean)
        )
      ).sort((a: string, b: string) => a.localeCompare(b));

      setCatalog(uniqueCatalog);

      setLoading(false);
    })();
  }, [jobcardNumber]);

  const totals = useMemo(() => {
    const perTask: Record<string, number> = {};
    let grand = 0;
    Object.entries(groups).forEach(([task, items]) => {
      const sum = items.reduce((s, it) => s + (Number(it.worked_hours) || 0), 0);
      perTask[task] = sum;
      grand += sum;
    });
    return { perTask, grand };
  }, [groups]);

  // ====== actions per labor ======
  const bump = (task: string, idx: number, deltaDec: number) => {
    const clone = { ...groups };
    const current = Number(clone[task][idx].worked_hours) || 0;
    const next = Math.max(0, +(current + deltaDec).toFixed(2));
    clone[task][idx].worked_hours = next;
    setGroups(clone);
  };

  const onFocusInput = (task: string, idx: number) => {
    const key = `${task}__${idx}`;
    const currentDec = Number(groups[task][idx].worked_hours) || 0;
    setEditing((m) => ({ ...m, [key]: decToHHMM(currentDec) }));
  };

  const onChangeInput = (task: string, idx: number, value: string) => {
    const key = `${task}__${idx}`;
    setEditing((m) => ({ ...m, [key]: value }));
  };

  const onEndEditing = (task: string, idx: number) => {
    const key = `${task}__${idx}`;
    const raw = editing[key] ?? "";
    const dec = parseFlexibleToDec(raw);
    const clone = { ...groups };
    clone[task][idx].worked_hours = dec;
    setGroups(clone);
    setEditing((m) => {
      const n = { ...m };
      delete n[key];
      return n;
    });
  };

  const removeLaborRow = (task: string, idx: number) => {
    const clone = { ...groups };
    clone[task] = clone[task].filter((_, i) => i !== idx);
    setGroups(clone);
  };

  // ====== bulk actions per task ======
  const clearTask = (task: string) => {
    const clone = { ...groups };
    clone[task] = clone[task].map((it) => ({ ...it, worked_hours: 0 }));
    setGroups(clone);
  };

  const copyFirstToAll = (task: string) => {
    const first = groups[task]?.[0];
    if (!first) return;
    const val = Number(first.worked_hours) || 0;
    const clone = { ...groups };
    clone[task] = clone[task].map((it) => ({ ...it, worked_hours: val }));
    setGroups(clone);
  };

  // ====== add labor to task (from global catalog) ======
  const addLaborToTask = (task: string, labor: string) => {
    const base = groups[task]?.[0] || {};
    const newItem = {
      jobcard_number: base.jobcard_number || meta?.jobcard || "",
      discipline: base.discipline || meta?.discipline || "",
      working_code: base.working_code || meta?.working_code || "",
      direct_labor: labor,
      qty: 1,
      hours: 0,
      worked_hours: 0,
      task_order: base.task_order || 0,
      task_description: task,
      _temp: true,
    };
    const clone = { ...groups };
    clone[task] = [...(clone[task] || []), newItem];
    setGroups(clone);
    setModalOpen(null);
    setSearch("");
  };

  const filteredCatalog = useMemo(() => {
    if (!modalOpen) return [];
    return catalog.filter((c) =>
      c.toLowerCase().includes(search.toLowerCase())
    );
  }, [catalog, search, modalOpen]);

  // Finalizar DFR
  const finalize = async () => {
    const ymd = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10);

    const items = flattenGroupsToItems(groups);
    if (!items.length) {
      Alert.alert("Daily Field Report", "Enter at least one hour before closing.");
      return;
    }

    const snapshot = { meta, date: ymd, totals, groups };

    try {
      setSaving(true);
      const dfr = await postCloseDFR(jobcardNumber, ymd, items, notes, snapshot);
      Alert.alert("Daily Field Report", `Created ${dfr?.dfr_number || "DFR-XXXX"}`);
      router.back();
    } catch (e) {
      Alert.alert("Daily Field Report", "Failed to close DFR");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.screen, styles.center]}>
        <ActivityIndicator size="large" color={ui.black} />
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: Math.max(12, insets.top) }]}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={18} color={ui.text} />
        </Pressable>

        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Daily Field Report</Text>
          <Text style={styles.subtitle}>
            {meta?.jobcard} • {meta?.discipline} • WC {meta?.working_code}
          </Text>
        </View>

        <View style={styles.tag}>
          <Ionicons name="calendar-outline" size={14} color={ui.text} />
          <Pressable onPress={() => setShowDatePicker(true)}>
            <Text style={styles.tagTxt}>{date.toLocaleDateString()}</Text>
          </Pressable>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={{
          padding: 16,
          paddingBottom: 140 + insets.bottom,
        }}
        keyboardShouldPersistTaps="handled"
      >
        {/* Hero */}
        <View style={styles.hero}>
          <View style={styles.heroLeft}>
            <Text style={styles.heroTitle}>Time Allocation</Text>
            <Text style={styles.heroSub}>Record hours by task and crew</Text>
          </View>
          <View style={styles.heroBadge}>
            <Ionicons name="time-outline" size={14} color={ui.text} />
            <Text style={styles.heroBadgeTxt}>
              Total • {decToHHMM(totals.grand)}
            </Text>
          </View>
        </View>

        {/* Notes */}
        <View style={{ marginHorizontal: 16, marginTop: 10 }}>
          <Text style={{ color: ui.sub, fontSize: 12, marginBottom: 6 }}>
            Notes (optional)
          </Text>
          <TextInput
            value={notes}
            onChangeText={setNotes}
            placeholder="Add a note..."
            placeholderTextColor={ui.sub}
            style={{
              backgroundColor: ui.card2,
              borderColor: ui.border,
              borderWidth: 1,
              borderRadius: 10,
              paddingHorizontal: 12,
              paddingVertical: 10,
              color: ui.text,
            }}
            multiline
          />
        </View>

        {/* Tasks */}
        {Object.keys(groups).map((task) => (
          <View key={task} style={styles.taskCard}>
            <View style={styles.spine} />
            <View style={{ flex: 1, padding: 14 }}>
              <View style={styles.taskHead}>
                <View style={styles.taskIcon}>
                  <Ionicons name="list-outline" size={16} color={ui.text} />
                </View>
                <Text style={styles.taskTitle} numberOfLines={2}>
                  {task}
                </Text>

                <View style={styles.taskPill}>
                  <Ionicons name="flash-outline" size={12} color={ui.text} />
                  <Text style={styles.taskPillTxt}>
                    {decToHHMM(totals.perTask[task] || 0)}
                  </Text>
                </View>
              </View>

              <View style={styles.toolbar}>
                <Pressable
                  style={[styles.toolBtn, styles.toolBlackOutline]}
                  onPress={() => setModalOpen({ task })}
                >
                  <Ionicons name="person-add-outline" size={16} color={ui.black} />
                  <Text style={styles.toolTxtDark}>Add</Text>
                </Pressable>

                <Pressable
                  style={[styles.toolBtn, styles.toolBlue]}
                  onPress={() => copyFirstToAll(task)}
                >
                  <Ionicons name="copy-outline" size={16} color={ui.text} />
                  <Text style={styles.toolTxt}>Copy first</Text>
                </Pressable>

                <Pressable
                  style={[styles.toolBtn, styles.toolRed]}
                  onPress={() => clearTask(task)}
                >
                  <Ionicons name="trash-outline" size={16} color={ui.text} />
                  <Text style={styles.toolTxt}>Clear</Text>
                </Pressable>
              </View>

              {groups[task].map((it, idx) => {
                const key = `${task}__${idx}`;
                const editingVal = editing[key];
                const display =
                  typeof editingVal === "string"
                    ? editingVal
                    : decToHHMM(Number(it.worked_hours) || 0);

                return (
                  <View
                    key={`${it.direct_labor}-${idx}-${it._instance ?? 0}`}
                    style={styles.row}
                  >
                    <View style={styles.dent} />
                    <View style={styles.avatar}>
                      <Text style={styles.avatarTxt}>
                        {initials(it.direct_labor)}
                      </Text>
                    </View>

                    <View style={{ flex: 1 }}>
                      <Text style={styles.laborName} numberOfLines={1}>
                        {it.direct_labor}
                      </Text>
                      <Text style={styles.laborMeta}>
                        Qty 1 • Order {it.task_order ?? "—"}
                      </Text>
                    </View>

                    <Pressable
                      onPress={() => removeLaborRow(task, idx)}
                      style={styles.removeBtn}
                    >
                      <Ionicons
                        name="close-circle-outline"
                        size={18}
                        color={ui.sub}
                      />
                    </Pressable>

                    <View style={styles.stepper}>
                      <Pressable
                        onPress={() => bump(task, idx, -STEP_DEC)}
                        style={[
                          styles.stepBtn,
                          { borderTopRightRadius: 0, borderBottomRightRadius: 0 },
                        ]}
                      >
                        <Ionicons name="remove" size={16} color={ui.text} />
                      </Pressable>

                      <TextInput
                        style={styles.input}
                        keyboardType={
                          Platform.OS === "ios"
                            ? "numbers-and-punctuation"
                            : "numeric"
                        }
                        value={display}
                        onFocus={() => onFocusInput(task, idx)}
                        onChangeText={(v) => onChangeInput(task, idx, v)}
                        onEndEditing={() => onEndEditing(task, idx)}
                        placeholder="0:00"
                        placeholderTextColor={ui.sub}
                      />

                      <Pressable
                        onPress={() => bump(task, idx, +STEP_DEC)}
                        style={[
                          styles.stepBtn,
                          { borderTopLeftRadius: 0, borderBottomLeftRadius: 0 },
                        ]}
                      >
                        <Ionicons name="add" size={16} color={ui.text} />
                      </Pressable>

                      <Text style={styles.hrs}>hrs</Text>
                    </View>
                  </View>
                );
              })}
            </View>
          </View>
        ))}
      </ScrollView>

      {/* Sticky bottom bar */}
      <View
        style={[
          styles.sheet,
          {
            bottom: Math.max(20, insets.bottom + 20),
            paddingBottom: 10,
            paddingTop: 10,
          },
        ]}
      >
        <View style={styles.sheetLeft}>
          <Text style={styles.sheetLabel}>Day total</Text>
          <Text style={styles.sheetValue}>{decToHHMM(totals.grand)}</Text>
        </View>
        <Pressable
          style={[styles.primary, saving && { opacity: 0.6 }]}
          onPress={finalize}
          disabled={saving}
        >
          <Ionicons name="checkmark-done-outline" size={18} color="#FFFFFF" />
          <Text style={styles.primaryTxt}>{saving ? "Saving..." : "Close DFR"}</Text>
        </Pressable>
      </View>

      {/* Add Labor Modal */}
      <Modal
        visible={!!modalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setModalOpen(null)}
      >
        <View style={styles.modalBg}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add labor to task</Text>
              <Pressable onPress={() => setModalOpen(null)} style={styles.modalClose}>
                <Ionicons name="close" size={18} color={ui.text} />
              </Pressable>
            </View>

            <View style={styles.searchBox}>
              <Ionicons name="search" size={16} color={ui.sub} />
              <TextInput
                placeholder="Search labor..."
                placeholderTextColor={ui.sub}
                style={styles.searchInput}
                value={search}
                onChangeText={setSearch}
              />
            </View>

            <FlatList
              data={filteredCatalog}
              keyExtractor={(item) => item}
              keyboardShouldPersistTaps="handled"
              renderItem={({ item }) => (
                <Pressable
                  style={styles.option}
                  onPress={() => modalOpen && addLaborToTask(modalOpen.task, item)}
                >
                  <Ionicons name="person-outline" size={16} color={ui.text} />
                  <Text style={styles.optionTxt}>{item}</Text>
                </Pressable>
              )}
              ListEmptyComponent={
                <Text style={{ textAlign: "center", color: ui.sub, marginTop: 12 }}>
                  No results.
                </Text>
              }
              style={{ maxHeight: 260 }}
            />
          </View>
        </View>
      </Modal>

      {showDatePicker && (
        <DateTimePicker
          value={date}
          mode="date"
          display="calendar"
          onChange={(_event: any, selectedDate?: Date | undefined) => {
            setShowDatePicker(false);
            if (selectedDate) setDate(selectedDate);
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: ui.bg },
  center: { justifyContent: "center", alignItems: "center" },

  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingBottom: 12,
    gap: 12,
    borderBottomColor: ui.border,
    borderBottomWidth: 1,
    backgroundColor: ui.card,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: ui.card2,
    alignItems: "center",
    justifyContent: "center",
    borderColor: ui.border,
    borderWidth: 1,
  },
  title: { color: ui.text, fontSize: 16, letterSpacing: 0.2 },
  subtitle: { color: ui.sub, fontSize: 12, marginTop: 2 },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: ui.card2,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderColor: ui.border,
    borderWidth: 1,
  },
  tagTxt: { color: ui.text, fontSize: 12 },

  hero: {
    backgroundColor: ui.card,
    borderColor: ui.border,
    borderWidth: 1,
    borderRadius: 16,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    margin: 16,
    marginBottom: 6,
  },
  heroLeft: { gap: 4 },
  heroTitle: { color: ui.text, fontSize: 18 },
  heroSub: { color: ui.sub, fontSize: 12 },
  heroBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: ui.glass,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderColor: ui.border,
    borderWidth: 1,
  },
  heroBadgeTxt: { color: ui.text, fontSize: 12 },

  taskCard: {
    flexDirection: "row",
    backgroundColor: ui.card,
    borderRadius: 16,
    overflow: "hidden",
    borderColor: ui.border,
    borderWidth: 1,
    marginHorizontal: 16,
    marginTop: 12,
  },
  spine: { width: 6, backgroundColor: ui.black },

  taskHead: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 10,
    gap: 8,
  },
  taskIcon: {
    width: 26,
    height: 26,
    borderRadius: 7,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: ui.card2,
    borderColor: ui.border,
    borderWidth: 1,
  },
  taskTitle: { color: ui.text, fontSize: 15, flex: 1 },
  taskPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: ui.glass,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderColor: ui.border,
    borderWidth: 1,
  },
  taskPillTxt: { color: ui.text, fontSize: 12 },

  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
    flexWrap: "wrap",
  },
  toolBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  toolBlackOutline: { backgroundColor: ui.card, borderColor: ui.black },
  toolBlue: { backgroundColor: ui.blueSoft, borderColor: ui.blueBorder },
  toolRed: { backgroundColor: ui.redSoft, borderColor: ui.redBorder },
  toolTxt: { color: ui.text, fontSize: 12 },
  toolTxtDark: { color: ui.black, fontSize: 12 },

  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderTopColor: ui.border,
    borderTopWidth: 1,
  },
  dent: { width: 10 },
  avatar: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: ui.card2,
    borderColor: ui.border,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 10,
  },
  avatarTxt: { color: ui.text, fontSize: 12 },
  laborName: { color: ui.text, fontSize: 13 },
  laborMeta: { color: ui.sub, fontSize: 11, marginTop: 2 },

  removeBtn: { marginRight: 6, padding: 6 },

  stepper: { flexDirection: "row", alignItems: "center", marginLeft: 4 },
  stepBtn: {
    backgroundColor: ui.card2,
    borderColor: ui.border,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
  },
  input: {
    width: 94,
    height: 38,
    borderColor: ui.border,
    borderWidth: 1,
    borderLeftWidth: 0,
    borderRightWidth: 0,
    textAlign: "center",
    color: ui.text,
    backgroundColor: ui.card,
    paddingVertical: Platform.OS === "android" ? 4 : 6,
    paddingHorizontal: 8,
    lineHeight: Platform.OS === "android" ? 18 : 18,
    textAlignVertical: "center",
    fontSize: 14,
  },
  hrs: { color: ui.sub, fontSize: 12, marginLeft: 8 },

  sheet: {
    position: "absolute",
    left: 12,
    right: 12,
    backgroundColor: ui.card,
    borderColor: ui.border,
    borderWidth: 1,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    shadowColor: "#000",
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  sheetLeft: { paddingLeft: 6 },
  sheetLabel: { color: ui.sub, fontSize: 12 },
  sheetValue: { color: ui.text, fontSize: 18, marginTop: 2 },

  primary: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: ui.black,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  primaryTxt: { color: "#FFFFFF", fontSize: 14 },

  modalBg: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.25)",
    justifyContent: "center",
    padding: 18,
  },
  modalCard: {
    backgroundColor: ui.card,
    borderRadius: 14,
    borderColor: ui.border,
    borderWidth: 1,
    padding: 14,
  },
  modalHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 10,
  },
  modalTitle: { color: ui.text, fontSize: 16 },
  modalClose: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: ui.card2,
    borderColor: ui.border,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: ui.card2,
    borderColor: ui.border,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 10,
  },
  searchInput: { flex: 1, color: ui.text },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 12,
    borderBottomColor: ui.border,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  optionTxt: { color: ui.text, fontSize: 14 },
});
