import React, { useRef, useState, useEffect } from "react";
import {
  View,
  Text,
  TextInput,
  FlatList,
  Pressable,
  StyleSheet,
  Alert,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import NetInfo from "@react-native-community/netinfo";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { postRFIDCheck, postRFIDUpdate } from "../services/api";

const PENDING_KEY = "pending_rfids";

// 🎨 theme
const theme = {
  bg: "#F7F8FA",
  surface: "#FFFFFF",
  surface2: "#F1F3F6",
  border: "#E5E7EB",
  text: "#0E1111",
  black: "#000000",
  blackText: "#FFFFFF",
  accentYellow: "#FFD600",
};

const LOCATIONS = [
  { value: "warehouse_aveon", label: "Warehouse at Aveon Yard" },
  { value: "dock_aveon", label: "Dock at Aveon Yard" },
  { value: "flotel", label: "Flotel" },
  { value: "laydown_area", label: "Laydown Area" },
];

export default function RFIDScanScreen() {
  const router = useRouter();
  const [results, setResults] = useState<{ rfid: string; status: string }[]>([]);
  const [scannedSet, setScannedSet] = useState<Set<string>>(new Set());
  const [location, setLocation] = useState("laydown_area");
  const [isOnline, setIsOnline] = useState(true);
  const inputRef = useRef<TextInput>(null);

  // keep input focused
  useEffect(() => {
    const interval = setInterval(() => inputRef.current?.focus(), 1200);
    return () => clearInterval(interval);
  }, []);

  // monitor connection
  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(async (state) => {
      const online = !!state.isConnected;
      setIsOnline(online);
      if (online) {
        const pending = await AsyncStorage.getItem(PENDING_KEY);
        if (pending) {
          const pendingTags = JSON.parse(pending);
          if (pendingTags.length > 0) {
            Alert.alert(
              "Pending RFIDs",
              `You have ${pendingTags.length} RFIDs stored locally. Do you want to sync them now?`,
              [
                {
                  text: "Discard",
                  style: "destructive",
                  onPress: () => AsyncStorage.removeItem(PENDING_KEY),
                },
                { text: "Sync", onPress: () => handleSyncPending(pendingTags) },
              ]
            );
          }
        }
      }
    });
    return () => unsubscribe();
  }, []);

  function updateResults(newItems: { rfid: string; status: string }[]) {
    setResults((prev) => {
      const all = [...prev, ...newItems];
      const seen = new Set();
      return all.filter((item) => {
        if (seen.has(item.rfid)) return false;
        seen.add(item.rfid);
        return true;
      });
    });
  }

  async function handleScannedBatch(rfids: string[]) {
    const filtered = rfids.filter((r) => r && r.length === 24);
    const uniqueNewTags = filtered.filter((r) => !scannedSet.has(r));
    if (!uniqueNewTags.length) return;

    const newSet = new Set(scannedSet);
    uniqueNewTags.forEach((t) => newSet.add(t));
    setScannedSet(newSet);

    if (isOnline) {
      try {
        const res = await postRFIDCheck(uniqueNewTags);
        updateResults(res);
      } catch {
        Alert.alert("Error", "Could not check RFIDs.");
      }
    } else {
      // offline: just mark as pending
      const offlineRes = uniqueNewTags.map((r) => ({
        rfid: r,
        status: "Pending (Local)",
      }));
      updateResults(offlineRes);

      const existing = JSON.parse((await AsyncStorage.getItem(PENDING_KEY)) || "[]");
      await AsyncStorage.setItem(PENDING_KEY, JSON.stringify([...existing, ...uniqueNewTags]));
    }
  }

  async function handleSend() {
    if (isOnline) {
      const found = results.filter((r) => r.status === "Found").map((r) => r.rfid);
      if (!found.length) {
        Alert.alert("Warning", "No valid RFID to update.");
        return;
      }
      try {
        await postRFIDUpdate(found, location);
        const locLabel = LOCATIONS.find((l) => l.value === location)?.label || location;
        Alert.alert("Success", `RFID locations updated to ${locLabel}!`);
      } catch {
        Alert.alert("Error", "Failed to update locations.");
      }
    } else {
      // offline send → store locally
      const offlineTags = results.map((r) => r.rfid);
      if (!offlineTags.length) {
        Alert.alert("Warning", "No RFID scanned to save locally.");
        return;
      }
      await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(offlineTags));
      Alert.alert("Offline", "RFIDs saved locally. They will sync when online.");
    }
  }

  async function handleSyncPending(pendingTags: string[]) {
    try {
      await postRFIDUpdate(pendingTags, location);
      await AsyncStorage.removeItem(PENDING_KEY);
      Alert.alert("Success", "Local RFIDs synced successfully!");
    } catch {
      Alert.alert("Error", "Failed to sync local RFIDs.");
    }
  }

  function handleClear() {
    setResults([]);
    setScannedSet(new Set());
    AsyncStorage.removeItem(PENDING_KEY);
  }

  return (
    <View style={styles.screen}>
      {/* hidden input for scanner */}
      <TextInput
        ref={inputRef}
        style={styles.hiddenInput}
        autoFocus
        blurOnSubmit={false}
        showSoftInputOnFocus={false}
        keyboardType="visible-password"
        onChangeText={(raw) => {
          const tags = raw.split(/[\s,;]+/).filter(Boolean);
          if (tags.length > 1) {
            handleScannedBatch(tags);
            inputRef.current?.clear();
          }
        }}
        onSubmitEditing={(e) => {
          const raw = e.nativeEvent.text.trim();
          const tags = raw.split(/[\s,;]+/).filter(Boolean);
          handleScannedBatch(tags);
          inputRef.current?.clear();
        }}
      />

      {/* header */}
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={18} color={theme.text} />
        </Pressable>
        <Text style={styles.headerTitle}>RFID Scanner</Text>
        <View style={{ width: 30 }} />
      </View>

      {/* location buttons */}
      <View style={styles.locationContainer}>
        {LOCATIONS.map((loc) => (
          <Pressable
            key={loc.value}
            onPress={() => setLocation(loc.value)}
            style={[
              styles.locationBtn,
              location === loc.value && styles.locationBtnActive,
            ]}
          >
            <Text
              style={[
                styles.locationText,
                location === loc.value && styles.locationTextActive,
              ]}
            >
              {loc.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {/* list */}
      <FlatList
        data={results}
        keyExtractor={(item, index) => `${item.rfid}-${index}`}
        contentContainerStyle={{ padding: 14, paddingBottom: 90 }}
        renderItem={({ item }) => (
          <View style={styles.row}>
            <Text style={styles.rfid}>{item.rfid}</Text>
            {item.status === "Found" ? (
              <Ionicons name="checkmark-circle" size={18} color="#0A8754" />
            ) : item.status.includes("Pending") ? (
              <Ionicons name="time-outline" size={18} color="#FF9F1C" />
            ) : (
              <Ionicons name="close-circle" size={18} color="#E63946" />
            )}
          </View>
        )}
        ListEmptyComponent={
          <View style={{ alignItems: "center", marginTop: 40 }}>
            <Ionicons name="radio-outline" size={42} color={theme.border} />
            <Text style={{ marginTop: 8, color: theme.text, fontWeight: "700", fontSize: 12 }}>
              No RFID scanned yet
            </Text>
          </View>
        }
      />

      {/* bottom bar */}
      <View style={styles.stickyBar}>
        <Pressable onPress={handleClear} style={styles.stickyBlack}>
          <Ionicons name="trash-outline" size={14} color={theme.blackText} />
          <Text style={styles.stickyBlackText}>Clear</Text>
        </Pressable>
        <Pressable onPress={handleSend} style={styles.stickyYellow}>
          <Ionicons name="cloud-upload-outline" size={14} color={theme.text} />
          <Text style={styles.stickyYellowText}>Send</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  hiddenInput: { height: 0, width: 0, opacity: 0 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: theme.surface,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
  },
  backBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: theme.surface2,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: theme.border,
  },
  headerTitle: {
    flex: 1,
    marginLeft: 8,
    fontSize: 14,
    fontWeight: "800",
    color: theme.text,
  },
  locationContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    padding: 10,
  },
  locationBtn: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: theme.surface2,
  },
  locationBtnActive: {
    backgroundColor: theme.accentYellow,
    borderColor: theme.black,
  },
  locationText: {
    fontSize: 11,
    fontWeight: "600",
    color: theme.text,
  },
  locationTextActive: {
    color: theme.black,
    fontWeight: "800",
  },
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    padding: 10,
    borderRadius: 8,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    marginBottom: 6,
  },
  rfid: { fontSize: 12, fontWeight: "600", color: theme.text },
  stickyBar: {
    position: "absolute",
    left: 8,
    right: 8,
    bottom: 30,
    backgroundColor: theme.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 6,
    flexDirection: "row",
    gap: 6,
  },
  stickyBlack: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 4,
    backgroundColor: theme.black,
    borderRadius: 8,
    paddingVertical: 8,
  },
  stickyBlackText: { fontSize: 11, color: theme.blackText, fontWeight: "800" },
  stickyYellow: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 4,
    backgroundColor: theme.accentYellow,
    borderRadius: 8,
    paddingVertical: 8,
  },
  stickyYellowText: { fontSize: 11, color: theme.text, fontWeight: "800" },
});
