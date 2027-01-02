import { FormEvent, useEffect, useState } from "react";

type Account = { user: { id: string; email: string }; workspace: { id: string; name: string } };
type Reconciliation = { id: string; name: string; createdAt: string };
type InspectResult = {
  headers: string[] | null;
  sampleRows: { rowNumber: number; values: string[] }[];
  rowCount: number;
  bytesRead: number;
  detection: { delimiter: string | null; lineEnding: string; bom: boolean };
};
type ImportBatch = {
  id: string; source: string; status: string; originalFileName: string; rowCount: number;
  acceptedCount: number; reviewCount: number; rejectedCount: number; expiresAt: string | null; createdAt: string;
};
type MatchingRun = { id: string; ruleVersion: string; posTransactionCount: number; xenditTransactionCount: number; matchedCount: number; unmatchedCount: number; discrepancyCount: number; ambiguousCount: number; startedAt: string; completedAt: string };
type ReportSummary = { totalTransactions: number; legacyExcludedCount: number; totals: { source: string; currency: string | null; transactionKind: string | null; transactionStatus: string | null; transactionCount: number; amountCount: number; invalidAmountCount: number; totalAmount: string | null }[]; latestMatchingRun: MatchingRun | null; investigations: { status: string; count: number }[] };
type InvestigationCase = { id: string; matchResultId: string; status: string; resolutionCode: string | null; resolutionNote: string | null; resolvedAt: string | null; createdAt: string };
type InvestigationDetail = InvestigationCase & { events: { id: string; eventType: string; fromStatus: string | null; toStatus: string | null; note: string | null; resolutionCode: string | null; createdAt: string; actor: { email: string } }[]; matchResult: { status: string; ruleVersion: string; evidence: unknown } };
type MatchingResultRow = { id: string; posTransactionId: string | null; xenditTransactionId: string | null; status: string; evidence: { reference: string | null; reason: string; comparison?: { currency: { pos: string | null; provider: string | null }; amount: { pos: string | null; provider: string | null }; settlementStatus: string | null } } };
type ImportRow = {
  id: string; rowNumber: number; outcome: string; rawData: Record<string, string>;
  canonicalData: unknown; diagnostics: { code: string; severity: string; message: string; suggestedCorrection: string | null }[];
};
const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? "";
const fieldLabels: Record<string, string> = {
  sourceRecordId: "ID pembayaran sumber", reference: "Reference / order ID", amount: "Nominal pembayaran",
  currency: "Mata uang", transactionKind: "Jenis transaksi", transactionStatus: "Status transaksi",
  createdAt: "Waktu dibuat", paymentAt: "Waktu pembayaran",
};

export default function App() {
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

  async function api(path: string, init: RequestInit = {}) {
    const response = await fetch(`${apiBaseUrl}${path}`, { credentials: "include", ...init });
    const payload = await response.json().catch(() => ({})) as {
      data?: unknown; error?: { message?: string; code?: string }; pagination?: unknown;
    };
    if (!response.ok) throw new Error(payload.error?.message ?? "Permintaan gagal.");
    return payload;
  }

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

  return <main className="shell">
    <header className="topbar">
      <a className="brand" href="/">SETTLE<span>.</span></a>
      <div className="top-actions">
        <span className="environment">PAYMENT RECONCILIATION</span>
        {account && <button className="quiet-button" onClick={logout}>Keluar</button>}
      </div>
    </header>
    {!account ? <>
      <section className="intro">
        <p className="eyebrow">FINANCIAL OPERATIONS</p>
        <h1>Rekonsiliasi yang jelas. Keputusan yang dapat ditelusuri.</h1>
        <p className="lead">Bandingkan data pembayaran POS dengan laporan provider melalui proses import yang tervalidasi dan dapat diaudit.</p>
      </section>
      <section className="auth-panel">
        <p className="eyebrow">AKUN SETTLE</p><h2>{mode === "register" ? "Buat akun" : "Masuk ke SETTLE"}</h2>
        <p className="muted">{mode === "register" ? "Pendaftaran membuat workspace pribadi." : "Gunakan kredensial akun SETTLE."}</p>
        <form onSubmit={submitAuth}>
          <label htmlFor="email">Email</label><input id="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
          <label htmlFor="password">Password</label><input id="password" type="password" autoComplete={mode === "register" ? "new-password" : "current-password"} minLength={10} maxLength={72} required value={password} onChange={(event) => setPassword(event.target.value)} />
          <button className="button" disabled={busy}>{busy ? "Memproses…" : mode === "register" ? "Buat akun" : "Masuk"}</button>
          {message && <p className="form-message" role="status">{message}</p>}
        </form>
        <button className="text-button" onClick={() => { setMode(mode === "register" ? "login" : "register"); setMessage(""); }}>
          {mode === "register" ? "Sudah punya akun? Masuk" : "Belum punya akun? Daftar"}
        </button>
      </section>
    </> : <>
      <section className="dashboard-heading">
        <div><p className="eyebrow">WORKSPACE / {account.workspace.name.toUpperCase()}</p><h1>Import transaksi</h1><p className="lead">Siapkan data POS dan Xendit untuk proses rekonsiliasi.</p></div>
      </section>
      <section className="workspace-grid">
        <aside className="sidebar-panel">
          <div className="panel-heading"><div><p className="eyebrow">WORKSPACE</p><h2>Rekonsiliasi</h2></div><span className="count">{reconciliations.length}</span></div>
          <form className="create-form" onSubmit={createReconciliation}>
            <input aria-label="Nama rekonsiliasi baru" placeholder="Nama rekonsiliasi baru" required maxLength={100} value={newName} onChange={(event) => setNewName(event.target.value)} />
            <button className="button compact" disabled={busy}>Buat</button>
          </form>
          <div className="reconciliation-list">
            {reconciliations.map((item) => <button key={item.id} className={item.id === selectedId ? "reconciliation-item active" : "reconciliation-item"} onClick={() => { setSelectedId(item.id); setBatch(null); setRows([]); setInspection(null); void loadBatchHistory(item.id); void loadMatchingRuns(item.id); void loadInvestigationCases(item.id); void loadReportSummary(item.id); setSelectedMatchingRun(null); setMatchingResults([]); setSelectedInvestigation(null); }}>
              <span>{item.name}</span><small>{new Date(item.createdAt).toLocaleDateString("id-ID")}</small>
            </button>)}
            {reconciliations.length === 0 && <p className="muted small">Belum ada rekonsiliasi. Buat satu untuk memulai.</p>}
          </div>
        </aside>
        <section className="main-panel">
          {!selectedId ? <div className="empty-state"><h2>Mulai dari rekonsiliasi</h2><p>Buat rekonsiliasi baru di panel kiri.</p></div> : <>
            <div className="panel-heading"><div><p className="eyebrow">IMPORT WORKFLOW / STEP 01</p><h2>Unggah file transaksi</h2></div><span className="status-pill">STAGING</span></div>
            {batchHistory.length > 0 && <div className="import-history">
              <div className="section-title"><h3>Import sebelumnya</h3><span>20 batch terbaru</span></div>
              {batchHistory.map((item) => <button key={item.id} className="history-item" onClick={() => openBatch(item.id)}>
                <span><strong>{item.originalFileName}</strong><small>{item.source} · {new Date(item.createdAt).toLocaleString("id-ID")}</small></span>
                <span className="history-counts">{item.acceptedCount}/{item.rowCount} accepted</span>
              </button>)}
            </div>}
            <div className="form-grid">
              <div><label htmlFor="source">Sumber data</label><select id="source" value={source} onChange={(event) => { setSource(event.target.value as "POS" | "XENDIT"); setInspection(null); setBatch(null); setRows([]); }}><option value="POS">POS / sumber eksternal</option><option value="XENDIT">Xendit Transactions Report</option></select></div>
              <div><label htmlFor="delimiter">Pemisah kolom</label><select id="delimiter" value={delimiter} onChange={(event) => { setDelimiter(event.target.value); setInspection(null); setBatch(null); }}><option value=",">Koma (,)</option><option value=";">Titik koma (;)</option><option value="|">Pipe (|)</option><option value="\t">Tab</option></select></div>
              <div><label htmlFor="header-mode">Baris header</label><select id="header-mode" value={headerMode} onChange={(event) => { setHeaderMode(event.target.value as "present" | "absent"); setInspection(null); setBatch(null); }}><option value="present">Ada header</option><option value="absent">Tanpa header</option></select></div>
              <div><label htmlFor="csv-file">File CSV (maks. 10 MiB)</label><input id="csv-file" type="file" accept=".csv,text/csv" onChange={(event) => resetFile(event.target.files?.[0] ?? null)} /></div>
            </div>
            {file && <p className="file-meta">{file.name} · {(file.size / 1024).toFixed(1)} KiB</p>}
            <button className="button" disabled={busy || !file} onClick={inspectFile}>{busy ? "Memproses…" : "Periksa struktur file"}</button>
            {inspection && <div className="inspection">
              <div className="section-title"><h3>Hasil pemeriksaan</h3><span>{inspection.rowCount.toLocaleString("id-ID")} baris data</span></div>
              <p className="muted small">Delimiter: {inspection.detection.delimiter === "\t" ? "Tab" : inspection.detection.delimiter ?? "tidak terdeteksi"} · BOM: {inspection.detection.bom ? "Ada" : "Tidak ada"} · Baris: {inspection.detection.lineEnding}</p>
              {inspection.headers && <div className="header-chips">{inspection.headers.map((header) => <span key={header}>{header}</span>)}</div>}
              {source === "POS" && inspection.headers && <>
                <div className="section-title mapping-title"><h3>Pemetaan kolom POS</h3><span>Mapping harus eksplisit</span></div>
                <div className="mapping-grid">
                  {Object.entries(fieldLabels).map(([field, label]) => <div key={field}><label htmlFor={`map-${field}`}>{label}{["amount", "currency", "transactionKind"].includes(field) ? " *" : ""}</label>
                    <select id={`map-${field}`} value={mapping[field] ?? ""} onChange={(event) => setMapping((current) => ({ ...current, [field]: event.target.value }))}>
                      <option value="">— Tidak dipetakan —</option>{inspection.headers!.map((header) => <option key={header} value={header}>{header}</option>)}
                    </select>
                  </div>)}
                </div>
                <div className="mapping-grid secondary-grid">
                  <div><label htmlFor="decimal-separator">Pemisah desimal</label><select id="decimal-separator" value={decimalSeparator} onChange={(event) => setDecimalSeparator(event.target.value as "." | ",")}><option value=".">Titik (.)</option><option value=",">Koma (,)</option></select></div>
                  <div><label htmlFor="group-separator">Pemisah ribuan</label><select id="group-separator" value={groupSeparator} onChange={(event) => setGroupSeparator(event.target.value as typeof groupSeparator)}><option value="">Tidak ada</option><option value=",">Koma (,)</option><option value=".">Titik (.)</option><option value=" ">Spasi</option><option value="_">Underscore (_)</option></select></div>
                  <div><label htmlFor="timezone">Timezone sumber (opsional)</label><input id="timezone" placeholder="Asia/Jakarta" value={sourceTimezone} onChange={(event) => setSourceTimezone(event.target.value)} /></div>
                </div>
                <div className="mapping-grid">
                  <div className="wide-field"><label htmlFor="kind-map">Mapping nilai jenis transaksi (JSON)</label><textarea id="kind-map" rows={3} placeholder={'{"<nilai POS persis>":"PAYMENT"}'} value={kindMapText} onChange={(event) => setKindMapText(event.target.value)} /></div>
                  <div className="wide-field"><label htmlFor="status-map">Mapping status (JSON, opsional)</label><textarea id="status-map" rows={2} placeholder={'{"<nilai POS persis>":"SUCCESSFUL"}'} value={statusMapText} onChange={(event) => setStatusMapText(event.target.value)} /></div>
                </div>
                <p className="hint">Jangan memetakan status order menjadi status pembayaran tanpa memastikan arti datanya. Nilai sumber harus cocok persis dengan mapping.</p>
              </>}
              {source === "XENDIT" && <p className="hint">Adapter memeriksa struktur Transactions Report saat ini. File legacy atau struktur yang tidak lengkap akan ditolak; fixture pengembangan bukan bukti kompatibilitas dengan ekspor akun nyata.</p>}
              <button className="button" disabled={busy || (source === "POS" && (!mapping.amount || !mapping.currency || !mapping.transactionKind || !kindMapText.trim()))} onClick={createPreview}>
                {busy ? "Menyimpan preview…" : "Buat import preview"}
              </button>
            </div>}
            {batch && <section className="batch-result">
              <div className="section-title"><div><p className="eyebrow">IMPORT BATCH / {batch.id.slice(0, 10)}</p><h3>{batch.originalFileName}</h3></div><span className="status-pill">{batch.status}</span></div>
              <div className="metrics">
                <div><strong>{batch.rowCount}</strong><span>Total baris</span></div>
                <div className="accepted"><strong>{batch.acceptedCount}</strong><span>Accepted</span></div>
                <div className="review"><strong>{batch.reviewCount}</strong><span>Needs review</span></div>
                <div className="rejected"><strong>{batch.rejectedCount}</strong><span>Rejected</span></div>
              </div>
              <p className="hint">Data masih berada di staging preview. Belum ada transaksi yang ditulis ke ledger.</p>
              {batch.status === "PREVIEW_READY" && <button className="button" disabled={busy || batch.acceptedCount === 0 || Boolean(batch.expiresAt && new Date(batch.expiresAt).getTime() <= Date.now())} onClick={() => void confirmBatch(batch.id)}>
                {busy ? "Menyimpan…" : "Konfirmasi " + batch.acceptedCount + " baris ACCEPTED"}
              </button>}
              {batch.status === "COMMITTED" && <p className="hint">Import telah dikonfirmasi. Baris ACCEPTED sudah tersimpan sebagai transaksi kanonis.</p>}
              <div className="section-title"><h3>Baris hasil import</h3><select aria-label="Filter hasil import" value={rowFilter} onChange={async (event) => { const value = event.target.value; setRowFilter(value); await loadRows(batch.id, value); }}><option value="ALL">Semua status</option><option value="ACCEPTED">Accepted</option><option value="NEEDS_REVIEW">Needs review</option><option value="REJECTED">Rejected</option></select></div>
              <div className="rows-list">
                {rows.map((row) => <article className="import-row" key={row.id}>
                  <div className="row-heading"><strong>Baris {row.rowNumber}</strong><span className={`outcome ${row.outcome.toLowerCase()}`}>{row.outcome.replace("_", " ")}</span></div>
                  <p className="raw-preview">{Object.entries(row.rawData).slice(0, 5).map(([key, value]) => `${key}: ${value}`).join(" · ")}</p>
                  {row.diagnostics.length > 0 && <ul className="diagnostics">{row.diagnostics.map((diagnostic, index) => <li key={`${diagnostic.code}-${index}`}><strong>{diagnostic.code}</strong> — {diagnostic.message}{diagnostic.suggestedCorrection ? ` ${diagnostic.suggestedCorrection}` : ""}</li>)}</ul>}
                </article>)}
                {rows.length === 0 && <p className="muted small">Tidak ada baris pada filter ini.</p>}
              </div>
            </section>}
          </>}

          <section className="matching-panel">
            <div className="section-title"><div><p className="eyebrow">RECONCILIATION / STEP 04</p><h3>Deterministic matching</h3></div>
              <button className="button compact" disabled={busy} onClick={() => void runMatching()}>{busy ? "Memproses…" : "Jalankan matching"}</button>
            </div>
            <p className="hint">Rule: exact reference + currency + decimal amount. Hanya transaksi pembayaran POS dan pembayaran Xendit berstatus SUCCESSFUL yang menjadi kandidat. Tidak ada fuzzy match atau amount-only match.</p>
            {matchingRuns.length > 0 && <div className="import-history">
              {matchingRuns.map((run) => <button key={run.id} className="history-item" onClick={() => void openMatchingRun(run.id)}>
                <span><strong>{run.ruleVersion}</strong><small>{new Date(run.startedAt).toLocaleString("id-ID")}</small></span>
                <span className="history-counts">M {run.matchedCount} · U {run.unmatchedCount} · D {run.discrepancyCount} · A {run.ambiguousCount}</span>
              </button>)}
            </div>}


            <section className="report-panel">
              <div className="section-title"><div><p className="eyebrow">STEP 06</p><h3>Laporan rekonsiliasi</h3></div>
                <div className="top-actions"><button className="quiet-button" onClick={() => void loadReportSummary()}>Refresh</button><button className="button compact" disabled={busy} onClick={() => void exportTransactionsCsv()}>Unduh CSV</button></div>
              </div>
              {reportSummary && <>
                <p className="hint">{reportSummary.totalTransactions} transaksi kanonis · {reportSummary.legacyExcludedCount} data legacy tanpa nominal kanonis dikecualikan. Total dikelompokkan per mata uang; tidak ada konversi lintas mata uang.</p>
                <div className="rows-list">
                  {reportSummary.totals.map((row,index) => <article className="import-row" key={row.source + "-" + row.currency + "-" + row.transactionKind + "-" + row.transactionStatus + "-" + index}>
                    <div className="row-heading"><strong>{row.source} · {row.currency ?? "Currency tidak tersedia"}</strong><small>{row.transactionKind ?? "Jenis tidak tersedia"} · {row.transactionStatus ?? "Status tidak tersedia"}</small></div>
                    <p className="raw-preview">{row.transactionCount} transaksi · {row.amountCount} nominal valid · Total {row.totalAmount ?? "—"}{row.invalidAmountCount > 0 ? " · " + row.invalidAmountCount + " nominal invalid" : ""}</p>
                  </article>)}
                </div>
                <p className="hint">Investigasi: {reportSummary.investigations.map((item) => item.status + " " + item.count).join(" · ") || "Belum ada kasus"}.</p>
              </>}
            </section>
            {matchingResults.some((item) => item.status !== "MATCHED") && <div className="investigation-panel">
              <div className="section-title"><div><p className="eyebrow">STEP 05</p><h3>Investigasi selisih</h3></div></div>
              <div className="rows-list">
                {matchingResults.filter((item) => item.status !== "MATCHED").map((item) => {
                  const existingCase = investigationCases.find((entry) => entry.matchResultId === item.id);
                  return <article className="import-row" key={item.id}>
                    <div className="row-heading"><strong>{item.evidence.reference ?? "Tanpa reference"}</strong><span className={"outcome " + item.status.toLowerCase()}>{item.status}</span></div>
                    <p className="raw-preview">{item.evidence.reason}</p>
                    {existingCase
                      ? <button className="quiet-button" onClick={() => void openInvestigation(existingCase.id)}>Buka kasus · {existingCase.status}</button>
                      : <button className="button compact" disabled={busy} onClick={() => void createInvestigation(item.id)}>Buat kasus investigasi</button>}
                  </article>;
                })}
              </div>
              {selectedInvestigation && <div className="investigation-detail">
                <div className="section-title"><div><p className="eyebrow">CASE / {selectedInvestigation.id.slice(0, 10)}</p><h3>{selectedInvestigation.status}</h3></div></div>
                <div className="event-list">
                  {selectedInvestigation.events.map((event) => <article className="import-row" key={event.id}>
                    <div className="row-heading"><strong>{event.eventType}</strong><small>{new Date(event.createdAt).toLocaleString("id-ID")} · {event.actor.email}</small></div>
                    {event.note && <p className="raw-preview">{event.note}</p>}
                    {event.resolutionCode && <p className="raw-preview">Resolution: {event.resolutionCode}</p>}
                  </article>)}
                </div>
                {selectedInvestigation.status !== "RESOLVED" && <>
                  <label htmlFor="investigation-note">Catatan investigasi</label>
                  <textarea id="investigation-note" rows={3} value={investigationNote} onChange={(event) => setInvestigationNote(event.target.value)} placeholder="Catat bukti atau temuan investigasi…" />
                  <button className="button compact" disabled={busy || !investigationNote.trim()} onClick={() => void addInvestigationNote()}>Tambah catatan</button>
                  <button className="quiet-button" disabled={busy} onClick={() => void changeInvestigationStatus(selectedInvestigation.status === "OPEN" ? "UNDER_INVESTIGATION" : "OPEN")}>
                    {selectedInvestigation.status === "OPEN" ? "Mulai investigasi" : "Kembalikan ke OPEN"}
                  </button>
                  <div className="resolution-form">
                    <label htmlFor="resolution-code">Kode resolusi</label>
                    <select id="resolution-code" value={resolutionCode} onChange={(event) => setResolutionCode(event.target.value)}>
                      <option value="DATA_ENTRY_ERROR">DATA_ENTRY_ERROR</option><option value="MISSING_PROVIDER_RECORD">MISSING_PROVIDER_RECORD</option>
                      <option value="DUPLICATE_SOURCE_RECORD">DUPLICATE_SOURCE_RECORD</option><option value="AMOUNT_DIFFERENCE_CONFIRMED">AMOUNT_DIFFERENCE_CONFIRMED</option>
                      <option value="PROVIDER_DELAY">PROVIDER_DELAY</option><option value="REFUND_OR_REVERSAL">REFUND_OR_REVERSAL</option><option value="OTHER">OTHER</option>
                    </select>
                    <label htmlFor="resolution-note">Penjelasan resolusi (minimal 10 karakter)</label>
                    <textarea id="resolution-note" rows={3} value={resolutionNote} onChange={(event) => setResolutionNote(event.target.value)} placeholder="Jelaskan bukti dan keputusan manusia…" />
                    <button className="button" disabled={busy || resolutionNote.trim().length < 10} onClick={() => void resolveInvestigation()}>Tandai resolved</button>
                  </div>
                </>}
                {selectedInvestigation.status === "RESOLVED" && <p className="hint">Kasus telah diselesaikan. Riwayat audit tetap tersedia dan tidak dapat diubah.</p>}
              </div>}
            </div>}
            {selectedMatchingRun && <div className="batch-result">
              <div className="metrics">
                <div><strong>{selectedMatchingRun.matchedCount}</strong><span>Matched</span></div>
                <div><strong>{selectedMatchingRun.unmatchedCount}</strong><span>Unmatched</span></div>
                <div><strong>{selectedMatchingRun.discrepancyCount}</strong><span>Discrepancy</span></div>
                <div><strong>{selectedMatchingRun.ambiguousCount}</strong><span>Ambiguous</span></div>
              </div>
              <div className="rows-list">
                {matchingResults.map((item) => <article className="import-row" key={item.id}>
                  <div className="row-heading"><strong>{item.evidence.reference ?? "Tanpa reference"}</strong><span className={"outcome " + item.status.toLowerCase()}>{item.status}</span></div>
                  <p className="raw-preview">{item.evidence.reason} · POS: {item.posTransactionId ?? "—"} · Xendit: {item.xenditTransactionId ?? "—"}</p>
                  {item.evidence.comparison && <p className="raw-preview">Nominal: {item.evidence.comparison.amount.pos ?? "—"} / {item.evidence.comparison.amount.provider ?? "—"} · Currency: {item.evidence.comparison.currency.pos ?? "—"} / {item.evidence.comparison.currency.provider ?? "—"} · Settlement: {item.evidence.comparison.settlementStatus ?? "—"}</p>}
                </article>)}
                {matchingPageCount > 1 && <div className="top-actions" aria-label="Pagination hasil matching">
                  <button className="quiet-button" disabled={matchingPage <= 1} onClick={() => void loadMatchingPage(selectedMatchingRun.id, matchingPage - 1)}>Sebelumnya</button>
                  <span className="hint">Halaman {matchingPage} dari {matchingPageCount}</span>
                  <button className="quiet-button" disabled={matchingPage >= matchingPageCount} onClick={() => void loadMatchingPage(selectedMatchingRun.id, matchingPage + 1)}>Berikutnya</button>
                </div>}
              </div>
            </div>}
          </section>
          {message && <p className="notice" role="status">{message}</p>}
        </section>
      </section>
    </>}
    <footer>SETTLE · Import Preview · Financial values remain exact decimal text</footer>
  </main>;
}
