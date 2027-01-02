import type { SettleController } from "../hooks/useSettleController.js";
type Props = { controller: SettleController };
export function AuthScreen({ controller }: Props) {
  const { mode, setMode, email, setEmail, password, setPassword, busy, message, setMessage, submitAuth } = controller;
  return <>

      <section className="intro">
        <p className="eyebrow">FINANCIAL OPERATIONS</p>
        <h1>Rekonsiliasi yang jelas. Keputusan yang dapat ditelusuri.</h1>
        <p className="lead">Bandingkan data pembayaran POS dengan laporan provider melalui proses import yang tervalidasi dan dapat diaudit.</p>
      </section>
      <section className="auth-panel">
        <p className="eyebrow">AKUN SETTLE</p><h2>{mode === "register" ? "Buat akun" : "Masuk ke SETTLE"}</h2>
        <p className="muted">{mode === "register" ? "Pendaftaran membuat workspace pribadi." : "Gunakan kredensial akun SETTLE."}</p>
        <form onSubmit={submitAuth}>
          <label htmlFor="email">Email</label><input id="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} />
          <label htmlFor="password">Password</label><input id="password" type="password" autoComplete={mode === "register" ? "new-password" : "current-password"} minLength={10} maxLength={72} required value={password} onChange={(event) => setPassword(event.target.value)} />
          <button className="button" disabled={busy}>{busy ? "Memproses…" : mode === "register" ? "Buat akun" : "Masuk"}</button>
          {message && <p className="form-message" role="status">{message}</p>}
        </form>
        <button className="text-button" onClick={() => { setMode(mode === "register" ? "login" : "register"); setMessage(""); }}>
          {mode === "register" ? "Sudah punya akun? Masuk" : "Belum punya akun? Daftar"}
        </button>
      </section>

  </>;
}
