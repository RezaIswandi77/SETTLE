import { useSettleController } from "./hooks/useSettleController.js";
import { AuthScreen } from "./screens/AuthScreen.js";
import type { Account } from "./types.js";
import { WorkspaceScreen } from "./screens/WorkspaceScreen.js";

export default function App() {
  const controller = useSettleController();
  const { account, logout } = controller;
  return <main className="shell">
    <header className="topbar">
      <a className="brand" href="/">SETTLE<span>.</span></a>
      <div className="top-actions">
        <span className="environment">PAYMENT RECONCILIATION</span>
        {account && <button className="quiet-button" onClick={logout}>Keluar</button>}
      </div>
    </header>
    {account ? <WorkspaceScreen controller={controller} account={account as Account} /> : <AuthScreen controller={controller} />}
    <footer>SETTLE · Import Preview · Financial values remain exact decimal text</footer>
  </main>;
}
