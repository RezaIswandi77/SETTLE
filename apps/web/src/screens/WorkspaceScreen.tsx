import { fieldLabels } from "../constants.js";
import type { SettleController } from "../hooks/useSettleController.js";
type Props = { controller: SettleController };
export function WorkspaceScreen({ controller }: Props) {
  const { account, mode, busy, reconciliations, selectedId, setSelectedId, newName, setNewName, source, setSource, file, setFile, delimiter, setDelimiter, headerMode, setHeaderMode, inspection, setInspection, mapping, setMapping, kindMapText, setKindMapText, statusMapText, setStatusMapText, decimalSeparator, setDecimalSeparator, groupSeparator, setGroupSeparator, sourceTimezone, setSourceTimezone, batch, setBatch, batchHistory, rows, setRows, setSelectedMatchingRun, setMatchingResults, setSelectedInvestigation, loadBatchHistory, loadMatchingRuns, loadReportSummary, loadInvestigationCases, createReconciliation, resetFile, inspectFile, openBatch } = controller;
  return <>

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
          
  </>;
}
