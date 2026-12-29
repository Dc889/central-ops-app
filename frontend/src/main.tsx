import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App as AntApp, ConfigProvider } from "antd";
import zhCN from "antd/locale/zh_CN";
import App from "./App";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ConfigProvider
      locale={zhCN}
      theme={{
        token: { colorPrimary: "#1f4e79", fontSize: 14, borderRadius: 4, colorBgLayout: "#f0f2f5" },
        components: { Menu: { darkItemBg: "#0f1f38", darkSubMenuItemBg: "#0f1f38", darkItemSelectedBg: "#1f62bb", darkItemColor: "#d2dbe8" }, Layout: { headerBg: "#ffffff", siderBg: "#0f1f38", headerHeight: 48 } },
      }}
    >
      <AntApp>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </AntApp>
    </ConfigProvider>
  </React.StrictMode>,
);
