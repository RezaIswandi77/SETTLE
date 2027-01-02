import { useState } from "react";
import type { ReportSummary } from "../../types.js";
import { reportsService } from "./reports.service.js";

type Feedback = { setBusy: (value: boolean) => void; setMessage: (value: string) => void };
export function useReportController(reconciliationId: string, feedback: Feedback) {
  const [reportSummary, setReportSummary] = useState<ReportSummary | null>(null);
  async function loadReportSummary(id = reconciliationId) {
    if (!id) { setReportSummary(null); return; }
    setReportSummary(await reportsService.summary(id));
  }
  async function exportTransactionsCsv() {
    if (!reconciliationId) return;
    feedback.setBusy(true);
    try { await reportsService.exportTransactionsCsv(reconciliationId); }
    catch (error) { feedback.setMessage(error instanceof Error ? error.message : "Ekspor gagal."); }
    finally { feedback.setBusy(false); }
  }
  function reset() { setReportSummary(null); }
  return { reportSummary, setReportSummary, loadReportSummary, exportTransactionsCsv, reset };
}
