// screens/JobCardPickerScreen.tsx
import React, { useEffect, useState } from "react";
import {
  View,
  Text,
  TextInput,
  FlatList,
  Pressable,
  StyleSheet,
  Modal,
  ScrollView,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { fetchJobcards } from "../services/api";
import { useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { syncAllJobcardDetails } from '../utils/syncAllJobcardDetails';

const theme = {
  bg: "#F7F8FA",
  surface: "#FFFFFF",
  surface2: "#F1F3F6",
  border: "#E5E7EB",
  text: "#0E1111",
  sub: "#475569",
  black: "#000000",
  blackText: "#FFFFFF",
  accentYellow: "#FFD600",
};

export default function JobCardPickerScreen() {
  const [jobcards, setJobcards] = useState<any[]>([]);
  const [filtered, setFiltered] = useState<any[]>([]);
  const [search, setSearch] = useState("");

  // filtros
  const [disciplineFilter, setDisciplineFilter] = useState<string | null>(null);
  const [locationFilter, setLocationFilter] = useState<string | null>(null);
  const [levelFilter, setLevelFilter] = useState<string | null>(null);

  const [disciplines, setDisciplines] = useState<string[]>([]);
  const [locations, setLocations] = useState<string[]>([]);
  const [levels, setLevels] = useState<string[]>([]);

  // estados modais
  const [openDiscipline, setOpenDiscipline] = useState(false);
  const [openLocation, setOpenLocation] = useState(false);
  const [openLevel, setOpenLevel] = useState(false);

  const [syncing, setSyncing] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0 });

  const router = useRouter();

  useEffect(() => {
    (async () => {
      let data = [];
      try {
        const fullData = await fetchJobcards();
        data = fullData
          .filter((j: any) =>
            j.jobcard_status !== "NO CHECKED" &&
            j.jobcard_status !== "NOT CHECKED"
          )
          .map((j: any) => ({
            job_card_number: j.job_card_number,
            discipline: j.discipline,
            location: j.location,
            level: j.level,
          }));
        await AsyncStorage.setItem("jobcards_offline", JSON.stringify(data));
      } catch (err) {
        const raw = await AsyncStorage.getItem("jobcards_offline");
        if (raw) {
          data = JSON.parse(raw);
        } else {
          // AVISO SE NÃO HOUVER DADOS LOCAIS
          alert("Offline. No local jobcards available.");
          data = [];
        }
      }
      setJobcards(data);
      setFiltered(data);

      const d = [...new Set(data.map((j: any) => j.discipline))].sort() as string[];
      const l = [...new Set(data.map((j: any) => j.location))].sort() as string[];
      const lv = [...new Set(data.map((j: any) => j.level))].sort() as string[];

      setDisciplines(d);
      setLocations(l);
      setLevels(lv);
    })();
  }, []);

  const filterData = (
    searchText: string,
    disc: string | null,
    loc: string | null,
    lev: string | null
  ) => {
    let results = jobcards;

    if (disc) results = results.filter((j) => j.discipline === disc);
    if (loc) results = results.filter((j) => j.location === loc);
    if (lev) results = results.filter((j) => j.level === lev);

    if (searchText) {
      results = results.filter((j) =>
        j.job_card_number.toLowerCase().includes(searchText.toLowerCase())
      );
    }

    setFiltered(results);
  };

  const handleSearch = (text: string) => {
    setSearch(text);
    filterData(text, disciplineFilter, locationFilter, levelFilter);
  };

  const applyFilter = (
    type: "discipline" | "location" | "level",
    value: string | null
  ) => {
    let newDisc = disciplineFilter,
      newLoc = locationFilter,
      newLev = levelFilter;

    if (type === "discipline") newDisc = value;
    if (type === "location") newLoc = value;
    if (type === "level") newLev = value;

    setDisciplineFilter(newDisc);
    setLocationFilter(newLoc);
    setLevelFilter(newLev);

    filterData(search, newDisc, newLoc, newLev);
  };

  const renderSelect = (
    label: string,
    value: string | null,
    options: string[],
    open: boolean,
    setOpen: (v: boolean) => void,
    type: "discipline" | "location" | "level",
    icon: keyof typeof Ionicons.glyphMap
  ) => (
    <>
      <Pressable style={styles.selectBox} onPress={() => setOpen(true)}>
        <Ionicons
          name={icon}
          size={18}
          color={theme.sub}
          style={{ marginRight: 8 }}
        />
        <Text style={styles.selectText}>
          {value ? value : `Select ${label}`}
        </Text>
        <Ionicons
          name="chevron-down"
          size={18}
          color={theme.sub}
          style={{ marginLeft: "auto" }}
        />
      </Pressable>

      <Modal visible={open} transparent animationType="fade">
        <View style={styles.modalBg}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Choose {label}</Text>
            <ScrollView style={{ maxHeight: 300 }}>
              <Pressable
                style={styles.option}
                onPress={() => {
                  applyFilter(type, null);
                  setOpen(false);
                }}
              >
                <Ionicons
                  name="remove-circle-outline"
                  size={16}
                  color={theme.sub}
                />
                <Text style={styles.optionText}>All</Text>
              </Pressable>
              {options.map((opt) => (
                <Pressable
                  key={opt}
                  style={styles.option}
                  onPress={() => {
                    applyFilter(type, opt);
                    setOpen(false);
                  }}
                >
                  <Ionicons
                    name={value === opt ? "checkmark-circle" : "ellipse-outline"}
                    size={16}
                    color={value === opt ? theme.black : theme.sub}
                  />
                  <Text
                    style={[
                      styles.optionText,
                      value === opt && { fontWeight: "900", color: theme.black },
                    ]}
                  >
                    {opt}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            <Pressable style={styles.closeBtn} onPress={() => setOpen(false)}>
              <Text style={styles.closeBtnText}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );

  const renderItem = ({ item }: any) => (
    <Pressable
      style={styles.card}
      onPress={() =>
        router.push({
          pathname: "/appropriation_detail",
          params: { jobcardNumber: item.job_card_number },
        })
      }
    >
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Ionicons
          name="document-text-outline"
          size={20}
          color={theme.black}
          style={{ marginRight: 10 }}
        />
        <View>
          <Text style={styles.title}>{item.job_card_number}</Text>
          <Text style={styles.sub}>
            {item.discipline} | {item.location} | {item.level}
          </Text>
        </View>
      </View>
      <Ionicons name="chevron-forward" size={18} color={theme.sub} />
    </Pressable>
  );

  return (
    <View style={styles.screen}>
      {/* Busca */}
      <View style={styles.searchBox}>
        <Ionicons
          name="search"
          size={18}
          color={theme.sub}
          style={{ marginRight: 8 }}
        />
        <TextInput
          style={styles.searchInput}
          placeholder="Search JobCard..."
          value={search}
          onChangeText={handleSearch}
          placeholderTextColor={theme.sub}
        />
      </View>

      {/* Selects */}
      {renderSelect(
        "Discipline",
        disciplineFilter,
        disciplines,
        openDiscipline,
        setOpenDiscipline,
        "discipline",
        "construct-outline"
      )}
      {renderSelect(
        "Location",
        locationFilter,
        locations,
        openLocation,
        setOpenLocation,
        "location",
        "location-outline"
      )}
      {renderSelect(
        "Level",
        levelFilter,
        levels,
        openLevel,
        setOpenLevel,
        "level",
        "layers-outline"
      )}

      {/* Sync Button */}
      <Pressable
        style={{
          backgroundColor: theme.black,
          borderRadius: 10,
          paddingVertical: 10,
          paddingHorizontal: 18,
          alignSelf: "flex-end",
          marginBottom: 10,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
        }}
        onPress={async () => {
          setSyncing(true);
          setProgress({ current: 0, total: 0 });
          try {
            // Sincroniza lista simples
            const fullData = await fetchJobcards();
            const data = fullData
              .filter((j: any) =>
                j.jobcard_status !== "NO CHECKED" &&
                j.jobcard_status !== "NOT CHECKED"
              )
              .map((j: any) => ({
                job_card_number: j.job_card_number,
                discipline: j.discipline,
                location: j.location,
                level: j.level,
              }));
            setJobcards(data);
            setFiltered(data);
            await AsyncStorage.setItem("jobcards_offline", JSON.stringify(data));

            // Sincroniza detalhes de todas as jobcards com progresso
            await syncAllJobcardDetails((current, total) => {
              setProgress({ current, total });
            });

            alert("Jobcards and details synchronized!");
          } catch (err) {
            console.log("SYNC ERROR:", err);
            alert("Network error. Could not synchronize.");
          } finally {
            setSyncing(false);
          }
        }}
      >
        <Ionicons name="cloud-download-outline" size={18} color="#fff" />
        <Text style={{ color: "#fff", fontWeight: "900", fontSize: 14 }}>
          Synchronize
        </Text>
      </Pressable>

      {/* Modal de progresso */}
      <Modal visible={syncing} transparent animationType="fade">
        <View style={styles.modalBg}>
          <View style={[styles.modalCard, { alignItems: 'center' }]}>
            <Ionicons name="cloud-download-outline" size={32} color={theme.black} style={{ marginBottom: 12 }} />
            <Text style={{ fontWeight: '900', fontSize: 16, marginBottom: 8, color: theme.text }}>
              Downloading jobcard details...
            </Text>
            <Text style={{ fontSize: 14, color: theme.sub }}>
              {progress.current} / {progress.total} jobcards
            </Text>
            <View style={{ height: 8 }} />
            <View style={{
              width: '100%',
              height: 8,
              backgroundColor: theme.surface2,
              borderRadius: 4,
              overflow: 'hidden',
              marginTop: 12,
            }}>
              <View style={{
                width: progress.total > 0 ? `${(progress.current / progress.total) * 100}%` : '0%',
                height: 8,
                backgroundColor: theme.black,
              }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Lista */}
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.job_card_number}
        renderItem={renderItem}
        contentContainerStyle={{ paddingTop: 12 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg, padding: 16 },

  searchBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: theme.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  searchInput: { flex: 1, fontSize: 14, color: theme.text },

  selectBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: theme.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    paddingHorizontal: 12,
    paddingVertical: 14,
    marginBottom: 10,
  },
  selectText: { fontSize: 14, color: theme.text, fontWeight: "600" },

  card: {
    backgroundColor: theme.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: theme.border,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  title: { fontSize: 15, fontWeight: "700", color: theme.text },
  sub: { fontSize: 13, color: theme.sub, marginTop: 2 },

  // modal
  modalBg: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "center",
    alignItems: "center",
  },
  modalCard: {
    backgroundColor: theme.surface,
    borderRadius: 18,
    padding: 18,
    width: "80%",
  },
  modalTitle: {
    fontWeight: "900",
    fontSize: 16,
    marginBottom: 12,
    color: theme.text,
  },
  option: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  optionText: { fontSize: 14, color: theme.text },
  closeBtn: {
    marginTop: 14,
    padding: 12,
    backgroundColor: theme.black,
    borderRadius: 12,
    alignItems: "center",
  },
  closeBtnText: { color: "#fff", fontWeight: "900" },
});
