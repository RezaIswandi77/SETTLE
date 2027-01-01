import { FormEvent, useEffect, useState } from "react";
type Account = { user: { id: string; email: string }; workspace: { id: string; name: string } };
const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:4000";
export default function App() {
  const [account, setAccount] = useState<Account | null>(null);
  const [mode, setMode] = useState<"login" | "register">("register");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Memeriksa sesi…");
  useEffect(() => {
    fetch(`${apiBaseUrl}/api/auth/me`, { credentials: "include" })
      .then(async (r) => { if (!r.ok) throw new Error(); return await r.json() as Account; })
      .then((data) => { setAccount(data); setMessage(""); })
      .catch(() => setMessage(""));
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await fetch(`${apiBaseUrl}/api/auth/${mode}`, {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const payload = await response.json() as Account & { error?: { message?: string } };
      if (!response.ok) throw new Error(payload.error?.message ?? "Permintaan gagal.");
      setAccount(payload); setPassword("");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Terjadi kesalahan."); }
    finally { setBusy(false); }
  }
  async function logout() {
    await fetch(`${apiBaseUrl}/api/auth/logout`, { method: "POST", credentials: "include" });
    setAccount(null); setMode("login");
  }
  return <main className="shell">
    <header className="topbar"><a className="brand" href="/">SETTLE<span>.</span></a><span className="environment">MVP / PHASE 02</span></header>
    <section className="intro"><p className="eyebrow">PAYMENT RECONCILIATION</p><h1>Rekonsiliasi yang jelas. Keputusan yang dapat ditelusuri.</h1><p className="lead">SETTLE membantu membandingkan transaksi POS dengan laporan pembayaran dan menandai data yang membutuhkan pemeriksaan.</p></section>
    {account ? <section className="auth-panel"><p className="eyebrow">WORKSPACE AKTIF</p><h2>{account.workspace.name}</h2><p className="muted">Masuk sebagai {account.user.email}</p><button className="button secondary" onClick={logout}>Keluar</button></section> :
    <section className="auth-panel"><p className="eyebrow">AKUN SETTLE</p><h2>{mode === "register" ? "Buat akun" : "Masuk ke SETTLE"}</h2><p className="muted">{mode === "register" ? "Pendaftaran akan membuat satu workspace pribadi." : "Gunakan email dan password akun SETTLE."}</p>
      <form onSubmit={submit}><label htmlFor="email">Email</label><input id="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} />
      <label htmlFor="password">Password</label><input id="password" type="password" autoComplete={mode === "register" ? "new-password" : "current-password"} minLength={10} maxLength={128} required value={password} onChange={(e) => setPassword(e.target.value)} />
      <button className="button" disabled={busy}>{busy ? "Memproses…" : mode === "register" ? "Buat akun" : "Masuk"}</button>{message && <p className="form-message" role="status">{message}</p>}</form>
      <button className="text-button" onClick={() => { setMode(mode === "register" ? "login" : "register"); setMessage(""); }}>{mode === "register" ? "Sudah punya akun? Masuk" : "Belum punya akun? Daftar"}</button>
    </section>}
    <section className="workflow"><article><span>01</span><h3>Import POS</h3><p>Unggah ekspor transaksi dari sistem POS.</p></article><article><span>02</span><h3>Import Xendit</h3><p>Unggah laporan transaksi pembayaran.</p></article><article><span>03</span><h3>Reconcile</h3><p>Bandingkan reference, nominal, mata uang, dan status.</p></article><article><span>04</span><h3>Investigate</h3><p>Tinjau transaksi yang tidak cocok atau ambigu.</p></article></section>
    <footer>SETTLE · Entry-Level Engineering Project</footer>
  </main>;
}