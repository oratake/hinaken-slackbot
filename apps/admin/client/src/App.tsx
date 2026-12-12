import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Routes, Route, useHref, useNavigate, useParams } from "react-router-dom";
import { RouterProvider } from "react-aria-components";
import { api, type Me } from "./api.js";
import { AppShell } from "./components/AppShell.js";
import { PublicShell } from "./components/PublicShell.js";
import { Toaster } from "./components/ui/Toast.js";
import ChannelsPage from "./routes/ChannelsPage.js";
import DocsPage from "./routes/DocsPage.js";
import MethodsPage from "./routes/MethodsPage.js";
import RankingPage from "./routes/RankingPage.js";
import SettingsPage from "./routes/SettingsPage.js";

// グラフ(Recharts)を使う画面は、開いたときに読み込む
const DashboardPage = lazy(() => import("./routes/DashboardPage.js"));
const UserPage = lazy(() => import("./routes/UserPage.js"));

/** ユーザーが変わったら作り直して、前のユーザーの表示を残さない */
function UserRoute() {
  const { userId = "" } = useParams();
  return <UserPage key={userId} userId={userId} />;
}

export default function App() {
  // undefined: 確認中 / null: 未ログイン(ゲスト)
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const navigate = useNavigate();
  useEffect(() => {
    api
      .getMe()
      .then((r) => setMe(r.user))
      .catch(() => setMe(null));
  }, []);

  // ログイン状態が分かるまでは何も出さない(ゲストにサイドバーを一瞬見せないため)
  if (me === undefined) return null;

  if (me === null) {
    return (
      <PublicShell>
        <Routes>
          <Route path="/" element={<DocsPage />} />
          <Route path="/docs" element={<DocsPage />} />
          {/* 公開ページ以外は、本番ではサーバーがログインへ回す。ここに来るのは画面内の遷移だけなので入口に戻す */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </PublicShell>
    );
  }

  return (
    // React Aria の href(表の行リンクなど)を react-router の画面遷移で処理する
    <RouterProvider navigate={navigate} useHref={useHref}>
      <AppShell me={me}>
        <Suspense fallback={null}>
          <Routes>
            <Route path="/" element={<DocsPage />} />
            <Route path="/docs" element={<Navigate to="/" replace />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/channels" element={<ChannelsPage />} />
            <Route path="/methods" element={<MethodsPage />} />
            <Route path="/ranking" element={<RankingPage />} />
            <Route path="/users/:userId" element={<UserRoute />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Routes>
        </Suspense>
      </AppShell>
      <Toaster />
    </RouterProvider>
  );
}
