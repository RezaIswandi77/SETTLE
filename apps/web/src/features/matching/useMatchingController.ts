import { useState } from "react";
import type { MatchingResultRow, MatchingRun } from "../../types.js";
import { matchingService } from "./matching.service.js";

type Feedback = { setBusy: (value: boolean) => void; setMessage: (value: string) => void };
type Options = { reconciliationId: string; loadInvestigations: () => Promise<void>; refreshReport: () => Promise<void>; feedback: Feedback };
export function useMatchingController(options: Options) {
  const { reconciliationId, loadInvestigations, refreshReport, feedback } = options;
  const [matchingRuns, setMatchingRuns] = useState<MatchingRun[]>([]);
  const [selectedMatchingRun, setSelectedMatchingRun] = useState<MatchingRun | null>(null);
  const [matchingResults, setMatchingResults] = useState<MatchingResultRow[]>([]);
  const [matchingPage, setMatchingPage] = useState(1);
  const [matchingPageCount, setMatchingPageCount] = useState(0);

  async function loadMatchingRuns(id = reconciliationId) {
    if (!id) { reset(); return; }
    setMatchingRuns(await matchingService.listRuns(id));
  }
  async function loadMatchingPage(runId: string, page: number) {
    if (!reconciliationId) return;
    const result = await matchingService.listResults(reconciliationId, runId, page);
    setMatchingResults(result.data); setMatchingPage(result.pagination.page); setMatchingPageCount(result.pagination.pageCount);
  }
  async function openMatchingRun(runId: string) {
    if (!reconciliationId) return;
    try {
      const run = matchingRuns.find((item) => item.id === runId);
      if (run) setSelectedMatchingRun(run);
      await loadMatchingPage(runId, 1); await loadInvestigations();
    } catch (error) { feedback.setMessage(error instanceof Error ? error.message : "Gagal membuka hasil matching."); }
  }
  async function runMatching() {
    if (!reconciliationId) return;
    feedback.setBusy(true); feedback.setMessage("");
    try {
      const run = await matchingService.createRun(reconciliationId);
      setSelectedMatchingRun(run); await loadMatchingPage(run.id, 1); await loadMatchingRuns(); await loadInvestigations(); await refreshReport();
      feedback.setMessage("Matching selesai. Hasil disimpan sebagai snapshot; transaksi sumber tidak diubah.");
    } catch (error) { feedback.setMessage(error instanceof Error ? error.message : "Matching gagal dijalankan."); }
    finally { feedback.setBusy(false); }
  }
  function reset() { setMatchingRuns([]); setSelectedMatchingRun(null); setMatchingResults([]); setMatchingPage(1); setMatchingPageCount(0); }
  return { matchingRuns, setMatchingRuns, selectedMatchingRun, setSelectedMatchingRun, matchingResults, setMatchingResults, matchingPage, matchingPageCount, loadMatchingRuns, loadMatchingPage, openMatchingRun, runMatching, reset };
}
