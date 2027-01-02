import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { authService } from "../features/auth/auth.service.js";
import { useAuthController } from "../features/auth/useAuthController.js";
import { reconciliationService } from "../features/reconciliations/reconciliations.service.js";
import { useImportController } from "../features/imports/useImportController.js";
import { useMatchingController } from "../features/matching/useMatchingController.js";
import { useInvestigationController } from "../features/investigations/useInvestigationController.js";
import { useReportController } from "../features/reports/useReportController.js";
import type { Reconciliation } from "../types.js";

export type SettleController = ReturnType<typeof useSettleController>;

/**
 * Composition root for the workspace screen.
 * Feature state and workflows live in feature controllers; HTTP details live in feature services.
 */
export function useSettleController() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Memeriksa sesi…");
  const [reconciliations, setReconciliations] = useState<Reconciliation[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [newName, setNewName] = useState("");
  const [source, setSource] = useState<"POS" | "XENDIT">("POS");
  const [delimiter, setDelimiter] = useState(",");
  const [headerMode, setHeaderMode] = useState<"present" | "absent">("present");
  const feedback = { setBusy, setMessage };

  const reports = useReportController(selectedId, feedback);
  const investigations = useInvestigationController({ reconciliationId: selectedId, refreshReport: reports.loadReportSummary, feedback });
  const matching = useMatchingController({ reconciliationId: selectedId, loadInvestigations: investigations.loadInvestigationCases, refreshReport: reports.loadReportSummary, feedback });
  const imports = useImportController({ reconciliationId: selectedId, source, delimiter, headerMode, refreshReport: reports.loadReportSummary, feedback });
  const auth = useAuthController(feedback);

  async function loadReconciliations() {
    const data = await reconciliationService.list();
    setReconciliations(data);
    if (!selectedId && data[0]) {
      const firstId = data[0].id;
      setSelectedId(firstId);
      await Promise.all([
        imports.loadBatchHistory(firstId),
        matching.loadMatchingRuns(firstId),
        investigations.loadInvestigationCases(firstId),
        reports.loadReportSummary(firstId),
      ]);
    }
  }

  useEffect(() => {
    let active = true;
    authService.session()
      .then(async (account) => {
        if (!active) return;
        auth.setAccount(account);
        setMessage("");
        const data = await reconciliationService.list();
        if (!active) return;
        setReconciliations(data);
        if (data[0]) {
          const firstId = data[0].id;
          setSelectedId(firstId);
          await Promise.all([
            imports.loadBatchHistory(firstId),
            matching.loadMatchingRuns(firstId),
            investigations.loadInvestigationCases(firstId),
            reports.loadReportSummary(firstId),
          ]);
        }
      })
      .catch(() => { if (active) setMessage(""); });
    return () => { active = false; };
  }, []);

  async function createReconciliation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const created = await reconciliationService.create(newName);
      setReconciliations((current) => [created, ...current]);
      setSelectedId(created.id); setNewName("");
      imports.resetForReconciliation(); matching.reset(); investigations.reset(); reports.reset();
    } catch (error) { setMessage(error instanceof Error ? error.message : "Gagal membuat rekonsiliasi."); }
    finally { setBusy(false); }
  }

  function resetWorkspace() {
    setReconciliations([]); setSelectedId("");
    imports.resetForReconciliation(); matching.reset(); investigations.reset(); reports.reset();
  }

  return {
    ...auth,
    submitAuth: (event: React.FormEvent<HTMLFormElement>) => auth.submitAuth(event, loadReconciliations),
    logout: () => auth.logout(resetWorkspace),
    ...imports,
    ...matching,
    ...investigations,
    ...reports,
    busy, setBusy, message, setMessage,
    reconciliations, setReconciliations, selectedId, setSelectedId, newName, setNewName,
    source, setSource, delimiter, setDelimiter, headerMode, setHeaderMode,
    loadReconciliations, createReconciliation, resetWorkspace,
  };
}
