import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { api, apiBaseUrl } from "../api.js";
import type {
  Account, Reconciliation, InspectResult, ImportBatch, MatchingRun, ReportSummary,
  InvestigationCase, InvestigationDetail, MatchingResultRow, ImportRow,
} from "../types.js";

export type SettleController = ReturnType<typeof useSettleController>;

/**
 * Owns SETTLE's page state and application workflows.
 * Components consume this controller; they do not perform network requests
 * or coordinate cross-feature refreshes themselves.
 */
export function useSettleController() {

  const [account, setAccount] = useState<Account | null>(null);
  const [mode, setMode] = useState<"login" | "register">("register");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Memeriksa sesi…");
  const [reconciliations, setReconciliations] = useState<Reconciliation[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [newName, setNewName] = useState("");
  const [source, setSource] = useState<"POS" | "XENDIT">("POS");
  const [file, setFile] = useState<File | null>(null);
  const [delimiter, setDelimiter] = useState("," );
  const [headerMode, setHeaderMode] = useState<"present" | "absent">("present");
  const [inspection, setInspection] = useState<InspectResult | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [kindMapText, setKindMapText] = useState("");
  const [statusMapText, setStatusMapText] = useState("");
  const [decimalSeparator, setDecimalSeparator] = useState<"." | ",">(".");
  const [groupSeparator, setGroupSeparator] = useState<"" | "," | "." | " " | "_">("");
  const [sourceTimezone, setSourceTimezone] = useState("");
  const [batch, setBatch] = useState<ImportBatch | null>(null);
  const [batchHistory, setBatchHistory] = useState<ImportBatch[]>([]);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [rowFilter, setRowFilter] = useState("ALL");
  const [matchingRuns, setMatchingRuns] = useState<MatchingRun[]>([]);
  const [selectedMatchingRun, setSelectedMatchingRun] = useState<MatchingRun | null>(null);
  const [matchingResults, setMatchingResults] = useState<MatchingResultRow[]>([]);
  const [matchingPage, setMatchingPage] = useState(1);
  const [matchingPageCount, setMatchingPageCount] = useState(0);
  const [investigationCases, setInvestigationCases] = useState<InvestigationCase[]>([]);
  const [selectedInvestigation, setSelectedInvestigation] = useState<InvestigationDetail | null>(null);
  const [investigationNote, setInvestigationNote] = useState("");
  const [resolutionCode, setResolutionCode] = useState("OTHER");
  const [resolutionNote, setResolutionNote] = useState("");
  const [reportSummary, setReportSummary] = useState<ReportSummary | null>(null);

  async function loadBatchHistory(reconciliationId = selectedId) {
    if (!reconciliationId) { setBatchHistory([]); return; }
    const result = await api(`/api/reconciliations/${reconciliationId}/imports`) as unknown as { data: ImportBatch[] };
    setBatchHistory(result.data);
  }


  async function loadMatchingRuns(reconciliationId = selectedId) {
    if (!reconciliationId) { setMatchingRuns([]); setSelectedMatchingRun(null); setMatchingResults([]); setInvestigationCases([]); setSelectedInvestigation(null); setReportSummary(null); return; }
    const result = await api("/api/reconciliations/" + reconciliationId + "/matching-runs") as unknown as { data: MatchingRun[] };
    setMatchingRuns(result.data);
  }

  async function loadMatchingPage(runId: string, page: number) {
    if (!selectedId) return;
    const result = await api("/api/reconciliations/" + selectedId + "/matching-runs/" + runId + "/results?page=" + page + "&pageSize=100") as unknown as {
      data: MatchingResultRow[];
      pagination: { page: number; pageSize: number; total: number; pageCount: number };
    };
    setMatchingResults(result.data);
    setMatchingPage(result.pagination.page);
    setMatchingPageCount(result.pagination.pageCount);
  }

  async function openMatchingRun(runId: string) {
    if (!selectedId) return;
    try {
      const run = matchingRuns.find((item) => item.id === runId);
      if (run) setSelectedMatchingRun(run);
      await loadMatchingPage(runId, 1);
      await loadInvestigationCases(selectedId);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Gagal membuka hasil matching."); }
  }

  async function runMatching() {
    if (!selectedId) return;
    setBusy(true); setMessage("");
    try {
      const result = await api("/api/reconciliations/" + selectedId + "/matching-runs", {
        method: "POST", headers: { "Content-Type": "application/json" },
      }) as unknown as { data: MatchingRun };
      setSelectedMatchingRun(result.data);
      await loadMatchingPage(result.data.id, 1);
      await loadMatchingRuns(selectedId);
      await loadInvestigationCases(selectedId);
      await loadReportSummary(selectedId);
      setMessage("Matching selesai. Hasil disimpan sebagai snapshot; transaksi sumber tidak diubah.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Matching gagal dijalankan."); }
    finally { setBusy(false); }
  }



  async function loadReportSummary(reconciliationId = selectedId) {
    if (!reconciliationId) { setReportSummary(null); return; }
    const result = await api("/api/reconciliations/" + reconciliationId + "/reports/summary") as unknown as { data: ReportSummary };
    setReportSummary(result.data);
  }

  async function exportTransactionsCsv() {
    if (!selectedId) return;
    setBusy(true);
    try {
      const response = await fetch(apiBaseUrl + "/api/reconciliations/" + selectedId + "/reports/transactions.csv", { credentials: "include" });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({})) as { error?: { message?: string } };
        throw new Error(payload.error?.message ?? "Ekspor gagal.");
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl; anchor.download = "settle-reconciliation-" + selectedId + ".csv";
      document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(objectUrl);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Ekspor gagal."); }
    finally { setBusy(false); }
  }

  async function loadInvestigationCases(reconciliationId = selectedId) {
    if (!reconciliationId) { setInvestigationCases([]); setSelectedInvestigation(null); return; }
    const result = await api("/api/reconciliations/" + reconciliationId + "/investigations") as unknown as { data: InvestigationCase[] };
    setInvestigationCases(result.data);
  }

  async function openInvestigation(caseId: string) {
    if (!selectedId) return;
    try {
      const result = await api("/api/reconciliations/" + selectedId + "/investigations/" + caseId) as unknown as { data: InvestigationDetail };
      setSelectedInvestigation(result.data);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Gagal membuka investigasi."); }
  }

  async function createInvestigation(matchResultId: string) {
    if (!selectedId) return;
    setBusy(true);
    try {
      const result = await api("/api/reconciliations/" + selectedId + "/investigations", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ matchResultId }),
      }) as unknown as { data: InvestigationCase };
      await loadInvestigationCases(selectedId);
      await loadReportSummary(selectedId);
      await openInvestigation(result.data.id);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Gagal membuat kasus investigasi.");
      await loadInvestigationCases(selectedId);
    } finally { setBusy(false); }
  }

  async function addInvestigationNote() {
    if (!selectedId || !selectedInvestigation || !investigationNote.trim()) return;
    setBusy(true);
    try {
      await api("/api/reconciliations/" + selectedId + "/investigations/" + selectedInvestigation.id + "/notes", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note: investigationNote }),
      });
      setInvestigationNote("");
      await openInvestigation(selectedInvestigation.id);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Gagal menambahkan catatan."); }
    finally { setBusy(false); }
  }

  async function changeInvestigationStatus(status: "OPEN" | "UNDER_INVESTIGATION") {
    if (!selectedId || !selectedInvestigation) return;
    setBusy(true);
    try {
      await api("/api/reconciliations/" + selectedId + "/investigations/" + selectedInvestigation.id + "/status", {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }),
      });
      await openInvestigation(selectedInvestigation.id);
      await loadInvestigationCases(selectedId);
      await loadReportSummary(selectedId);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Gagal mengubah status kasus."); }
    finally { setBusy(false); }
  }

  async function resolveInvestigation() {
    if (!selectedId || !selectedInvestigation || resolutionNote.trim().length < 10) return;
    setBusy(true);
    try {
      await api("/api/reconciliations/" + selectedId + "/investigations/" + selectedInvestigation.id + "/resolve", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resolutionCode, note: resolutionNote }),
      });
      setResolutionNote("");
      await openInvestigation(selectedInvestigation.id);
      await loadInvestigationCases(selectedId);
      await loadReportSummary(selectedId);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Gagal menyelesaikan investigasi."); }
    finally { setBusy(false); }
  }

  async function loadReconciliations() {
    const result = await api("/api/reconciliations") as { data: Reconciliation[] };
    setReconciliations(result.data);
    if (!selectedId && result.data[0]) {
      setSelectedId(result.data[0].id);
      await loadBatchHistory(result.data[0].id);
      await loadMatchingRuns(result.data[0].id);
      await loadInvestigationCases(result.data[0].id);
      await loadReportSummary(result.data[0].id);
    }
  }

  useEffect(() => {
    api("/api/auth/me")
      .then(async (payload) => {
        setAccount(payload as Account);
        setMessage("");
        const result = await api("/api/reconciliations") as { data: Reconciliation[] };
        setReconciliations(result.data);
        if (result.data[0]) {
          setSelectedId(result.data[0].id);
          await loadBatchHistory(result.data[0].id);
          await loadMatchingRuns(result.data[0].id);
          await loadInvestigationCases(result.data[0].id);
          await loadReportSummary(result.data[0].id);
        }
      })
      .catch(() => setMessage(""));
  }, []);

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const payload = await api(`/api/auth/${mode}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      }) as Account;
      setAccount(payload); setPassword("");
      await loadReconciliations();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Terjadi kesalahan."); }
    finally { setBusy(false); }
  }

  async function logout() {
    try { await api("/api/auth/logout", { method: "POST" }); }
    finally {
      setAccount(null); setMode("login"); setReconciliations([]); setSelectedId("");
      setBatch(null); setRows([]); setBatchHistory([]); setInspection(null); setMatchingRuns([]); setSelectedMatchingRun(null); setMatchingResults([]); setInvestigationCases([]); setSelectedInvestigation(null); setReportSummary(null);
    }
  }

  async function createReconciliation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const result = await api("/api/reconciliations", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName }),
      }) as { data: Reconciliation };
      setReconciliations((current) => [result.data, ...current]);
      setSelectedId(result.data.id); setNewName("");
      setBatch(null); setRows([]); setMatchingRuns([]); setSelectedMatchingRun(null); setMatchingResults([]); setInvestigationCases([]); setSelectedInvestigation(null); setReportSummary(null);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Gagal membuat rekonsiliasi."); }
    finally { setBusy(false); }
  }

  function resetFile(next: File | null) {
    setFile(next); setInspection(null); setBatch(null); setRows([]);
    setMapping({}); setMessage("");
  }

  function uploadHeaders() {
    if (!file) throw new Error("Pilih file CSV terlebih dahulu.");
    return {
      "Content-Type": "application/octet-stream",
      "X-Import-Source": source,
      "X-Csv-Delimiter": delimiter === "\t" ? "tab" : delimiter,
      "X-Csv-Header": headerMode,
      "X-Import-File-Name": encodeURIComponent(file.name),
    };
  }

  async function inspectFile() {
    if (!selectedId || !file) { setMessage("Pilih rekonsiliasi dan file CSV terlebih dahulu."); return; }
    setBusy(true); setMessage(""); setInspection(null); setBatch(null); setRows([]);
    try {
      const result = await api(`/api/reconciliations/${selectedId}/imports/inspect`, {
        method: "POST", headers: uploadHeaders(), body: file,
      }) as { data: InspectResult };
      setInspection(result.data);
      if (source === "XENDIT") setMessage("Struktur file berhasil dibaca. Lanjutkan ke preview.");
      else setMessage("Header terbaca. Petakan kolom POS secara eksplisit sebelum preview.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Gagal memeriksa file."); }
    finally { setBusy(false); }
  }

  async function loadRows(batchId: string, filter = rowFilter) {
    if (!selectedId) return;
    const query = new URLSearchParams({ page: "1", pageSize: "100" });
    if (filter !== "ALL") query.set("outcome", filter);
    const result = await api(`/api/reconciliations/${selectedId}/imports/${batchId}/rows?${query}`) as { data: ImportRow[] };
    setRows(result.data);
  }

  async function openBatch(batchId: string) {
    if (!selectedId) return;
    try {
      const result = await api(`/api/reconciliations/${selectedId}/imports/${batchId}`) as unknown as { data: ImportBatch };
      setBatch(result.data);
      setRowFilter("ALL");
      await loadRows(batchId, "ALL");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Gagal membuka batch."); }
  }


  async function confirmBatch(batchId: string) {
    if (!selectedId) return;
    if (!window.confirm("Simpan seluruh baris ACCEPTED ke transaksi rekonsiliasi? Baris NEEDS_REVIEW dan REJECTED tidak akan disimpan.")) return;
    setBusy(true); setMessage("");
    try {
      const result = await api("/api/reconciliations/" + selectedId + "/imports/" + batchId + "/confirm", {
        method: "POST", headers: { "Content-Type": "application/json" },
      }) as { data: { persistedCount: number }; replayed?: boolean };
      setMessage(result.data.persistedCount + " transaksi berhasil dikonfirmasi" + (result.replayed ? " (permintaan sebelumnya sudah diproses)" : "") + ".");
      await openBatch(batchId);
      await loadBatchHistory(selectedId);
      await loadReportSummary(selectedId);
    } catch (error) { setMessage(error instanceof Error ? error.message : "Gagal mengonfirmasi import."); }
    finally { setBusy(false); }
  }

  async function createPreview() {
    if (!selectedId || !file || !inspection) { setMessage("Periksa file terlebih dahulu."); return; }
    setBusy(true); setMessage(""); setBatch(null); setRows([]);
    try {
      const headers = uploadHeaders() as Record<string, string>;
      headers["Idempotency-Key"] = crypto.randomUUID();
      if (source === "POS") {
        const kindMap = JSON.parse(kindMapText) as Record<string, string>;
        const statusMap = statusMapText.trim() ? JSON.parse(statusMapText) as Record<string, string> : undefined;
        const columns = Object.fromEntries(Object.entries(mapping).filter(([, value]) => value.trim() !== ""));
        const posMapping = {
          mappingVersion: "1",
          columns,
          valueMaps: { transactionKind: kindMap, ...(statusMap ? { transactionStatus: statusMap } : {}) },
          decimal: { decimalSeparator, ...(groupSeparator ? { groupSeparator } : {}) },
          ...(sourceTimezone.trim() ? { sourceTimezone: sourceTimezone.trim() } : {}),
        };
        headers["X-Pos-Mapping"] = encodeURIComponent(JSON.stringify(posMapping));
      }
      const result = await api(`/api/reconciliations/${selectedId}/imports/preview`, {
        method: "POST", headers, body: file,
      }) as { data: ImportBatch };
      setBatch(result.data);
      await loadRows(result.data.id, "ALL");
      await loadBatchHistory(selectedId);
      setMessage("Preview berhasil disimpan. Belum ada transaksi yang dimasukkan ke ledger.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Gagal membuat preview."); }
    finally { setBusy(false); }
  }


  return {
    account,
    setAccount,
    mode,
    setMode,
    email,
    setEmail,
    password,
    setPassword,
    busy,
    setBusy,
    message,
    setMessage,
    reconciliations,
    setReconciliations,
    selectedId,
    setSelectedId,
    newName,
    setNewName,
    source,
    setSource,
    file,
    setFile,
    delimiter,
    setDelimiter,
    headerMode,
    setHeaderMode,
    inspection,
    setInspection,
    mapping,
    setMapping,
    kindMapText,
    setKindMapText,
    statusMapText,
    setStatusMapText,
    decimalSeparator,
    setDecimalSeparator,
    groupSeparator,
    setGroupSeparator,
    sourceTimezone,
    setSourceTimezone,
    batch,
    setBatch,
    batchHistory,
    setBatchHistory,
    rows,
    setRows,
    rowFilter,
    setRowFilter,
    matchingRuns,
    setMatchingRuns,
    selectedMatchingRun,
    setSelectedMatchingRun,
    matchingResults,
    setMatchingResults,
    matchingPage,
    setMatchingPage,
    matchingPageCount,
    setMatchingPageCount,
    investigationCases,
    setInvestigationCases,
    selectedInvestigation,
    setSelectedInvestigation,
    investigationNote,
    setInvestigationNote,
    resolutionCode,
    setResolutionCode,
    resolutionNote,
    setResolutionNote,
    reportSummary,
    setReportSummary,
    loadBatchHistory,
    loadMatchingRuns,
    loadMatchingPage,
    openMatchingRun,
    runMatching,
    loadReportSummary,
    exportTransactionsCsv,
    loadInvestigationCases,
    openInvestigation,
    createInvestigation,
    addInvestigationNote,
    changeInvestigationStatus,
    resolveInvestigation,
    loadReconciliations,
    submitAuth,
    logout,
    createReconciliation,
    resetFile,
    inspectFile,
    loadRows,
    openBatch,
    confirmBatch,
    createPreview
  };
}
