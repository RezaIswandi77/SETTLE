import { api } from "../../api.js";
import type { Reconciliation } from "../../types.js";

export const reconciliationService = {
  list: async () => (await api("/api/reconciliations") as { data: Reconciliation[] }).data,
  create: async (name: string) => (await api("/api/reconciliations", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }),
  }) as { data: Reconciliation }).data,
};
