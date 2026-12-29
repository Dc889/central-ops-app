import { useMemo } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { Button, Dropdown, Layout, Menu, Space, type MenuProps } from "antd";
import { BellOutlined, SearchOutlined, UserOutlined } from "@ant-design/icons";
import { useAuth } from "../auth/AuthContext";
import type { MenuNode } from "../api/types";

const { Header, Sider, Content } = Layout;

function toItems(nodes: MenuNode[]): MenuProps["items"] {
  return nodes.map((n) =>
    n.children && n.children.length
      ? { key: n.key, label: n.label, children: toItems(n.children) }
      : { key: n.path ?? n.key, label: n.label },
  );
}

function findLabel(nodes: MenuNode[], path: string): string | undefined {
  for (const n of nodes) {
    if (n.path === path) return n.label;
    const c = n.children && findLabel(n.children, path);
    if (c) return c;
  }
  return undefined;
}

function domainKeys(nodes: MenuNode[]): string[] {
  return nodes.filter((n) => n.children && n.children.length).map((n) => n.key);
}

export default function AppLayout() {
  const { state, logout } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const me = state.kind === "authenticated" ? state.me : null;
  const menus = me?.menus ?? [];
  const items = useMemo(() => toItems(menus), [menus]);
  const openKeys = useMemo(() => domainKeys(menus), [menus]);

  return (
    <Layout style={{ minHeight: "100%" }}>
      <Header className="app-header">
        <span className="app-title">集中运维数智一体化管理平台</span>
        <Space size={16} className="app-header-right">
          <Button type="text" icon={<SearchOutlined />} aria-label="全局搜索" />
          <Button type="text" icon={<BellOutlined />} aria-label="消息" />
          <Dropdown
            menu={{
              items: [{ key: "logout", label: "退出登录" }],
              onClick: async ({ key }) => { if (key === "logout") { await logout(); nav("/login", { replace: true }); } },
            }}
          >
            <Button type="text" icon={<UserOutlined />}>{me?.name ?? ""}</Button>
          </Dropdown>
        </Space>
      </Header>
      <Layout>
        <Sider width={232} className="app-sider" theme="dark">
          <Menu
            theme="dark"
            mode="inline"
            items={items}
            selectedKeys={[loc.pathname]}
            defaultOpenKeys={openKeys}
            key={openKeys.join("|")}
            onClick={({ key }) => { if (key.startsWith("/")) nav(key); }}
            style={{ borderInlineEnd: "none" }}
          />
        </Sider>
        <Content className="app-content">
          <Outlet context={{ title: findLabel(menus, loc.pathname) }} />
        </Content>
      </Layout>
    </Layout>
  );
}
