import { useState } from "react";
import type { FormEvent } from "react";
import type { Account } from "../../types.js";
import { authService } from "./auth.service.js";

type Feedback = { setBusy: (value: boolean) => void; setMessage: (value: string) => void };

export function useAuthController(feedback: Feedback) {
  const [account, setAccount] = useState<Account | null>(null);
  const [mode, setMode] = useState<"login" | "register">("register");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  async function submitAuth(event: FormEvent<HTMLFormElement>, onAuthenticated: () => Promise<void>) {
    event.preventDefault();
    feedback.setBusy(true);
    feedback.setMessage("");

    try {
      setAccount(await authService.authenticate(mode, email, password));
      setPassword("");
      await onAuthenticated();
    } catch (error) {
      feedback.setMessage(error instanceof Error ? error.message : "Terjadi kesalahan.");
    } finally {
      feedback.setBusy(false);
    }
  }

  async function logout(onLoggedOut: () => void) {
    feedback.setBusy(true);
    feedback.setMessage("");

    try {
      await authService.logout();
      setAccount(null);
      setMode("login");
      onLoggedOut();
    } catch (error) {
      // Keep the authenticated UI when the server could not invalidate the session.
      feedback.setMessage(error instanceof Error ? error.message : "Gagal keluar. Coba kembali.");
    } finally {
      feedback.setBusy(false);
    }
  }

  return { account, setAccount, mode, setMode, email, setEmail, password, setPassword, submitAuth, logout };
}
