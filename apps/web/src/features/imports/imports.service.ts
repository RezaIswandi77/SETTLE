import { api } from "../../api.js";
import type { ImportBatch, ImportRow, InspectResult } from "../../types.js";

export const importsService = {
  inspect: async (reconciliationId: string, headers: Record<string, string>, file: File) =>
    (await api(`/api/reconciliations/${reconciliationId}/imports/inspect`, { method: "POST", headers, body: file }) as { data: InspectResult }).data,
  preview: async (reconciliationId: string, headers: Record<string, string>, file: File) =>
    (await api(`/api/reconciliations/${reconciliationId}/imports/preview`, { method: "POST", headers, body: file }) as { data: ImportBatch }).data,
  listBatches: async (reconciliationId: string) =>
    (await api(`/api/reconciliations/${reconciliationId}/imports`) as { data: ImportBatch[] }).data,
  getBatch: async (reconciliationId: string, batchId: string) =>
    (await api(`/api/reconciliations/${reconciliationId}/imports/${batchId}`) as { data: ImportBatch }).data,
  listRows: async (reconciliationId: string, batchId: string, outcome: string) => {
    const query = new URLSearchParams({ page: "1", pageSize: "100" });
    if (outcome !== "ALL") query.set("outcome", outcome);
    return (await api(`/api/reconciliations/${reconciliationId}/imports/${batchId}/rows?${query}`) as { data: ImportRow[] }).data;
  },
  confirm: async (reconciliationId: string, batchId: string) =>
    (async () => await api(`/api/reconciliations/${reconciliationId}/imports/${batchId}/confirm`, {
      method: "POST", headers: { "Content-Type": "application/json" },
    }) as unknown as { data: { persistedCount: number }; replayed?: boolean })(),
};
