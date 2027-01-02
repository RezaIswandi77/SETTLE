import { api } from "../../api.js";
import type { Account } from "../../types.js";

export const authService = {
  session: () => api("/api/auth/me") as Promise<Account>,
  authenticate: (mode: "login" | "register", email: string, password: string) =>
    api(`/api/auth/${mode}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) }) as Promise<Account>,
  logout: () => api("/api/auth/logout", { method: "POST" }),
};
