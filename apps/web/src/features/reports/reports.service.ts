import { api, apiBaseUrl } from "../../api.js";
import type { ReportSummary } from "../../types.js";

export const reportsService = {
  summary: async (reconciliationId: string) =>
    (await api(`/api/reconciliations/${reconciliationId}/reports/summary`) as { data: ReportSummary }).data,
  exportTransactionsCsv: async (reconciliationId: string) => {
    const response = await fetch(`${apiBaseUrl}/api/reconciliations/${reconciliationId}/reports/transactions.csv`, { credentials: "include" });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({})) as { error?: { message?: string } };
      throw new Error(payload.error?.message ?? "Ekspor gagal.");
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = `settle-reconciliation-${reconciliationId}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  },
};
