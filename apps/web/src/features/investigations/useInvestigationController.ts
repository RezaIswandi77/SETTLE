import { useState } from "react";
import type { InvestigationCase, InvestigationDetail } from "../../types.js";
import { investigationsService } from "./investigations.service.js";

type Feedback = { setBusy: (value: boolean) => void; setMessage: (value: string) => void };
type Options = { reconciliationId: string; refreshReport: () => Promise<void>; feedback: Feedback };
export function useInvestigationController(options: Options) {
  const { reconciliationId, refreshReport, feedback } = options;
  const [investigationCases, setInvestigationCases] = useState<InvestigationCase[]>([]);
  const [selectedInvestigation, setSelectedInvestigation] = useState<InvestigationDetail | null>(null);
  const [investigationNote, setInvestigationNote] = useState("");
  const [resolutionCode, setResolutionCode] = useState("OTHER");
  const [resolutionNote, setResolutionNote] = useState("");

  async function loadInvestigationCases(id = reconciliationId) {
    if (!id) { setInvestigationCases([]); setSelectedInvestigation(null); return; }
    setInvestigationCases(await investigationsService.list(id));
  }
  async function openInvestigation(caseId: string) {
    if (!reconciliationId) return;
    try { setSelectedInvestigation(await investigationsService.get(reconciliationId, caseId)); }
    catch (error) { feedback.setMessage(error instanceof Error ? error.message : "Gagal membuka investigasi."); }
  }
  async function createInvestigation(matchResultId: string) {
    if (!reconciliationId) return;
    feedback.setBusy(true);
    try {
      const created = await investigationsService.create(reconciliationId, matchResultId);
      await loadInvestigationCases(); await refreshReport(); await openInvestigation(created.id);
    } catch (error) { feedback.setMessage(error instanceof Error ? error.message : "Gagal membuat kasus investigasi."); await loadInvestigationCases(); }
    finally { feedback.setBusy(false); }
  }
  async function addInvestigationNote() {
    if (!reconciliationId || !selectedInvestigation || !investigationNote.trim()) return;
    feedback.setBusy(true);
    try { await investigationsService.addNote(reconciliationId, selectedInvestigation.id, investigationNote); setInvestigationNote(""); await openInvestigation(selectedInvestigation.id); }
    catch (error) { feedback.setMessage(error instanceof Error ? error.message : "Gagal menambahkan catatan."); }
    finally { feedback.setBusy(false); }
  }
  async function changeInvestigationStatus(status: "OPEN" | "UNDER_INVESTIGATION") {
    if (!reconciliationId || !selectedInvestigation) return;
    feedback.setBusy(true);
    try { await investigationsService.changeStatus(reconciliationId, selectedInvestigation.id, status); await openInvestigation(selectedInvestigation.id); await loadInvestigationCases(); await refreshReport(); }
    catch (error) { feedback.setMessage(error instanceof Error ? error.message : "Gagal mengubah status kasus."); }
    finally { feedback.setBusy(false); }
  }
  async function resolveInvestigation() {
    if (!reconciliationId || !selectedInvestigation || resolutionNote.trim().length < 10) return;
    feedback.setBusy(true);
    try {
      await investigationsService.resolve(reconciliationId, selectedInvestigation.id, resolutionCode, resolutionNote);
      setResolutionNote(""); await openInvestigation(selectedInvestigation.id); await loadInvestigationCases(); await refreshReport();
    } catch (error) { feedback.setMessage(error instanceof Error ? error.message : "Gagal menyelesaikan investigasi."); }
    finally { feedback.setBusy(false); }
  }
  function reset() { setInvestigationCases([]); setSelectedInvestigation(null); setInvestigationNote(""); setResolutionNote(""); }
  return { investigationCases, setInvestigationCases, selectedInvestigation, setSelectedInvestigation, investigationNote, setInvestigationNote, resolutionCode, setResolutionCode, resolutionNote, setResolutionNote, loadInvestigationCases, openInvestigation, createInvestigation, addInvestigationNote, changeInvestigationStatus, resolveInvestigation, reset };
}
