import React, { useEffect, useMemo, useState } from "react";
import {
  SafeAreaView,
  View,
  Text,
  TextInput,
  Pressable,
  ActivityIndicator,
  StyleSheet,
  Alert,
  FlatList,
} from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { fetchJobcards, postConstraint } from "../services/api";
import { readJobcardsCache } from "../utils/fsCache";

type Jobcard = {
  id: number;
  job_card_number: string;
  job_title?: string;
};

export default function ReportConstraintsScreen() {
  const router = useRouter();

  const [jobcards, setJobcards] = useState<Jobcard[]>([]);
  const [jobcardNumber, setJobcardNumber] = useState("");
  const [loadingJobcards, setLoadingJobcards] = useState(true);
  const [updatingJobcards, setUpdatingJobcards] = useState(false);

  const [description, setDescription] = useState("");
  const [syncing, setSyncing] = useState(false);

  const jobcardSet = useMemo(() => {
    const s = new Set<string>();
    for (const jc of jobcards) {
      const n = (jc?.job_card_number || "").toString().trim();
      if (n) s.add(n);
    }
    return s;
  }, [jobcards]);

  // suggestions
  const suggestions = useMemo(() => {
    const q = jobcardNumber.trim().toLowerCase();
    if (!q) return [];
    const list = jobcards
      .filter((jc) => jc?.job_card_number?.toLowerCase().includes(q))
      .slice(0, 10);
    return list;
  }, [jobcardNumber, jobcards]);

  // Cache-first + refresh online
  useEffect(() => {
    let alive = true;

    const load = async () => {
      // 1) cache primeiro
      const cached = await readJobcardsCache();
      if (!alive) return;

      if (cached.length) {
        setJobcards(cached as any);
        setLoadingJobcards(false);
      } else {
        setLoadingJobcards(true);
      }

      // 2) online background
      setUpdatingJobcards(true);
      try {
        const fresh = await fetchJobcards();
        if (!alive) return;
        if (Array.isArray(fresh)) {
          setJobcards(fresh as any);
        }
      } catch {
        // mantém cache
      } finally {
        if (alive) {
          setUpdatingJobcards(false);
          setLoadingJobcards(false);
        }
      }
    };

    load();

    return () => {
      alive = false;
    };
  }, []);

  const jobcardExists = useMemo(() => {
    const n = jobcardNumber.trim();
    if (!n) return false;
    return jobcardSet.has(n);
  }, [jobcardNumber, jobcardSet]);

  const handleSearch = async () => {
    if (loadingJobcards && jobcards.length === 0) {
      Alert.alert("Please wait", "Jobcards are still loading.");
      return;
    }
    const n = jobcardNumber.trim();
    if (!n) return;
    if (!jobcardSet.has(n)) {
      Alert.alert("Not found", "Jobcard number not found in cache.");
      return;
    }
    // segue seu fluxo (sem mudar layout)
    Alert.alert("OK", "Jobcard found. You can report constraint.");
  };

  const handleSubmit = async () => {
    const n = jobcardNumber.trim();
    if (!n) {
      Alert.alert("Missing", "Please type a jobcard number.");
      return;
    }
    if (!jobcardSet.has(n)) {
      Alert.alert("Not found", "Jobcard number not found.");
      return;
    }
    if (!description.trim()) {
      Alert.alert("Missing", "Please type a description.");
      return;
    }

    setSyncing(true);
    try {
      await postConstraint({
        job_card_number: n,
        description: description.trim(),
      });

      Alert.alert("Saved", "Constraint reported successfully.");
      setDescription("");
      setJobcardNumber("");
    } catch (e: any) {
      Alert.alert("Error", e?.message || "Failed to submit constraint.");
    } finally {
      setSyncing(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <Text style={styles.title}>Report Constraints</Text>
        <Text style={styles.subtitle}>Register impediments for a jobcard</Text>
      </View>

      <View style={styles.container}>
        <Text style={styles.label}>Jobcard Number</Text>

        <View style={styles.row}>
          <View style={styles.inputWrap}>
            <Ionicons name="search-outline" size={16} color="#444" style={{ marginRight: 8 }} />
            <TextInput
              value={jobcardNumber}
              onChangeText={setJobcardNumber}
              placeholder="Type jobcard number..."
              placeholderTextColor="#666"
              style={styles.input}
              autoCapitalize="characters"
            />
          </View>

          <Pressable
            style={[styles.searchBtn, { opacity: jobcardNumber.trim() ? 1 : 0.5 }]}
            onPress={handleSearch}
            disabled={!jobcardNumber.trim()}
          >
            <Ionicons name="checkmark-outline" size={18} color="#fff" />
          </Pressable>
        </View>

        <View style={styles.hintRow}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            {jobcardNumber.trim() ? (
              <>
                <Ionicons
                  name={jobcardExists ? "checkmark-circle-outline" : "close-circle-outline"}
                  size={16}
                  color={jobcardExists ? "#16a34a" : "#dc2626"}
                />
                <Text style={[styles.hint, { color: jobcardExists ? "#16a34a" : "#dc2626" }]}>
                  {jobcardExists ? "Jobcard found" : "Not found"}
                </Text>
              </>
            ) : (
              <Text style={styles.hint}>Type to search</Text>
            )}
          </View>

          {updatingJobcards && (
            <View style={styles.syncPill}>
              <ActivityIndicator size="small" color="#0E1111" />
              <Text style={styles.syncPillText}>Loading…</Text>
            </View>
          )}
        </View>

        {!!suggestions.length && (
          <View style={styles.suggestBox}>
            <FlatList
              data={suggestions}
              keyExtractor={(item) => String(item.id)}
              renderItem={({ item }) => (
                <Pressable
                  onPress={() => setJobcardNumber(item.job_card_number)}
                  style={styles.suggestItem}
                >
                  <Text style={styles.suggestTitle}>{item.job_card_number}</Text>
                  <Text style={styles.suggestSub} numberOfLines={1}>
                    {item.job_title || "No title"}
                  </Text>
                </Pressable>
              )}
            />
          </View>
        )}

        <Text style={[styles.label, { marginTop: 14 }]}>Description</Text>
        <View style={styles.textAreaWrap}>
          <TextInput
            value={description}
            onChangeText={setDescription}
            placeholder="Describe the constraint..."
            placeholderTextColor="#666"
            style={styles.textArea}
            multiline
          />
        </View>

        <Pressable
          style={[styles.submitBtn, { opacity: syncing ? 0.7 : 1 }]}
          onPress={handleSubmit}
          disabled={syncing}
        >
          {syncing ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Ionicons name="send-outline" size={16} color="#fff" />
              <Text style={styles.submitText}>Submit</Text>
            </>
          )}
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F7F8FA" },

  header: { paddingHorizontal: 18, paddingTop: 10, paddingBottom: 8 },
  title: { fontSize: 22, fontWeight: "900", color: "#0E1111" },
  subtitle: { marginTop: 4, fontSize: 13, fontWeight: "700", color: "#475569" },

  container: { paddingHorizontal: 18, paddingTop: 12 },

  label: { fontSize: 12, fontWeight: "900", color: "#475569", marginBottom: 8 },

  row: { flexDirection: "row", alignItems: "center" },
  inputWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  input: { flex: 1, color: "#0E1111", fontWeight: "800" },

  searchBtn: {
    marginLeft: 10,
    backgroundColor: "#000",
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },

  hintRow: {
    marginTop: 10,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  hint: { fontSize: 12, fontWeight: "800" },

  syncPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#EEF1F6",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  syncPillText: { fontSize: 12, fontWeight: "900", color: "#0E1111" },

  suggestBox: {
    marginTop: 10,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 14,
    overflow: "hidden",
    maxHeight: 220,
  },
  suggestItem: { paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: "#EEF1F6" },
  suggestTitle: { fontSize: 13, fontWeight: "900", color: "#0E1111" },
  suggestSub: { marginTop: 2, fontSize: 12, fontWeight: "700", color: "#475569" },

  textAreaWrap: {
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  textArea: { minHeight: 110, color: "#0E1111", fontWeight: "700" },

  submitBtn: {
    marginTop: 14,
    backgroundColor: "#000",
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  submitText: { color: "#fff", fontWeight: "900" },
});
