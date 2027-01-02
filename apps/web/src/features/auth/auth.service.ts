import { api } from "../../api.js";
import type { Account } from "../../types.js";

export const authService = {
  session: async () => await api("/api/auth/me") as unknown as Account,
  authenticate: (mode: "login" | "register", email: string, password: string) =>
    (async () => await api(`/api/auth/${mode}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) }) as unknown as Account)(),
  logout: () => api("/api/auth/logout", { method: "POST" }),
};
