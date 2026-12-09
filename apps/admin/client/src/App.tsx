import { useEffect, useState } from "react";
import { Routes, Route, Link } from "react-router-dom";
import { api, type Me } from "./api.js";
import ChannelsPage from "./routes/ChannelsPage.js";
import MethodsPage from "./routes/MethodsPage.js";
import RankingPage from "./routes/RankingPage.js";
import SettingsPage from "./routes/SettingsPage.js";

export default function App() {
  const [me, setMe] = useState<Me | null>(null);
  useEffect(() => {
    api.getMe().then((r) => setMe(r.user)).catch(() => {});
  }, []);

  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white shadow">
        <div className="mx-auto max-w-4xl px-4 py-4 flex items-center gap-4">
          <h1 className="text-lg font-semibold">Slackbot Admin</h1>
          <nav className="flex gap-4 text-sm">
            <Link to="/channels" className="text-blue-600 hover:underline">
              チャンネル
            </Link>
            <Link to="/methods" className="text-blue-600 hover:underline">
              メソッド
            </Link>
            <Link to="/ranking" className="text-blue-600 hover:underline">
              長者番付
            </Link>
            <Link to="/settings" className="text-blue-600 hover:underline">
              設定
            </Link>
          </nav>
          {me && (
            <div className="ml-auto flex items-center gap-3 text-sm text-gray-600">
              <span>{me.name ?? me.email ?? me.sub}</span>
              <a href="/auth/logout" className="text-blue-600 hover:underline">
                ログアウト
              </a>
            </div>
          )}
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-6">
        <Routes>
          <Route path="/" element={<ChannelsPage />} />
          <Route path="/channels" element={<ChannelsPage />} />
          <Route path="/methods" element={<MethodsPage />} />
          <Route path="/ranking" element={<RankingPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </main>
    </div>
  );
}
