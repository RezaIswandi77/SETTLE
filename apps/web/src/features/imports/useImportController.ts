import { useState } from "react";
import type { ImportBatch, ImportRow, InspectResult } from "../../types.js";
import { importsService } from "./imports.service.js";

type Feedback = { setBusy: (value: boolean) => void; setMessage: (value: string) => void };
type Options = { reconciliationId: string; source: "POS" | "XENDIT"; delimiter: string; headerMode: "present" | "absent"; refreshReport: () => Promise<void>; feedback: Feedback };
export function useImportController(options: Options) {
  const { reconciliationId, source, delimiter, headerMode, refreshReport, feedback } = options;
  const [file, setFile] = useState<File | null>(null);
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

  async function loadBatchHistory(id = reconciliationId) {
    if (!id) { setBatchHistory([]); return; }
    setBatchHistory(await importsService.listBatches(id));
  }
  function resetFile(next: File | null) {
    setFile(next); setInspection(null); setBatch(null); setRows([]); setMapping({}); feedback.setMessage("");
  }
  function uploadHeaders(): Record<string, string> {
    if (!file) throw new Error("Pilih file CSV terlebih dahulu.");
    return {
      "Content-Type": "application/octet-stream", "X-Import-Source": source,
      "X-Csv-Delimiter": delimiter === "\t" ? "tab" : delimiter, "X-Csv-Header": headerMode,
      "X-Import-File-Name": encodeURIComponent(file.name),
    };
  }
  async function inspectFile() {
    if (!reconciliationId || !file) { feedback.setMessage("Pilih rekonsiliasi dan file CSV terlebih dahulu."); return; }
    feedback.setBusy(true); feedback.setMessage(""); setInspection(null); setBatch(null); setRows([]);
    try {
      setInspection(await importsService.inspect(reconciliationId, uploadHeaders(), file));
      feedback.setMessage(source === "XENDIT" ? "Struktur file berhasil dibaca. Lanjutkan ke preview." : "Header terbaca. Petakan kolom POS secara eksplisit sebelum preview.");
    } catch (error) { feedback.setMessage(error instanceof Error ? error.message : "Gagal memeriksa file."); }
    finally { feedback.setBusy(false); }
  }
  async function loadRows(batchId: string, filter = rowFilter) {
    if (!reconciliationId) return;
    setRows(await importsService.listRows(reconciliationId, batchId, filter));
  }
  async function openBatch(batchId: string) {
    if (!reconciliationId) return;
    try { setBatch(await importsService.getBatch(reconciliationId, batchId)); setRowFilter("ALL"); await loadRows(batchId, "ALL"); }
    catch (error) { feedback.setMessage(error instanceof Error ? error.message : "Gagal membuka batch."); }
  }
  async function confirmBatch(batchId: string) {
    if (!reconciliationId) return;
    if (!window.confirm("Simpan seluruh baris ACCEPTED ke transaksi rekonsiliasi? Baris NEEDS_REVIEW dan REJECTED tidak akan disimpan.")) return;
    feedback.setBusy(true); feedback.setMessage("");
    try {
      const result = await importsService.confirm(reconciliationId, batchId);
      feedback.setMessage(result.data.persistedCount + " transaksi berhasil dikonfirmasi" + (result.replayed ? " (permintaan sebelumnya sudah diproses)" : "") + ".");
      await openBatch(batchId); await loadBatchHistory(); await refreshReport();
    } catch (error) { feedback.setMessage(error instanceof Error ? error.message : "Gagal mengonfirmasi import."); }
    finally { feedback.setBusy(false); }
  }
  async function createPreview() {
    if (!reconciliationId || !file || !inspection) { feedback.setMessage("Periksa file terlebih dahulu."); return; }
    feedback.setBusy(true); feedback.setMessage(""); setBatch(null); setRows([]);
    try {
      const headers = uploadHeaders();
      headers["Idempotency-Key"] = crypto.randomUUID();
      if (source === "POS") {
        const kindMap = JSON.parse(kindMapText) as Record<string, string>;
        const statusMap = statusMapText.trim() ? JSON.parse(statusMapText) as Record<string, string> : undefined;
        const columns = Object.fromEntries(Object.entries(mapping).filter(([, value]) => value.trim() !== ""));
        const posMapping = { mappingVersion: "1", columns, valueMaps: { transactionKind: kindMap, ...(statusMap ? { transactionStatus: statusMap } : {}) }, decimal: { decimalSeparator, ...(groupSeparator ? { groupSeparator } : {}) }, ...(sourceTimezone.trim() ? { sourceTimezone: sourceTimezone.trim() } : {}) };
        headers["X-Pos-Mapping"] = encodeURIComponent(JSON.stringify(posMapping));
      }
      const nextBatch = await importsService.preview(reconciliationId, headers, file);
      setBatch(nextBatch); await loadRows(nextBatch.id, "ALL"); await loadBatchHistory();
      feedback.setMessage("Preview berhasil disimpan. Belum ada transaksi yang dimasukkan ke ledger.");
    } catch (error) { feedback.setMessage(error instanceof Error ? error.message : "Gagal membuat preview."); }
    finally { feedback.setBusy(false); }
  }
  function resetForReconciliation() { setBatch(null); setRows([]); setInspection(null); setBatchHistory([]); }
  return { file, setFile, inspection, setInspection, mapping, setMapping, kindMapText, setKindMapText, statusMapText, setStatusMapText, decimalSeparator, setDecimalSeparator, groupSeparator, setGroupSeparator, sourceTimezone, setSourceTimezone, batch, setBatch, batchHistory, setBatchHistory, rows, setRows, rowFilter, setRowFilter, loadBatchHistory, resetFile, inspectFile, loadRows, openBatch, confirmBatch, createPreview, resetForReconciliation };
}
