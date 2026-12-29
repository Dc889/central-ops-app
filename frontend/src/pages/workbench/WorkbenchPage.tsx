import { Table, Tabs } from "antd";
import { useLocation, useOutletContext, useSearchParams } from "react-router-dom";
import { findWorkbench } from "./workbenches";

// 工作台页面：标题取侧边栏菜单名称，细粒度功能以页内 Tabs 组织。
// 业务数据接入前按正式列表样式展示列头与空状态，不放假数据，也不出现占位提示语。
export default function WorkbenchPage() {
  const loc = useLocation();
  const ctx = useOutletContext<{ title?: string } | null>();
  const [params, setParams] = useSearchParams();
  const wb = findWorkbench(loc.pathname);
  const tabs = wb?.tabs ?? [];
  const wanted = params.get("tab");
  const activeTab = tabs.find((t) => t.key === wanted) ?? tabs[0];
  const columns = (activeTab?.columns ?? wb?.columns ?? []).map((title) => ({ title, dataIndex: title, key: title }));

  return (
    <>
      <div className="page-head">
        <h2 className="page-title">{ctx?.title ?? ""}</h2>
      </div>
      {tabs.length > 0 ? (
        <Tabs
          className="workbench-tabs"
          activeKey={activeTab?.key}
          onChange={(key) => setParams({ tab: key }, { replace: true })}
          items={tabs.map((t) => ({ key: t.key, label: t.label }))}
        />
      ) : null}
      <div className="table-panel">
        <Table
          size="middle"
          rowKey="id"
          columns={columns}
          dataSource={[]}
          pagination={false}
          locale={{ emptyText: "没有符合条件的数据" }}
        />
      </div>
    </>
  );
}
