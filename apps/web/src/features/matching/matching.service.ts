import { api } from "../../api.js";
import type { MatchingResultRow, MatchingRun } from "../../types.js";

export const matchingService = {
  listRuns: async (reconciliationId: string) =>
    (await api(`/api/reconciliations/${reconciliationId}/matching-runs`) as { data: MatchingRun[] }).data,
  createRun: async (reconciliationId: string) =>
    (await api(`/api/reconciliations/${reconciliationId}/matching-runs`, {
      method: "POST", headers: { "Content-Type": "application/json" },
    }) as { data: MatchingRun }).data,
  listResults: async (reconciliationId: string, runId: string, page: number) =>
    (await api(`/api/reconciliations/${reconciliationId}/matching-runs/${runId}/results?page=${page}&pageSize=100`) as {
      data: MatchingResultRow[];
      pagination: { page: number; pageSize: number; total: number; pageCount: number };
    }),
};
