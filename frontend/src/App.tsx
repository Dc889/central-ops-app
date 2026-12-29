import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Spin } from "antd";
import { AuthProvider, useAuth } from "./auth/AuthContext";
import AppLayout from "./layout/AppLayout";
import LoginPage from "./pages/LoginPage";
import CmdbLedgerPage from "./pages/cmdb/CmdbLedgerPage";
import PlaceholderPage from "./pages/PlaceholderPage";

function RequireAuth({ children }: { children: JSX.Element }) {
  const { state } = useAuth();
  const loc = useLocation();
  if (state.kind === "loading") return <div style={{ padding: 48, textAlign: "center" }}><Spin /></div>;
  if (state.kind === "anonymous") return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
          <Route index element={<Navigate to="/cmdb" replace />} />
          <Route path="/cmdb" element={<CmdbLedgerPage />} />
          <Route path="*" element={<PlaceholderPage />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}
