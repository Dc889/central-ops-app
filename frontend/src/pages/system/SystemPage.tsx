import { Table, Tabs } from "antd";
import { useSearchParams } from "react-router-dom";

// 系统与权限：标准外围页面，账号与角色取自设计文档 5.5 的虚构演示账号。
const ROLE_NAME: Record<string, string> = {
  R1: "运维管理员",
  R4: "一线运维工程师",
  R5: "服务台坐席",
  R6: "安全与数据管理员",
  R7: "停用账号",
  R8: "只读访客",
};

const USERS = [
  { user_id: "admin01", person_id: "P000001", name: "陈启明", role: "R1", status: "ACTIVE" },
  { user_id: "ops01", person_id: "P000006", name: "李明", role: "R4", status: "ACTIVE" },
  { user_id: "ops03", person_id: "P000008", name: "孙悦", role: "R4", status: "ACTIVE" },
  { user_id: "desk01", person_id: "P000009", name: "何静", role: "R5", status: "ACTIVE" },
  { user_id: "sec01", person_id: "P000010", name: "高远", role: "R6", status: "ACTIVE" },
  { user_id: "guest01", person_id: "P000014", name: "访客甲", role: "R8", status: "ACTIVE" },
  { user_id: "off01", person_id: "P000015", name: "停用甲", role: "R7", status: "DISABLED" },
];

const ROLES = [
  { role: "R1", scope: "流程、SLA、邮件渠道、服务目录、监控与告警规则、问卷、接口权限审批" },
  { role: "R4", scope: "本人及本组告警处理、脱敏日志检索、已发布智能体运行、接口权限申请" },
  { role: "R5", scope: "代提工单、请求受理、告警分派、回访跟进、服务台指标查看" },
  { role: "R6", scope: "日志清洗、存储、脱敏、聚类、模型与授权、知识库、数据源与数据集" },
  { role: "R8", scope: "公开菜单查看" },
];

export default function SystemPage() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "roles" ? "roles" : "users";
  return (
    <>
      <div className="page-head">
        <h2 className="page-title">系统与权限</h2>
      </div>
      <Tabs
        className="workbench-tabs"
        activeKey={tab}
        onChange={(key) => setParams({ tab: key }, { replace: true })}
        items={[
          { key: "users", label: "用户" },
          { key: "roles", label: "角色" },
        ]}
      />
      <div className="table-panel">
        {tab === "users" ? (
          <Table
            size="middle"
            rowKey="user_id"
            pagination={false}
            dataSource={USERS}
            columns={[
              { title: "账号", dataIndex: "user_id" },
              { title: "人员编号", dataIndex: "person_id" },
              { title: "姓名", dataIndex: "name" },
              { title: "角色", dataIndex: "role", render: (r: string) => ROLE_NAME[r] ?? r },
              {
                title: "状态",
                dataIndex: "status",
                render: (s: string) => (s === "DISABLED" ? <span className="status-abnormal">停用</span> : <span className="status-normal">启用</span>),
              },
            ]}
          />
        ) : (
          <Table
            size="middle"
            rowKey="role"
            pagination={false}
            dataSource={ROLES}
            columns={[
              { title: "角色编码", dataIndex: "role" },
              { title: "角色名称", dataIndex: "role", render: (r: string) => ROLE_NAME[r] ?? r },
              { title: "权限范围", dataIndex: "scope" },
              { title: "账号数", dataIndex: "role", align: "right", render: (r: string) => USERS.filter((u) => u.role === r).length },
            ]}
          />
        )}
      </div>
    </>
  );
}
