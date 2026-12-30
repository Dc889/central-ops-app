import { Alert, Table, Tabs } from "antd";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../../api/client";
import DemoConsoleTab from "./DemoConsoleTab";

const tabs = [
  { key: "users", label: "用户" },
  { key: "roles", label: "角色" },
  { key: "audit", label: "操作审计" },
  { key: "demo-console", label: "演示控制台" },
];
const fields = {
  users: [["账号", "user_id"], ["人员编号", "person_id"], ["姓名", "name"], ["角色", "role"], ["状态", "status"]],
  roles: [["角色编码", "role"], ["角色名称", "name"], ["权限范围", "scope"], ["账号数", "count"]],
  audit: [["时间", "time"], ["操作人", "operator"], ["模块", "module"], ["操作", "action"], ["对象", "object"], ["结果", "result"], ["来源地址", "address"]],
};
type SystemTab = keyof typeof fields;
type Row = Record<string, string | number>;

function SystemTable({ tab }: { tab: SystemTab }) {
  const [rows, setRows] = useState<Row[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api.get<Row[]>("/system/" + tab).then(
      data => { if (active) setRows(data); },
      reason => { if (active) setError(reason.message || "加载失败"); },
    );
    return () => { active = false; };
  }, [tab]);
  if (error) return <Alert type="error" message={error} />;
  return <Table<Row> size="middle" loading={!rows} dataSource={rows} pagination={false}
    rowKey={{ users: "user_id", roles: "role", audit: "id" }[tab]}
    locale={{ emptyText: "没有符合条件的数据" }}
    columns={fields[tab].map(([title, dataIndex]) => ({
      title, dataIndex, align: dataIndex === "count" ? "right" : "left",
      render: (value: string | number) => {
        if (value === "DISABLED" || value === "拒绝") return <span className="status-abnormal">{value === "DISABLED" ? "停用" : value}</span>;
        return value === "ACTIVE" ? "启用" : typeof value === "number" ? value.toLocaleString("zh-CN") : value;
      },
    }))} />;
}

export default function SystemPage() {
  const [params, setParams] = useSearchParams();
  const wanted = params.get("tab");
  const tab = wanted === "roles" || wanted === "audit" || wanted === "demo-console" ? wanted : "users";
  return <>
    <div className="page-head"><h2 className="page-title">系统与权限</h2></div>
    <Tabs className="workbench-tabs" activeKey={tab} items={tabs}
      onChange={key => setParams({ tab: key }, { replace: true })} />
    <div className="table-panel">{tab === "demo-console" ? <DemoConsoleTab /> : <SystemTable key={tab} tab={tab} />}</div>
  </>;
}
