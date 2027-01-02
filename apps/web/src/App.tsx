import { fieldLabels } from "./constants.js";
import { useSettleController } from "./hooks/useSettleController.js";

export default function App() {
  const {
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
  } = useSettleController();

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

