import { api } from "../../api.js";
import type { InvestigationCase, InvestigationDetail } from "../../types.js";

export const investigationsService = {
  list: async (reconciliationId: string) =>
    (await api(`/api/reconciliations/${reconciliationId}/investigations`) as { data: InvestigationCase[] }).data,
  get: async (reconciliationId: string, caseId: string) =>
    (await api(`/api/reconciliations/${reconciliationId}/investigations/${caseId}`) as { data: InvestigationDetail }).data,
  create: async (reconciliationId: string, matchResultId: string) =>
    (await api(`/api/reconciliations/${reconciliationId}/investigations`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ matchResultId }),
    }) as { data: InvestigationCase }).data,
  addNote: (reconciliationId: string, caseId: string, note: string) =>
    api(`/api/reconciliations/${reconciliationId}/investigations/${caseId}/notes`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note }),
    }),
  changeStatus: (reconciliationId: string, caseId: string, status: "OPEN" | "UNDER_INVESTIGATION") =>
    api(`/api/reconciliations/${reconciliationId}/investigations/${caseId}/status`, {
      method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }),
    }),
  resolve: (reconciliationId: string, caseId: string, resolutionCode: string, note: string) =>
    api(`/api/reconciliations/${reconciliationId}/investigations/${caseId}/resolve`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resolutionCode, note }),
    }),
};
