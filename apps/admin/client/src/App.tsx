import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Routes, Route, useHref, useNavigate, useParams } from "react-router-dom";
import { RouterProvider } from "react-aria-components";
import { api, type Me } from "./api.js";
import { AppShell } from "./components/AppShell.js";
import { Toaster } from "./components/ui/Toast.js";
import ChannelsPage from "./routes/ChannelsPage.js";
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
  const [me, setMe] = useState<Me | null>(null);
  const navigate = useNavigate();
  useEffect(() => {
    api.getMe().then((r) => setMe(r.user)).catch(() => {});
  }, []);

  return (
    // React Aria の href(表の行リンクなど)を react-router の画面遷移で処理する
    <RouterProvider navigate={navigate} useHref={useHref}>
      <AppShell me={me}>
        <Suspense fallback={null}>
          <Routes>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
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
