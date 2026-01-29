import React, { useRef, useState, useEffect } from "react";
import {
  View,
  Text,
  FlatList,
  Pressable,
  StyleSheet,
  Alert,
  ActivityIndicator,
  Modal,
  Platform,
} from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import NetInfo from "@react-native-community/netinfo";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { CameraView, useCameraPermissions } from "expo-camera";
import type { BarcodeScanningResult } from "expo-camera";

import { postRFIDCheck, postRFIDUpdate, fetchAllRFIDs } from "../services/api";
import { onTag, start as startRfid, stop as stopRfid } from "../services/native/SeuicRfid";

const PENDING_KEY = "pending_rfids";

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

type Row = { rfid: string; status: string };
type PendingEntry = { rfid: string; location: string; ts: number };

const normalizeEpc = (s: string) => (s || "").replace(/[^0-9a-f]/gi, "").toUpperCase();
// >>> aceita até 64 hex (256 bits). Se quiser sem limite: s.length >= 16
const isLikelyEpc = (s: string) => s.length >= 16 && s.length <= 64;

// helpers de status
const isFoundStatus = (s: string) => /^found/i.test(s?.trim());
const isNotFoundStatus = (s: string) => /^not[\s_-]*found/i.test(s?.trim());
const isPendingStatus = (s: string) => /pending/i.test(s?.trim());

const LAST_N = 30; // quantos EPCs mostrar ao vivo no Speed Mode

export default function RFIDScanScreen() {
  const router = useRouter();

  // render data (somente o que a UI exibe)
  const [visibleRows, setVisibleRows] = useState<Row[]>([]);
  // após Verify, mostramos tudo; durante scan mostramos só os últimos N
  const [showAll, setShowAll] = useState(false);

  const [location, setLocation] = useState("laydown_area");
  const [isOnline, setIsOnline] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [rfidCount, setRfidCount] = useState<number | null>(null);

  // ===== Tablet sem gatilho: botão para ligar/desligar o leitor =====
  const [rfidRunning, setRfidRunning] = useState(true);
  const rfidRunningRef = useRef(true);

  // ===== QR scanner (camera) =====
  const [qrOpen, setQrOpen] = useState(false);
  const [qrTorch, setQrTorch] = useState(false);
  const [cameraKey, setCameraKey] = useState(0);
  const [camPermission, requestCamPermission] = useCameraPermissions();
  const qrLockRef = useRef(false);
  const [qrToast, setQrToast] = useState<string | null>(null);

  // refs de trabalho (não renderizam)
  const isMountedRef = useRef(true);
  const allRfidsSetRef = useRef<Set<string>>(new Set());
  const resultMapRef = useRef<Map<string, Row>>(new Map()); // TODOS os EPCs lidos
  const lastNRef = useRef<string[]>([]); // ordem de chegada p/ Speed Mode
  const uiQueueRef = useRef<Row[]>([]);
  const uiFlushScheduledRef = useRef<boolean>(false);

  // contadores incrementais
  const countsRef = useRef({ found: 0, notFound: 0, scanned: 0 });
  const [counts, setCounts] = useState({ found: 0, notFound: 0, scanned: 0 });

  useEffect(() => {
    isMountedRef.current = true;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem("all_rfids");
        const arr: string[] = raw ? JSON.parse(raw) : [];
        allRfidsSetRef.current = new Set(arr.map(normalizeEpc));
      } catch {}
    })();
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener(async (state) => {
      const online = !!state.isConnected;
      setIsOnline(online);

      if (online) {
        try {
          const rfids = await fetchAllRFIDs();
          allRfidsSetRef.current = new Set((rfids || []).map(normalizeEpc));
          setRfidCount(Array.isArray(rfids) ? rfids.length : null);
        } catch {}

        const pendingRaw = await AsyncStorage.getItem(PENDING_KEY);
        const pending: PendingEntry[] = pendingRaw ? JSON.parse(pendingRaw) : [];
        if (pending.length > 0) {
          Alert.alert(
            "Pending RFIDs",
            `You have ${pending.length} RFIDs stored locally. Do you want to sync them now?`,
            [
              { text: "Discard", style: "destructive", onPress: () => AsyncStorage.removeItem(PENDING_KEY) },
              { text: "Sync", onPress: () => handleSyncAllPending() },
            ]
          );
        }
      }
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    const unsub = onTag(({ epc }) => handleIncomingTag(epc));

    // mantém o fluxo: inicia o leitor ao entrar na tela
    try {
      startRfid();
      rfidRunningRef.current = true;
      setRfidRunning(true);
    } catch {
      rfidRunningRef.current = false;
      setRfidRunning(false);
    }

    return () => {
      unsub();
      try {
        stopRfid();
      } catch {}
    };
  }, []);

  // ---------------- UI batching ----------------
  function scheduleUiFlush() {
    if (uiFlushScheduledRef.current) return;
    uiFlushScheduledRef.current = true;

    const flush = () => {
      if (!isMountedRef.current) return;

      // aplica atualizações acumuladas
      const q = uiQueueRef.current;
      if (q.length) {
        for (const upd of q) {
          const prev = resultMapRef.current.get(upd.rfid);
          if (!prev) {
            resultMapRef.current.set(upd.rfid, upd);
            bumpCounts(null, upd.status);
          } else if (prev.status !== upd.status) {
            resultMapRef.current.set(upd.rfid, { ...prev, status: upd.status });
            bumpCounts(prev.status, upd.status);
          }
        }
        uiQueueRef.current = [];
      }

      // decide o que exibir
      if (showAll) {
        // lista completa (pós-Verify)
        setVisibleRows(Array.from(resultMapRef.current.values()));
      } else {
        // Speed Mode: últimos N EPCs na ordem que chegaram
        const arr: Row[] = [];
        for (let i = Math.max(0, lastNRef.current.length - LAST_N); i < lastNRef.current.length; i++) {
          const key = lastNRef.current[i];
          const row = resultMapRef.current.get(key);
          if (row) arr.push(row);
        }
        setVisibleRows(arr);
      }

      // atualiza contadores exibidos
      setCounts({ ...countsRef.current });
      uiFlushScheduledRef.current = false;
    };

    // @ts-ignore
    if (typeof global.requestAnimationFrame === "function") requestAnimationFrame(flush);
    else setTimeout(flush, 16);
  }

  function bumpCounts(prev: string | null, next: string) {
    // remove efeito do status anterior
    if (prev) {
      if (isFoundStatus(prev)) countsRef.current.found--;
      else if (isNotFoundStatus(prev)) countsRef.current.notFound--;
      else if (prev === "Scanned") countsRef.current.scanned--;
    }
    // aplica novo status
    if (isFoundStatus(next)) countsRef.current.found++;
    else if (isNotFoundStatus(next)) countsRef.current.notFound++;
    else if (next === "Scanned") countsRef.current.scanned++;
  }

  function applyStatuses(rows: Row[]) {
    uiQueueRef.current.push(...rows);
    scheduleUiFlush();
  }

  // --------------- entrada de tag (LEITURA RÁPIDA) ---------------
  function handleIncomingTag(raw: string) {
    const rfid = normalizeEpc(raw);
    if (!rfid || !isLikelyEpc(rfid)) return;

    // já conhecido? evita trabalho
    if (resultMapRef.current.has(rfid)) return;

    // marca como "Scanned" instantâneo e registra ordem de chegada
    lastNRef.current.push(rfid);
    if (lastNRef.current.length > 50000) {
      // proteção contra crescimento infinito (ajuste se quiser)
      lastNRef.current.splice(0, 20000);
    }
    applyStatuses([{ rfid, status: "Scanned" }]);
  }

  // --------------- VERIFY: lote inteiro (online -> offline) ---------------
  async function handleVerify() {
    const rfids = Array.from(resultMapRef.current.keys());
    if (!rfids.length) {
      Alert.alert("Info", "No RFID scanned to verify.");
      return;
    }

    setVerifying(true);
    try {
      if (isOnline) {
        try {
          const res = await postRFIDCheck(rfids);
          if (Array.isArray(res)) {
            const updates = res.map((x: any) => {
              const raw = String(x.status ?? "").trim();
              const status = isFoundStatus(raw) ? "Found"
                : isNotFoundStatus(raw) ? "Not found"
                : (raw || "Found");
              return { rfid: normalizeEpc(x.rfid), status };
            });
            applyStatuses(updates);
            setShowAll(true); // expandimos para mostrar tudo após verificar
            return;
          }
        } catch {}
      }

      // offline fallback com cache local
      const updates = rfids.map((r) => ({
        rfid: r,
        status: allRfidsSetRef.current.has(r) ? "Found (Offline)" : "Not found (Offline)",
      }));
      applyStatuses(updates);
      setShowAll(true);
    } finally {
      setVerifying(false);
    }
  }

  // --------------- fila offline por local ---------------
  async function loadPending(): Promise<PendingEntry[]> {
    try {
      const raw = await AsyncStorage.getItem(PENDING_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }
  async function savePending(entries: PendingEntry[]) {
    await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(entries));
  }
  async function enqueuePendingForSend(rfids: string[], loc: string) {
    const now = Date.now();
    const current = await loadPending();
    const map = new Map<string, PendingEntry>();
    for (const e of current) map.set(e.rfid, e);
    for (const r of rfids) map.set(r, { rfid: r, location: loc, ts: now });
    await savePending(Array.from(map.values()));
  }

  async function handleSyncAllPending() {
    const pending = await loadPending();
    if (!pending.length) {
      Alert.alert("Info", "No pending RFIDs to sync.");
      return;
    }
    if (!isOnline) {
      Alert.alert("Error", "You must be online to sync.");
      return;
    }

    const byLoc = new Map<string, Set<string>>();
    for (const p of pending) {
      const set = byLoc.get(p.location) ?? new Set<string>();
      set.add(p.rfid);
      byLoc.set(p.location, set);
    }

    let totalSynced = 0;
    const stillPending = new Map<string, PendingEntry>(pending.map((p) => [p.rfid, p]));

    for (const [loc, set] of byLoc) {
      const list = Array.from(set);
      if (!list.length) continue;
      try {
        await postRFIDUpdate(list, loc);
        totalSynced += list.length;
        for (const r of list) stillPending.delete(r);
      } catch {}
    }

    const remaining = Array.from(stillPending.values());
    if (remaining.length) {
      await savePending(remaining);
      Alert.alert("Partial sync", `Synced ${totalSynced} RFIDs. ${remaining.length} pending remain.`);
    } else {
      await AsyncStorage.removeItem(PENDING_KEY);
      Alert.alert("Success", `Local RFIDs synced successfully! (${totalSynced})`);
    }
  }

  // --------------- enviar ---------------
  async function handleSend() {
    // envia só Found*
    const found: string[] = [];
    resultMapRef.current.forEach((row, key) => {
      if (isFoundStatus(row.status)) found.push(key);
    });

    if (!found.length) {
      // se só tem Scanned, sugere verificar
      let hasScanned = false;
      resultMapRef.current.forEach((row) => {
        if (row.status === "Scanned") hasScanned = true;
      });
      if (hasScanned) {
        Alert.alert(
          "Verify required",
          "You haven't verified the scanned RFIDs yet.",
          [
            { text: "Cancel", style: "cancel" },
            { text: "Verify now", onPress: () => handleVerify() },
          ]
        );
        return;
      }
      Alert.alert("Warning", "No valid RFID to update.");
      return;
    }

    if (isOnline) {
      try {
        await postRFIDUpdate(found, location);
        const locLabel = LOCATIONS.find((l) => l.value === location)?.label || location;
        Alert.alert("Success", `RFID locations updated to ${locLabel}!`);
      } catch {
        Alert.alert("Error", "Failed to update locations.");
      }
    } else {
      await enqueuePendingForSend(found, location);
      Alert.alert("Offline", "RFIDs saved locally with location. They will sync when online.");
    }
  }

  // --------------- limpar ---------------
  function handleClear() {
    resultMapRef.current.clear();
    lastNRef.current = [];
    uiQueueRef.current = [];
    countsRef.current = { found: 0, notFound: 0, scanned: 0 };
    setCounts({ found: 0, notFound: 0, scanned: 0 });
    setShowAll(false);
    setVisibleRows([]);
  }

  async function handleDownloadRFIDs() {
    if (!isOnline) {
      Alert.alert("Error", "You must be online to download RFIDs.");
      return;
    }
    setDownloading(true);
    try {
      const rfids = await fetchAllRFIDs();
      if (!Array.isArray(rfids)) {
        Alert.alert("Error", "RFID download failed. Invalid server response.");
        setRfidCount(null);
      } else {
        allRfidsSetRef.current = new Set(rfids.map(normalizeEpc));
        setRfidCount(rfids.length);
        Alert.alert("RFIDs", `Downloaded ${rfids.length} RFIDs for offline use!`);
      }
    } catch {
      Alert.alert("Error", "Failed to download RFIDs. Check your connection.");
      setRfidCount(null);
    } finally {
      setDownloading(false);
    }
  }

  // ================== RFID ON/OFF (substitui gatilho físico) ==================
  function handleToggleRfid() {
    try {
      if (rfidRunningRef.current) {
        stopRfid();
        rfidRunningRef.current = false;
        setRfidRunning(false);
      } else {
        startRfid();
        rfidRunningRef.current = true;
        setRfidRunning(true);
      }
    } catch {
      Alert.alert("Error", "Failed to toggle RFID reader.");
    }
  }

  // ================== QR modal ==================
  function showQrToast(msg: string) {
    setQrToast(msg);
    setTimeout(() => {
      if (!isMountedRef.current) return;
      setQrToast((cur) => (cur === msg ? null : cur));
    }, 900);
  }

  async function openQrScanner() {
    try {
      if (!camPermission?.granted) {
        const res = await requestCamPermission();
        if (!res.granted) {
          Alert.alert("Camera", "Camera permission is required to scan QR codes.");
          return;
        }
      }
      qrLockRef.current = false;
      setQrTorch(false);
      setCameraKey((k) => k + 1);
      setQrOpen(true);
    } catch {
      Alert.alert("Camera", "Unable to open camera.");
    }
  }

  function closeQrScanner() {
    setQrOpen(false);
    setQrTorch(false);
    setQrToast(null);
    qrLockRef.current = false;
  }

  function refocusCamera() {
    // remonta a camera para “forçar” foco em alguns Androids
    setCameraKey((k) => k + 1);
    showQrToast("Refocus...");
  }

  function onQrScanned(ev: BarcodeScanningResult) {
    if (!qrOpen) return;
    if (qrLockRef.current) return;

    qrLockRef.current = true;
    setTimeout(() => {
      qrLockRef.current = false;
    }, 450);

    const raw = String((ev as any)?.data ?? "");
    const epc = normalizeEpc(raw);

    if (!epc || !isLikelyEpc(epc)) {
      showQrToast("Invalid QR (needs 16–64 hex chars)");
      return;
    }
    if (resultMapRef.current.has(epc)) {
      showQrToast("Already scanned");
      return;
    }

    // adiciona na lista respeitando o mesmo fluxo "Scanned"
    handleIncomingTag(epc);
    showQrToast("Added");

    // opcional: manter aberto para escanear vários; se quiser fechar ao primeiro, descomente:
    // closeQrScanner();
  }

  // -------- header que rola --------
  const ListHeader = (
    <View>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="chevron-back" size={18} color={theme.text} />
        </Pressable>

        <Text style={styles.headerTitle}>RFID Scanner (Speed Mode)</Text>

        {/* Ações do lado direito (não quebram seu fluxo) */}
        <View style={styles.headerActions}>
          {/* Botão para ligar/desligar o RFID (tablet sem gatilho) */}
          <Pressable
            onPress={handleToggleRfid}
            style={[styles.iconBtn, rfidRunning ? styles.iconBtnOn : null]}
          >
            <Ionicons
              name={rfidRunning ? "radio" : "radio-outline"}
              size={18}
              color={theme.text}
            />
          </Pressable>

          {/* Botão QR */}
          <Pressable onPress={openQrScanner} style={styles.iconBtn}>
            <Ionicons name="qr-code-outline" size={18} color={theme.text} />
          </Pressable>
        </View>
      </View>

      <View style={{ padding: 10 }}>
        <Pressable
          onPress={handleDownloadRFIDs}
          style={[styles.downloadBtn, downloading && { opacity: 0.7 }]}
          disabled={downloading}
        >
          <Ionicons name="cloud-download-outline" size={16} color={theme.text} />
          <Text style={styles.downloadBtnText}>
            {downloading ? "Downloading RFIDs..." : "Download registered RFIDs"}
          </Text>
          {downloading && <ActivityIndicator size="small" color={theme.text} style={{ marginLeft: 8 }} />}
        </Pressable>

        {rfidCount !== null && (
          <Text style={{ fontSize: 12, color: theme.text, marginBottom: 8 }}>
            {rfidCount} RFIDs downloaded for offline use
          </Text>
        )}

        <Pressable onPress={handleSyncAllPending} style={styles.downloadBtn}>
          <Ionicons name="cloud-upload-outline" size={16} color={theme.text} />
          <Text style={styles.downloadBtnText}>Sync pending RFIDs</Text>
        </Pressable>
      </View>

      <View style={styles.locationContainer}>
        {LOCATIONS.map((loc) => (
          <Pressable
            key={loc.value}
            onPress={() => setLocation(loc.value)}
            style={[styles.locationBtn, location === loc.value && styles.locationBtnActive]}
          >
            <Text style={[styles.locationText, location === loc.value && styles.locationTextActive]}>
              {loc.label}
            </Text>
          </Pressable>
        ))}
      </View>

      <View style={styles.totalsBar}>
        <Text style={styles.totalsText}>Found: {counts.found}</Text>
        <Text style={styles.totalsText}>Not found: {counts.notFound}</Text>
        <Text style={styles.totalsText}>Scanned: {counts.scanned}</Text>
        <Text style={styles.totalsText}>Total: {counts.found + counts.notFound + counts.scanned}</Text>
      </View>

      {!showAll && (
        <View style={{ alignItems: "center", marginBottom: 8 }}>
          <Text style={{ fontSize: 12, color: theme.text }}>
            Showing last {Math.min(LAST_N, lastNRef.current.length)} tags (Speed Mode)
          </Text>
        </View>
      )}
    </View>
  );

  return (
    <View style={styles.screen}>
      <FlatList
        data={visibleRows}
        keyExtractor={(item) => item.rfid}
        ListHeaderComponent={ListHeader}
        contentContainerStyle={{ padding: 14, paddingBottom: 120 }}
        renderItem={({ item }) => {
          const s = item.status;
          const isFound = isFoundStatus(s);
          const notFound = isNotFoundStatus(s);
          const pending = isPendingStatus(s);
          const scanned = s === "Scanned";
          return (
            <View style={styles.row}>
              <Text style={styles.rfid}>{item.rfid}</Text>
              {scanned ? (
                <Ionicons name="radio-outline" size={18} />
              ) : isFound ? (
                <Ionicons name="checkmark-circle" size={18} color="#0A8754" />
              ) : pending ? (
                <Ionicons name="time-outline" size={18} color="#FF9F1C" />
              ) : notFound ? (
                <Ionicons name="close-circle" size={18} color="#E63946" />
              ) : (
                <Ionicons name="help-circle" size={18} color="#999" />
              )}
            </View>
          );
        }}
        ListEmptyComponent={
          <View style={{ alignItems: "center", marginTop: 40 }}>
            <Ionicons name="radio-outline" size={42} color={theme.border} />
            <Text style={{ marginTop: 8, color: theme.text, fontWeight: "700", fontSize: 12 }}>
              No RFID scanned yet
            </Text>
          </View>
        }
        initialNumToRender={20}
        maxToRenderPerBatch={30}
        updateCellsBatchingPeriod={16}
        windowSize={7}
        removeClippedSubviews
        getItemLayout={(_, i) => ({ length: 48, offset: 48 * i, index: i })}
      />

      {/* sticky bottom bar (mantém seu fluxo Clear / Verify / Send) */}
      <View style={styles.stickyBar}>
        <Pressable onPress={handleClear} style={styles.stickyBtnDark}>
          <Ionicons name="trash-outline" size={14} color={theme.blackText} />
          <Text style={styles.stickyDarkText}>Clear</Text>
        </Pressable>

        <Pressable
          onPress={handleVerify}
          style={[styles.stickyBtnLight, verifying && { opacity: 0.6 }]}
          disabled={verifying}
        >
          <Ionicons name="search-outline" size={14} color={theme.text} />
          <Text style={styles.stickyLightText}>{verifying ? "Verifying..." : "Verify"}</Text>
        </Pressable>

        <Pressable onPress={handleSend} style={styles.stickyBtnYellow}>
          <Ionicons name="cloud-upload-outline" size={14} color={theme.text} />
          <Text style={styles.stickyYellowText}>Send</Text>
        </Pressable>
      </View>

      {/* ================== QR MODAL ================== */}
      <Modal visible={qrOpen} animationType="slide" onRequestClose={closeQrScanner}>
        <View style={styles.qrModal}>
          <View style={styles.qrTopBar}>
            <Pressable onPress={closeQrScanner} style={styles.qrTopBtn}>
              <Ionicons name="close" size={18} color={theme.text} />
            </Pressable>

            <Text style={styles.qrTitle}>Scan QR Code</Text>

            <View style={{ flexDirection: "row", gap: 8 }}>
              <Pressable onPress={refocusCamera} style={styles.qrTopBtn}>
                <Ionicons name="locate-outline" size={18} color={theme.text} />
              </Pressable>

              <Pressable
                onPress={() => setQrTorch((v) => !v)}
                style={[styles.qrTopBtn, qrTorch && { borderColor: theme.black }]}
              >
                <Ionicons name={qrTorch ? "flash" : "flash-outline"} size={18} color={theme.text} />
              </Pressable>
            </View>
          </View>

          <View style={styles.qrCameraWrap}>
            {!camPermission ? (
              <View style={styles.qrLoading}>
                <ActivityIndicator size="large" color={theme.text} />
                <Text style={styles.qrHelpText}>Loading camera permission...</Text>
              </View>
            ) : !camPermission.granted ? (
              <View style={styles.qrLoading}>
                <Ionicons name="camera-outline" size={34} color={theme.border} />
                <Text style={styles.qrHelpText}>Camera permission is required</Text>
                <Pressable onPress={requestCamPermission} style={styles.qrGrantBtn}>
                  <Text style={styles.qrGrantBtnText}>Grant permission</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <CameraView
                  key={cameraKey}
                  style={styles.qrCamera}
                  facing="back"
                  zoom={0}
                  enableTorch={qrTorch}
                  // autofocus no expo-camera é mais efetivo no iOS; no Android pode ser ignorado
                  autofocus={Platform.OS === "ios" ? "on" : undefined}
                  barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                  onBarcodeScanned={onQrScanned}
                />

                {/* Overlay / frame */}
                <View pointerEvents="none" style={styles.qrOverlay}>
                  <View style={styles.qrFrame} />
                  <Text style={styles.qrHint}>Keep some distance and add light if blurry</Text>
                  <Text style={styles.qrSubHint}>Accepted: EPC-like (16–64 hex chars)</Text>

                  {qrToast ? (
                    <View style={styles.qrToast}>
                      <Text style={styles.qrToastText}>{qrToast}</Text>
                    </View>
                  ) : null}
                </View>
              </>
            )}
          </View>

          <View style={styles.qrFooter}>
            <Text style={styles.qrFooterText}>
              Each scan adds the tag to the list as <Text style={{ fontWeight: "900" }}>Scanned</Text>.
            </Text>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },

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
  headerActions: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  iconBtn: {
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: theme.surface2,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: theme.border,
  },
  iconBtnOn: {
    backgroundColor: theme.accentYellow,
    borderColor: theme.black,
  },

  locationContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    paddingHorizontal: 10,
    paddingBottom: 10,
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
    height: 48,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 10,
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
  stickyBtnDark: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 4,
    backgroundColor: theme.black,
    borderRadius: 8,
    paddingVertical: 8,
  },
  stickyDarkText: { fontSize: 11, color: theme.blackText, fontWeight: "800" },

  stickyBtnLight: {
    flex: 1,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 4,
    backgroundColor: theme.surface2,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingVertical: 8,
  },
  stickyLightText: { fontSize: 11, color: theme.text, fontWeight: "800" },

  stickyBtnYellow: {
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

  downloadBtn: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: theme.surface2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.border,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginBottom: 8,
  },
  downloadBtnText: {
    marginLeft: 8,
    fontSize: 13,
    fontWeight: "700",
    color: theme.text,
  },

  totalsBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 6,
    backgroundColor: theme.surface2,
    borderRadius: 8,
    marginHorizontal: 10,
    marginBottom: 10,
  },
  totalsText: {
    fontSize: 12,
    fontWeight: "700",
    color: theme.text,
  },

  // ===== QR modal =====
  qrModal: { flex: 1, backgroundColor: "#000" },
  qrTopBar: {
    height: 56,
    backgroundColor: theme.surface,
    borderBottomWidth: 1,
    borderBottomColor: theme.border,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  qrTopBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: theme.surface2,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: "center",
    justifyContent: "center",
  },
  qrTitle: { fontSize: 14, fontWeight: "900", color: theme.text },

  qrCameraWrap: { flex: 1, position: "relative" },
  qrCamera: { flex: 1 },

  qrOverlay: {
    position: "absolute",
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  qrFrame: {
    width: 240,
    height: 240,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: theme.accentYellow,
    backgroundColor: "rgba(0,0,0,0.12)",
  },
  qrHint: { marginTop: 14, color: "#fff", fontSize: 13, fontWeight: "800" },
  qrSubHint: { marginTop: 6, color: "rgba(255,255,255,0.85)", fontSize: 11, fontWeight: "700" },

  qrFooter: {
    padding: 12,
    backgroundColor: theme.surface,
    borderTopWidth: 1,
    borderTopColor: theme.border,
  },
  qrFooterText: { color: theme.text, fontSize: 12, fontWeight: "700" },

  qrLoading: {
    flex: 1,
    backgroundColor: theme.bg,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  qrHelpText: {
    marginTop: 10,
    color: theme.text,
    fontSize: 12,
    fontWeight: "800",
    textAlign: "center",
  },
  qrGrantBtn: {
    marginTop: 12,
    backgroundColor: theme.accentYellow,
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: theme.black,
  },
  qrGrantBtnText: { color: theme.black, fontSize: 12, fontWeight: "900" },

  qrToast: {
    position: "absolute",
    bottom: 90,
    backgroundColor: "rgba(0,0,0,0.75)",
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.2)",
  },
  qrToastText: { color: "#fff", fontSize: 12, fontWeight: "900" },
});
