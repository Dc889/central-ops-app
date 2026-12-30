import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Tabs, Alert, Button, DatePicker, Descriptions, Drawer, Form, Input, Modal, Popconfirm, Radio, Select, Space, Steps, Table, Timeline, Tree, message,
} from "antd";
import type { DataNode } from "antd/es/tree";
import { api, ApiError, describeError, type Page } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import {
  ABNORMAL_TICKET, ACL_TYPE, CATALOG_STATUS, ENTRY_TYPE, FLOW_STATUS, FLOW_TYPE, ROLE_NAME, SOURCE, STAGE_STATUS, TICKET_STATUS, TICKET_TYPE, URGENCY,
  dash, fmtTime, label, options,
} from "./dict";
import "./service.css";

interface TicketRow {
  ticket_no: string; ticket_type: string; title: string; source: string; biz_id: string; biz_name: string | null; urgency: string;
  applicant_id: string; applicant_name: string | null; person_id: string | null; person_name: string | null; status: string;
  current_stage_name: string | null; assignee_name: string | null; submitted_at: string; updated_at: string; row_version: number; sla_id: string | null; current_stage_id: string | null;
}
interface Stage { stage_id: string; stage_kind: string; stage_name: string; seq: number; status: string; round_no: number; assignee_id: string | null; assignee_name: string | null; candidate_names: string[] }
interface ActionRow { action_code: string; action_name: string; operator_id: string; operator_name: string | null; comment: string | null; occurred_at: string }
interface TicketDetail {
  ticket: TicketRow & { flow_name: string | null; catalog_name: string | null; sla_name: string | null; plan_entry_date: string | null; plan_leave_date: string | null; reason: string | null; description: string | null; first_accepted_at: string | null; finished_at: string | null; closed_at: string | null };
  stages: Stage[];
  materials: { material_id: string; name: string; required: boolean; file_name: string | null }[];
  approvals: { stage_id: string; user_id: string; decision: string; comment: string | null }[];
  actions: ActionRow[];
  allowed_actions: string[];
  avoidance: { hit: boolean; message: string | null };
}
interface FlowStage { stage_kind: string; stage_name: string; seq: number; handler_type: string; handler_ref: string | null; approve_mode: string }
interface Flow {
  flow_id: string; flow_name: string; flow_type: string; entry_type: string | null; current_flow_version: number; is_builtin: boolean; status: string;
  row_version: number; updated_at: string; inflight_count: number; draft_version: number | null; stages: FlowStage[];
  materials: { name: string; required_stage: string; required: boolean }[];
}
interface CatalogNode {
  catalog_id: string; parent_id: string | null; node_type: string; name: string; flow_id: string | null; sla_id: string | null; flow_name: string | null; sla_name: string | null;
  biz_scope: string[]; acl: { subject_type: string; subject_id: string | null }[]; status: string; sort_no: number; description: string | null; row_version: number; updated_at: string;
  children: CatalogNode[];
}
interface Biz { biz_id: string; biz_name: string; biz_level: string }
interface Person { person_id: string; name: string }

interface OffboardingItem { item_id?: string; item_type: string; target_id?: string; status: string; result_msg?: string }
interface OffboardingHandover { ci_id: string; target_person_id?: string; result?: string; maint_id?: string }
interface OffboardingRow {
  offboard_id?: string; offboarding_id?: string; id?: string;
  person_id: string; person_name?: string;
  successor_user_id?: string; handover_person_id?: string; handover_person_name?: string;
  reason: string; status?: string;
  items?: OffboardingItem[];
  handovers?: OffboardingHandover[];
  account_disabled?: boolean | string; maintenance_handover?: boolean | string; authorization_revoked?: boolean | string;
}
type OffboardingList = OffboardingRow[] | { items?: OffboardingRow[]; records?: OffboardingRow[]; list?: OffboardingRow[] };
const offboardingUnavailable = "离场交接接口尚未上线，后端就绪后即可发起";
const offboardingError = (e: unknown) => e instanceof ApiError && [404, 405].includes(e.status) ? offboardingUnavailable : describeError(e);
const recoveryStatus = (v: boolean | string | undefined) => v === true || v === "COMPLETED" || v === "DONE" ? "已完成" : v === false || v === "PENDING" ? "待完成" : v === "FAILED" ? "失败" : v === "PROCESSING" || v === "RUNNING" ? "处理中" : "—";
function groupItemStatus(items: OffboardingItem[] | undefined, types: string[], fallback: boolean | string | undefined): string {
  const matched = (items ?? []).filter(i => types.includes(i.item_type));
  if (matched.length === 0) return recoveryStatus(fallback);
  const statuses = matched.map(i => i.status);
  if (statuses.some(s => s === "FAILED")) return "失败";
  if (statuses.some(s => s === "PROCESSING" || s === "RUNNING")) return "处理中";
  if (statuses.some(s => s === "PENDING")) return "待完成";
  if (statuses.every(s => s === "DONE" || s === "COMPLETED")) return "已完成";
  return recoveryStatus(statuses[0]);
}

function Offboarding({ active }: { active: boolean }) {
  const [rows, setRows] = useState<OffboardingRow[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form] = Form.useForm<{ person_id: string; successor_user_id: string; reason: string }>();
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const data = await api.get<OffboardingList>("/entry/offboarding");
      setRows(Array.isArray(data) ? data : data.items ?? data.records ?? data.list ?? []);
    } catch (e) { setRows([]); setError(offboardingError(e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { if (active) void load(); }, [active, load]);
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const values = await form.validateFields();
      await api.post("/entry/offboarding", {
        person_id: values.person_id.trim(),
        successor_user_id: values.successor_user_id.trim(),
        reason: values.reason.trim(),
      });
      message.success("离场交接发起成功"); setOpen(false); await load();
    } catch (e) { if (e instanceof Error) message.error(offboardingError(e)); }
    finally { setBusy(false); }
  };
  return <>
    <div className="svc-toolbar"><div /><Button type="primary" onClick={() => { form.resetFields(); setOpen(true); }}>发起离场交接</Button></div>
    {error ? <Alert type="warning" showIcon message={error} /> : null}
    <Table<OffboardingRow> loading={loading} rowKey={r => r.offboard_id ?? r.offboarding_id ?? r.id ?? r.person_id} dataSource={rows} columns={[
      { title: "离场人员", render: (_, r) => r.person_name ? `${r.person_name}（${r.person_id}）` : r.person_id },
      { title: "接手维护人", render: (_, r) => r.handover_person_name ?? r.successor_user_id ?? r.handover_person_id ?? (r.handovers && r.handovers.length > 0 ? `${r.handovers[0].target_person_id ?? "已交接"}（${r.handovers.length} 台主机）` : "—") },
      { title: "离场原因", dataIndex: "reason" },
      { title: "账号停用", render: (_, r) => groupItemStatus(r.items, ["ACCOUNT"], r.account_disabled) },
      { title: "维护关系交接", render: (_, r) => groupItemStatus(r.items, ["MAINTAIN", "MEMBERSHIP"], r.maintenance_handover) },
      { title: "授权与令牌失效", render: (_, r) => groupItemStatus(r.items, ["TOKEN", "GW_GRANT", "LLM_GRANT", "WORKLOAD"], r.authorization_revoked) },
    ]} />
    <Modal open={open} title="发起离场交接" destroyOnHidden onCancel={() => setOpen(false)} onOk={submit} confirmLoading={busy} okText="提交离场交接">
      <Form form={form} layout="vertical" preserve={false}>
        <Form.Item name="person_id" label="离场人员" rules={[{ required: true, whitespace: true, message: "请输入离场人员编号" }]}><Input placeholder="如 P000017" /></Form.Item>
        <Form.Item name="successor_user_id" label="接手维护人账号（如 ops01）" rules={[{ required: true, whitespace: true, message: "请输入接手维护人账号" }]}><Input placeholder="如 ops01" /></Form.Item>
        <Form.Item name="reason" label="离场原因" rules={[{ required: true, whitespace: true, message: "请输入离场原因" }]}><Input.TextArea maxLength={1000} /></Form.Item>
      </Form>
    </Modal>
  </>;
}

const statusText = (v: string) => <span className={ABNORMAL_TICKET.has(v) ? "svc-abnormal" : undefined}>{label(TICKET_STATUS, v)}</span>;

export default function EntryPage({ tab }: { tab: string }) {
  const [activeTab, setActiveTab] = useState("entry");
  const { state } = useAuth();
  const roles = state.kind === "authenticated" ? state.me.roles : [];
  const canAdmin = roles.includes("R1");
  if (tab === "catalog") return <CatalogTab canAdmin={canAdmin} />;
  if (tab === "flows") return <FlowTab canAdmin={canAdmin} />;
  return <Tabs activeKey={activeTab} onChange={setActiveTab} items={[{ key: "entry", label: "入场工单", children: <TicketTab /> }, { key: "offboarding", label: "离场与交接", children: <Offboarding active={activeTab === "offboarding"} /> }]} />;
}

// ---------------- 工单列表 ----------------
function TicketTab() {
  const [rows, setRows] = useState<TicketRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [view, setView] = useState("ALL");
  const [type, setType] = useState<string>();
  const [status, setStatus] = useState<string>();
  const [keyword, setKeyword] = useState("");
  const [detailNo, setDetailNo] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const d = await api.get<Page<TicketRow>>("/tickets", { page, page_size: 20, view, ticket_type: type, status, keyword, sort: "submitted_at:desc" });
      setRows(d.items);
      setTotal(d.total);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setLoading(false);
    }
  }, [page, view, type, status, keyword]);
  useEffect(() => { void load(); }, [load]);

  return (
    <>
      <div className="svc-toolbar">
        <div className="svc-filters">
          <Radio.Group value={view} onChange={(e) => { setView(e.target.value); setPage(1); }} optionType="button"
            options={[{ value: "ALL", label: "全部工单" }, { value: "TODO", label: "待我办理" }, { value: "MINE", label: "我提交的" }]} />
          <Select allowClear placeholder="工单类型" style={{ width: 120 }} value={type} onChange={(v) => { setType(v); setPage(1); }} options={options(TICKET_TYPE)} />
          <Select allowClear placeholder="工单状态" style={{ width: 120 }} value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={options(TICKET_STATUS)} />
          <Input.Search allowClear placeholder="工单编号、标题或人员" style={{ width: 220 }} onSearch={(v) => { setKeyword(v.trim()); setPage(1); }} />
        </div>
        <Button type="primary" onClick={() => setCreating(true)}>新建工单</Button>
      </div>
      {error ? <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} /> : null}
      <Table<TicketRow>
        rowKey="ticket_no"
        size="middle"
        loading={loading}
        dataSource={rows}
        pagination={{ current: page, pageSize: 20, total, showTotal: (t) => "共 " + t + " 条", onChange: setPage }}
        columns={[
          { title: "工单编号", dataIndex: "ticket_no", render: (v: string) => <Button type="link" className="svc-link" onClick={() => setDetailNo(v)}>{v}</Button> },
          { title: "标题", dataIndex: "title" },
          { title: "类型", dataIndex: "ticket_type", render: (v: string) => label(TICKET_TYPE, v) },
          { title: "来源", dataIndex: "source", render: (v: string) => label(SOURCE, v) },
          { title: "业务系统", dataIndex: "biz_name", render: (v: string | null, r) => dash(v ?? r.biz_id) },
          { title: "申请人", dataIndex: "applicant_name", render: (v: string | null, r) => dash(v ?? r.applicant_id) },
          { title: "当前阶段", dataIndex: "current_stage_name", render: dash },
          { title: "当前处理人", dataIndex: "assignee_name", render: dash },
          { title: "状态", dataIndex: "status", render: statusText },
          { title: "提交时间", dataIndex: "submitted_at", render: fmtTime },
        ]}
      />
      <TicketDrawer ticketNo={detailNo} onClose={() => setDetailNo(null)} onChanged={load} />
      <CreateTicketModal open={creating} onClose={() => setCreating(false)} onCreated={() => { setCreating(false); void load(); }} />
    </>
  );
}

type Dialog = "return" | "transfer" | "suspend" | "approve" | "terminate" | null;

function TicketDrawer({ ticketNo, onClose, onChanged }: { ticketNo: string | null; onClose: () => void; onChanged: () => void }) {
  const [d, setD] = useState<TicketDetail | null>(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [form] = Form.useForm();
  const [candidates, setCandidates] = useState<{ user_id: string; name: string; avoided: boolean; current: boolean }[]>([]);

  const load = useCallback(async () => {
    if (!ticketNo) return;
    setError("");
    try {
      setD(await api.get<TicketDetail>("/tickets/" + ticketNo));
    } catch (e) {
      setError(describeError(e));
    }
  }, [ticketNo]);
  useEffect(() => { setD(null); void load(); }, [load]);

  const act = async (path: string, body: Record<string, unknown>, okText: string) => {
    if (!d) return;
    setBusy(true);
    try {
      await api.post("/tickets/" + d.ticket.ticket_no + "/" + path, { row_version: d.ticket.row_version, stage_id: d.ticket.current_stage_id ?? undefined, ...body });
      message.success(okText);
      setDialog(null);
      form.resetFields();
      await load();
      onChanged();
    } catch (e) {
      message.error(describeError(e));
      await load();
    } finally {
      setBusy(false);
    }
  };

  const openDialog = async (kind: Dialog) => {
    form.resetFields();
    if (kind === "transfer" && d) {
      try { setCandidates(await api.get("/tickets/" + d.ticket.ticket_no + "/transfer-candidates")); } catch { setCandidates([]); }
    }
    setDialog(kind);
  };

  const submitDialog = async () => {
    const v = await form.validateFields();
    if (dialog === "return") await act("return", { action_code: "A12", reason: v.reason }, "已退回");
    if (dialog === "suspend") await act("suspend", { action_code: "A13", reason: v.reason }, "已挂起");
    if (dialog === "terminate") await act("terminate", { action_code: "A21", reason: v.reason }, "已终止");
    if (dialog === "approve") await act("approve", { action_code: "A09", comment: v.comment, result: v.comment }, "已通过");
    if (dialog === "transfer") await act("transfer", { action_code: d?.ticket.status === "PENDING_ACCEPT" ? "A19" : "A20", target_user_id: v.target_user_id, reason: v.reason }, "已改派");
  };

  const a = d?.allowed_actions ?? [];
  const t = d?.ticket;
  const currentIdx = d ? d.stages.findIndex((s) => s.stage_id === t?.current_stage_id) : -1;

  return (
    <>
    <Drawer open={!!ticketNo} width={880} onClose={onClose} title={t ? t.ticket_no + " " + t.title : "工单详情"} destroyOnHidden>
      {error ? <Alert type="error" showIcon message={error} /> : null}
      {d && t ? (
        <>
          {d.avoidance.hit ? <Alert type="warning" showIcon message={d.avoidance.message} description="回避规则：申请人、创建人及入场人员本人不能受理或审批该工单。" style={{ marginBottom: 12 }} /> : null}
          <Space wrap style={{ marginBottom: 12 }}>
            {a.includes("A05") || a.includes("A07") ? <Button type="primary" loading={busy} onClick={() => act("accept", { action_code: a.includes("A05") ? "A05" : "A07" }, "已受理")}>受理工单</Button> : null}
            {a.includes("A09") ? <Button type="primary" onClick={() => openDialog("approve")}>审批通过</Button> : null}
            {a.includes("A12") ? <Button onClick={() => openDialog("return")}>退回工单</Button> : null}
            {a.includes("A13") ? <Button onClick={() => openDialog("suspend")}>挂起工单</Button> : null}
            {a.includes("A14") ? <Button loading={busy} onClick={() => act("resume", { action_code: "A14" }, "已恢复")}>恢复工单</Button> : null}
            {a.includes("A19") || a.includes("A20") ? <Button onClick={() => openDialog("transfer")}>改派工单</Button> : null}
            {a.includes("A16") ? <Button loading={busy} onClick={() => act("resubmit", { action_code: "A16" }, "已重新提交")}>重新提交</Button> : null}
            {a.includes("A06") ? <Popconfirm title="确认撤回该工单？" onConfirm={() => act("withdraw", { action_code: "A06" }, "已撤回")}><Button>撤回工单</Button></Popconfirm> : null}
            {a.includes("A22") ? <Popconfirm title="确认关闭该工单？" onConfirm={() => act("close", { action_code: "A22" }, "已关闭")}><Button type="primary">确认关闭</Button></Popconfirm> : null}
            {a.includes("A21") ? <Button danger onClick={() => openDialog("terminate")}>终止工单</Button> : null}
          </Space>
          {t.ticket_type === "ENTRY" ? (
            <Steps className="svc-stages" size="small" current={Math.max(0, currentIdx)}
              status={t.status === "RETURNED" ? "error" : undefined}
              items={d.stages.map((s) => ({ title: s.stage_name, description: label(STAGE_STATUS, s.status) }))} />
          ) : null}
          <Descriptions size="small" column={2} bordered items={[
            { key: "type", label: "工单类型", children: label(TICKET_TYPE, t.ticket_type) },
            { key: "status", label: "工单状态", children: statusText(t.status) },
            { key: "flow", label: "流程", children: dash(t.flow_name) },
            { key: "catalog", label: "服务项", children: dash(t.catalog_name) },
            { key: "biz", label: "业务系统", children: dash(t.biz_name ?? t.biz_id) },
            { key: "sla", label: "SLA 策略", children: t.sla_name ?? "未配置 SLA" },
            { key: "applicant", label: "申请人", children: dash(t.applicant_name ?? t.applicant_id) },
            { key: "source", label: "来源", children: label(SOURCE, t.source) },
            ...(t.ticket_type === "ENTRY" ? [
              { key: "person", label: "入场人员", children: dash(t.person_name ?? t.person_id) + (t.person_id ? "（" + t.person_id + "）" : "") },
              { key: "plan", label: "计划入场 / 离场", children: dash(t.plan_entry_date) + " / " + dash(t.plan_leave_date) },
            ] : [{ key: "urgency", label: "紧急程度", children: label(URGENCY, t.urgency) }]),
            { key: "submitted", label: "提交时间", children: fmtTime(t.submitted_at) },
            { key: "accepted", label: "首次受理时间", children: fmtTime(t.first_accepted_at) },
            { key: "reason", label: t.ticket_type === "ENTRY" ? "入场事由" : "描述", children: dash(t.reason ?? t.description), span: 2 },
          ]} />
          <div className="svc-subtitle">阶段进度</div>
          <Table<Stage> rowKey="stage_id" size="small" pagination={false} dataSource={d.stages} columns={[
            { title: "顺序", dataIndex: "seq", align: "right", width: 60 },
            { title: "阶段", dataIndex: "stage_name" },
            { title: "阶段状态", dataIndex: "status", render: (v: string) => label(STAGE_STATUS, v) },
            { title: "处理人", dataIndex: "assignee_name", render: dash },
            { title: "候选人", dataIndex: "candidate_names", render: (v: string[]) => (v.length ? v.join("、") : "—") },
            { title: "轮次", dataIndex: "round_no", align: "right", width: 60 },
          ]} />
          {d.materials.length ? (
            <>
              <div className="svc-subtitle">入场材料</div>
              <Table rowKey="material_id" size="small" pagination={false} dataSource={d.materials} columns={[
                { title: "材料", dataIndex: "name" },
                { title: "是否必交", dataIndex: "required", render: (v: boolean) => (v ? "必交" : "选交") },
                { title: "附件", dataIndex: "file_name", render: (v: string | null) => v ?? <span className="svc-abnormal">未提交</span> },
              ]} />
            </>
          ) : null}
          <div className="svc-subtitle">流转记录</div>
          <Timeline items={d.actions.map((x, i) => ({
            key: i,
            children: <span>{fmtTime(x.occurred_at)}　{x.action_name}　{dash(x.operator_name ?? x.operator_id)}{x.comment ? "　" + x.comment : ""}</span>,
          }))} />
        </>
      ) : null}

    </Drawer>
      <Modal open={dialog !== null} title={dialog === "return" ? "退回工单" : dialog === "transfer" ? "改派工单" : dialog === "suspend" ? "挂起工单" : dialog === "terminate" ? "终止工单" : "审批通过"}
        onCancel={() => setDialog(null)} onOk={submitDialog} confirmLoading={busy} okText="提交" destroyOnHidden>
        <Form form={form} layout="vertical">
          {dialog === "transfer" ? (
            <Form.Item name="target_user_id" label="目标处理人" rules={[{ required: true, message: "请选择目标处理人" }]}>
              <Select options={candidates.map((c) => ({ value: c.user_id, label: c.name + "（" + c.user_id + "）" + (c.avoided ? " — 需回避" : ""), disabled: c.avoided || c.current }))} />
            </Form.Item>
          ) : null}
          {dialog === "approve" ? (
            <Form.Item name="comment" label="审批意见"><Input.TextArea rows={3} maxLength={200} /></Form.Item>
          ) : (
            <Form.Item name="reason" label={dialog === "return" ? "退回原因" : dialog === "transfer" ? "改派原因" : dialog === "suspend" ? "挂起原因" : "终止原因"}
              rules={dialog === "suspend" ? [{ required: true, message: "请填写原因" }] : [{ required: true, message: "请填写原因" }, { min: 5, max: 200, message: "原因须为 5–200 字" }]}>
              <Input.TextArea rows={3} maxLength={200} />
            </Form.Item>
          )}
        </Form>
      </Modal>
    </>
  );
}

function CreateTicketModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const [form] = Form.useForm();
  const [catalogs, setCatalogs] = useState<CatalogNode[]>([]);
  const [flows, setFlows] = useState<Flow[]>([]);
  const [biz, setBiz] = useState<Biz[]>([]);
  const [persons, setPersons] = useState<Person[]>([]);
  const [busy, setBusy] = useState(false);
  const type = Form.useWatch("ticket_type", form) ?? "ENTRY";

  useEffect(() => {
    if (!open) return;
    form.resetFields();
    form.setFieldsValue({ ticket_type: "ENTRY", urgency: "MEDIUM" });
    void (async () => {
      try {
        const [c, f, b] = await Promise.all([
          api.get<{ nodes: CatalogNode[] }>("/portal/catalogs"),
          api.get<Page<Flow>>("/flows", { page_size: 100, status: "PUBLISHED" }).catch(() => ({ items: [] as Flow[] })),
          api.get<Page<Biz>>("/cmdb/biz", { page_size: 100 }),
        ]);
        const flat: CatalogNode[] = [];
        const walk = (ns: CatalogNode[]) => ns.forEach((n) => { if (n.node_type === "ITEM") flat.push(n); walk(n.children ?? []); });
        walk(c.nodes);
        setCatalogs(flat);
        setFlows(f.items);
        setBiz(b.items);
      } catch (e) {
        message.error(describeError(e));
      }
      try { setPersons(await api.get<Person[]>("/service/persons")); } catch { setPersons([]); }
    })();
  }, [open, form]);

  const submit = async () => {
    const v = await form.validateFields();
    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        ticket_type: v.ticket_type, catalog_id: v.catalog_id, flow_id: v.catalog_id ? undefined : v.flow_id, biz_id: v.biz_id, urgency: v.urgency, title: v.title,
      };
      if (v.ticket_type === "ENTRY") {
        body.person_id = v.person_id;
        body.plan_entry_date = v.plan_entry_date.format("YYYY-MM-DD");
        body.plan_leave_date = v.plan_leave_date.format("YYYY-MM-DD");
        body.reason = v.reason;
      } else {
        body.description = v.reason;
      }
      const r = await api.post<{ ticket_no: string }>("/tickets", body);
      message.success("工单 " + r.ticket_no + " 已提交");
      onCreated();
    } catch (e) {
      message.error(describeError(e));
    } finally {
      setBusy(false);
    }
  };

  const items = catalogs.filter((c) => {
    const f = flows.find((x) => x.flow_id === c.flow_id);
    return !f || f.flow_type === type;
  });

  return (
    <Modal open={open} title="新建工单" onCancel={onClose} onOk={submit} confirmLoading={busy} okText="提交工单" destroyOnHidden width={640}>
      <Form form={form} layout="vertical">
        <Form.Item name="ticket_type" label="工单类型" rules={[{ required: true }]}>
          <Radio.Group options={[{ value: "ENTRY", label: "入场" }, { value: "REQUEST", label: "请求" }]} onChange={() => form.setFieldsValue({ catalog_id: undefined, flow_id: undefined })} />
        </Form.Item>
        <div className="svc-grid">
          <Form.Item name="catalog_id" label="服务项">
            <Select allowClear placeholder="从服务目录选择" options={items.map((c) => ({ value: c.catalog_id, label: c.name }))}
              onChange={(v) => { const c = catalogs.find((x) => x.catalog_id === v); if (c && c.biz_scope.length === 1) form.setFieldValue("biz_id", c.biz_scope[0]); }} />
          </Form.Item>
          <Form.Item noStyle shouldUpdate={(p, c) => p.catalog_id !== c.catalog_id}>
            {({ getFieldValue }) => !getFieldValue("catalog_id") ? (
              <Form.Item name="flow_id" label="流程" rules={[{ required: true, message: "未选服务项时须选择流程" }]}>
                <Select options={flows.filter((f) => f.flow_type === type).map((f) => ({ value: f.flow_id, label: f.flow_name }))} />
              </Form.Item>
            ) : null}
          </Form.Item>
          <Form.Item name="biz_id" label="业务系统" rules={[{ required: true, message: "请选择业务系统" }]}>
            <Select options={biz.map((b) => ({ value: b.biz_id, label: b.biz_name }))} />
          </Form.Item>
          <Form.Item name="urgency" label="紧急程度"><Select options={options(URGENCY)} /></Form.Item>
          {type === "ENTRY" ? (
            <>
              <Form.Item name="person_id" label="入场人员" rules={[{ required: true, message: "请选择人员档案" }]}>
                <Select showSearch optionFilterProp="label" options={persons.map((p) => ({ value: p.person_id, label: p.name + "（" + p.person_id + "）" }))} />
              </Form.Item>
              <Form.Item name="plan_entry_date" label="计划入场日" rules={[{ required: true, message: "请选择计划入场日" }]}><DatePicker style={{ width: "100%" }} /></Form.Item>
              <Form.Item name="plan_leave_date" label="计划离场日" dependencies={["plan_entry_date"]} rules={[{ required: true, message: "请选择计划离场日" }, ({ getFieldValue }) => ({
                validator: (_, v) => !v || !getFieldValue("plan_entry_date") || v.isAfter(getFieldValue("plan_entry_date")) ? Promise.resolve() : Promise.reject(new Error("计划离场日须晚于计划入场日")),
              })]}><DatePicker style={{ width: "100%" }} /></Form.Item>
            </>
          ) : (
            <Form.Item name="title" label="标题" rules={[{ required: true, message: "请填写标题" }]}><Input maxLength={100} /></Form.Item>
          )}
        </div>
        <Form.Item name="reason" label={type === "ENTRY" ? "入场事由" : "描述"}><Input.TextArea rows={3} maxLength={500} /></Form.Item>
      </Form>
    </Modal>
  );
}

// ---------------- 服务目录 ----------------
function aclText(acl: CatalogNode["acl"]) {
  return acl.map((a) => a.subject_type === "ALL" ? "全员" : label(ACL_TYPE, a.subject_type) + (a.subject_id ? "：" + (ROLE_NAME[a.subject_id] ?? a.subject_id) : "")).join("、");
}

function CatalogTab({ canAdmin }: { canAdmin: boolean }) {
  const [nodes, setNodes] = useState<CatalogNode[]>([]);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ node: CatalogNode | null; parent: string | null } | null>(null);
  const [portal, setPortal] = useState<CatalogNode[] | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const d = await api.get<{ nodes: CatalogNode[] }>("/catalogs");
      setNodes(d.nodes);
    } catch (e) { setError(describeError(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const flat = useMemo(() => { const out: CatalogNode[] = []; const walk = (ns: CatalogNode[]) => ns.forEach((n) => { out.push(n); walk(n.children ?? []); }); walk(nodes); return out; }, [nodes]);
  const current = flat.find((n) => n.catalog_id === selected) ?? null;
  const treeData: DataNode[] = useMemo(() => {
    const conv = (ns: CatalogNode[]): DataNode[] => ns.map((n) => ({ key: n.catalog_id, title: n.name + (n.status === "OFFLINE" ? "（下架）" : ""), children: conv(n.children ?? []) }));
    return conv(nodes);
  }, [nodes]);

  const toggle = async (n: CatalogNode) => {
    try {
      await api.post("/catalogs/" + n.catalog_id + (n.status === "ONLINE" ? "/offline" : "/online"), { row_version: n.row_version });
      message.success(n.status === "ONLINE" ? "已下架" : "已上架");
      await load();
    } catch (e) { message.error(describeError(e)); }
  };
  const remove = async (n: CatalogNode) => {
    try {
      await api.del("/catalogs/" + n.catalog_id);
      message.success("已删除");
      setSelected(null);
      await load();
    } catch (e) { message.error(describeError(e)); }
  };
  const preview = async () => {
    try { setPortal((await api.get<{ nodes: CatalogNode[] }>("/portal/catalogs")).nodes); } catch (e) { message.error(describeError(e)); }
  };

  return (
    <>
      <div className="svc-toolbar">
        <div className="svc-filters"><Button onClick={preview}>预览可见目录</Button></div>
        {canAdmin ? <Button type="primary" onClick={() => setEditing({ node: null, parent: current?.node_type === "CATEGORY" ? current.catalog_id : null })}>新建目录</Button> : null}
      </div>
      {error ? <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} /> : null}
      <div className="svc-split">
        <div className="svc-side">
          <Tree treeData={treeData} defaultExpandAll selectedKeys={selected ? [selected] : []} onSelect={(k) => setSelected(k.length ? String(k[0]) : null)} />
        </div>
        <div>
          {current ? (
            <>
              <Descriptions size="small" column={2} bordered title={current.name} items={[
                { key: "id", label: "目录编号", children: current.catalog_id },
                { key: "type", label: "节点类型", children: current.node_type === "CATEGORY" ? "分类" : "服务项" },
                { key: "status", label: "上架状态", children: label(CATALOG_STATUS, current.status) },
                { key: "sort", label: "排序", children: current.sort_no },
                { key: "flow", label: "绑定流程", children: dash(current.flow_name) },
                { key: "sla", label: "SLA 策略", children: current.node_type === "ITEM" ? current.sla_name ?? "按匹配规则裁决" : "—" },
                { key: "biz", label: "可选业务系统", children: current.biz_scope.length ? current.biz_scope.join("、") : "不限" },
                { key: "acl", label: "访问权限", children: aclText(current.acl) },
                { key: "desc", label: "服务说明", children: dash(current.description), span: 2 },
                { key: "updated", label: "更新时间", children: fmtTime(current.updated_at) },
              ]} />
              {canAdmin ? (
                <Space style={{ marginTop: 12 }}>
                  <Button onClick={() => setEditing({ node: current, parent: current.parent_id })}>编辑目录</Button>
                  <Button onClick={() => toggle(current)}>{current.status === "ONLINE" ? "下架目录" : "上架目录"}</Button>
                  <Popconfirm title="确认删除该目录？" onConfirm={() => remove(current)}><Button danger disabled={current.status === "ONLINE"}>删除目录</Button></Popconfirm>
                </Space>
              ) : null}
            </>
          ) : <div className="svc-note">在左侧选择目录节点查看详情</div>}
        </div>
      </div>
      <CatalogModal state={editing} categories={flat.filter((n) => n.node_type === "CATEGORY")} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />
      <Modal open={portal !== null} title="当前账号可见的服务目录" footer={null} onCancel={() => setPortal(null)}>
        {portal && portal.length ? <Tree defaultExpandAll treeData={(function conv(ns: CatalogNode[]): DataNode[] { return ns.map((n) => ({ key: n.catalog_id, title: n.name, children: conv(n.children ?? []) })); })(portal)} /> : <div className="svc-note">没有可见的服务项</div>}
      </Modal>
    </>
  );
}

function CatalogModal({ state, categories, onClose, onSaved }: { state: { node: CatalogNode | null; parent: string | null } | null; categories: CatalogNode[]; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const [flows, setFlows] = useState<Flow[]>([]);
  const [slas, setSlas] = useState<{ sla_id: string; sla_name: string }[]>([]);
  const [biz, setBiz] = useState<Biz[]>([]);
  const [busy, setBusy] = useState(false);
  const nodeType = Form.useWatch("node_type", form);
  const aclType = Form.useWatch("acl_type", form);
  const editing = state?.node ?? null;

  useEffect(() => {
    if (!state) return;
    const n = state.node;
    form.resetFields();
    form.setFieldsValue(n ? {
      name: n.name, node_type: n.node_type, parent_id: n.parent_id ?? undefined, flow_id: n.flow_id ?? undefined, sla_id: n.sla_id ?? undefined,
      biz_scope: n.biz_scope, description: n.description ?? undefined, acl_type: n.acl[0]?.subject_type ?? "ALL",
      acl_ids: n.acl.filter((a) => a.subject_id).map((a) => a.subject_id as string),
    } : { node_type: "ITEM", parent_id: state.parent ?? undefined, acl_type: "ALL", biz_scope: [] });
    void (async () => {
      try {
        const [f, s, b] = await Promise.all([
          api.get<Page<Flow>>("/flows", { page_size: 100, status: "PUBLISHED" }),
          api.get<Page<{ sla_id: string; sla_name: string }>>("/slas", { page_size: 100, status: "ENABLED" }),
          api.get<Page<Biz>>("/cmdb/biz", { page_size: 100 }),
        ]);
        setFlows(f.items); setSlas(s.items); setBiz(b.items);
      } catch (e) { message.error(describeError(e)); }
    })();
  }, [state, form]);

  const save = async () => {
    const v = await form.validateFields();
    setBusy(true);
    try {
      const acl = v.acl_type === "ALL" ? [{ subject_type: "ALL", subject_id: null }] : (v.acl_ids as string[]).map((id) => ({ subject_type: v.acl_type, subject_id: id }));
      const body = {
        name: v.name, parent_id: v.parent_id ?? null, node_type: v.node_type, flow_id: v.node_type === "ITEM" ? v.flow_id : undefined,
        sla_id: v.node_type === "ITEM" ? v.sla_id ?? null : undefined, biz_scope: v.biz_scope ?? [], acl, description: v.description,
      };
      if (editing) await api.put("/catalogs/" + editing.catalog_id, { ...body, row_version: editing.row_version });
      else await api.post("/catalogs", body);
      message.success(editing ? "目录已保存" : "目录已新建，默认下架");
      onSaved();
    } catch (e) { message.error(describeError(e)); } finally { setBusy(false); }
  };

  return (
    <Modal open={!!state} title={editing ? "编辑目录" : "新建目录"} onCancel={onClose} onOk={save} confirmLoading={busy} okText="保存目录" destroyOnHidden width={640}>
      <Form form={form} layout="vertical">
        <div className="svc-grid">
          <Form.Item name="name" label="目录名称" rules={[{ required: true, message: "请填写目录名称" }]}><Input maxLength={50} /></Form.Item>
          <Form.Item name="node_type" label="节点类型" rules={[{ required: true }]}>
            <Radio.Group disabled={!!editing} options={[{ value: "CATEGORY", label: "分类" }, { value: "ITEM", label: "服务项" }]} />
          </Form.Item>
          <Form.Item name="parent_id" label="上级分类">
            <Select allowClear placeholder="顶级" options={categories.filter((c) => c.catalog_id !== editing?.catalog_id).map((c) => ({ value: c.catalog_id, label: c.name }))} />
          </Form.Item>
          {nodeType === "ITEM" ? (
            <>
              <Form.Item name="flow_id" label="绑定流程" rules={[{ required: true, message: "服务项须绑定已发布流程" }]}>
                <Select options={flows.map((f) => ({ value: f.flow_id, label: f.flow_name }))} />
              </Form.Item>
              <Form.Item name="sla_id" label="关联 SLA"><Select allowClear options={slas.map((s) => ({ value: s.sla_id, label: s.sla_name }))} /></Form.Item>
              <Form.Item name="biz_scope" label="可选业务系统"><Select mode="multiple" allowClear options={biz.map((b) => ({ value: b.biz_id, label: b.biz_name }))} /></Form.Item>
            </>
          ) : null}
          <Form.Item name="acl_type" label="访问权限" rules={[{ required: true }]} tooltip="受限目录仅对授权对象可见，未授权用户提单时被拒绝">
            <Select options={[{ value: "ALL", label: "全员" }, { value: "ROLE", label: "指定角色" }, { value: "GROUP", label: "申请人用户组" }, { value: "USER", label: "指定个人" }]} />
          </Form.Item>
          {aclType === "ROLE" ? <Form.Item name="acl_ids" label="授权角色" rules={[{ required: true, message: "请选择角色" }]}><Select mode="multiple" options={options(ROLE_NAME)} /></Form.Item> : null}
          {aclType === "GROUP" ? <Form.Item name="acl_ids" label="授权用户组" rules={[{ required: true, message: "请选择用户组" }]}><Select mode="multiple" options={[{ value: "GRP-APPLICANT", label: "申请人用户组" }]} /></Form.Item> : null}
          {aclType === "USER" ? <Form.Item name="acl_ids" label="授权账号" rules={[{ required: true, message: "请填写账号" }]}><Select mode="tags" /></Form.Item> : null}
        </div>
        <Form.Item name="description" label="服务说明"><Input.TextArea rows={2} maxLength={200} /></Form.Item>
      </Form>
    </Modal>
  );
}

// ---------------- 流程配置 ----------------
const HANDLER: Record<string, string> = { ROLE: "角色池", SPONSOR: "甲方负责人", USER: "指定人员", INHERIT: "沿用处理人", APPLICANT: "申请人" };

function FlowTab({ canAdmin }: { canAdmin: boolean }) {
  const [rows, setRows] = useState<Flow[]>([]);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<string>();
  const [type, setType] = useState<string>();
  const [detail, setDetail] = useState<Flow | null>(null);
  const [creating, setCreating] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setError("");
    try {
      const d = await api.get<Page<Flow>>("/flows", { page_size: 100, status, flow_type: type });
      setRows(d.items);
    } catch (e) { setError(describeError(e)); }
  }, [status, type]);
  useEffect(() => { void load(); }, [load]);

  const openDetail = async (id: string) => {
    try { setDetail(await api.get<Flow>("/flows/" + id)); } catch (e) { message.error(describeError(e)); }
  };
  const run = async (f: Flow, action: "publish" | "disable" | "republish" | "copy") => {
    try {
      if (action === "publish") {
        const v = await api.post<{ pass: boolean; errors: { stage: string; msg: string }[] }>("/flows/" + f.flow_id + "/validate", {});
        if (!v.pass) { message.error(v.errors.map((e) => e.stage + "：" + e.msg).join("；")); return; }
      }
      await api.post("/flows/" + f.flow_id + "/" + action, action === "copy" ? {} : { row_version: f.row_version });
      message.success({ publish: "流程已发布", disable: "流程已停用", republish: "流程已重新发布", copy: "已复制为草稿" }[action]);
      setDetail(null);
      await load();
    } catch (e) { message.error(describeError(e)); }
  };
  const remove = async (f: Flow) => {
    try { await api.del("/flows/" + f.flow_id); message.success("已删除"); await load(); } catch (e) { message.error(describeError(e)); }
  };
  const create = async () => {
    const v = await form.validateFields();
    try {
      await api.post("/flows", { flow_name: v.flow_name, flow_type: v.flow_type, entry_type: v.flow_type === "ENTRY" ? v.entry_type : undefined });
      message.success("流程草稿已保存");
      setCreating(false);
      await load();
    } catch (e) { message.error(describeError(e)); }
  };

  const ops = (f: Flow) => canAdmin ? (
    <Space size={4}>
      {f.status === "DRAFT" || f.draft_version ? <Button type="link" className="svc-link" onClick={() => run(f, "publish")}>发布</Button> : null}
      {f.status === "PUBLISHED" ? <Popconfirm title="确认停用该流程？" onConfirm={() => run(f, "disable")}><Button type="link" className="svc-link">停用</Button></Popconfirm> : null}
      {f.status === "DISABLED" ? <Button type="link" className="svc-link" onClick={() => run(f, "republish")}>重新发布</Button> : null}
      <Button type="link" className="svc-link" onClick={() => run(f, "copy")}>复制</Button>
      {!f.is_builtin && f.status !== "PUBLISHED" ? <Popconfirm title="确认删除该流程？" onConfirm={() => remove(f)}><Button type="link" danger className="svc-link">删除</Button></Popconfirm> : null}
    </Space>
  ) : null;

  return (
    <>
      <div className="svc-toolbar">
        <div className="svc-filters">
          <Select allowClear placeholder="流程类型" style={{ width: 130 }} value={type} onChange={setType} options={options(FLOW_TYPE)} />
          <Select allowClear placeholder="状态" style={{ width: 120 }} value={status} onChange={setStatus} options={options(FLOW_STATUS)} />
        </div>
        {canAdmin ? <Button type="primary" onClick={() => { form.resetFields(); form.setFieldsValue({ flow_type: "ENTRY", entry_type: "RESIDENT" }); setCreating(true); }}>新建流程</Button> : null}
      </div>
      {error ? <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} /> : null}
      <Table<Flow> rowKey="flow_id" size="middle" dataSource={rows} pagination={false} columns={[
        { title: "流程编号", dataIndex: "flow_id", render: (v: string) => <Button type="link" className="svc-link" onClick={() => openDetail(v)}>{v}</Button> },
        { title: "流程名称", dataIndex: "flow_name" },
        { title: "流程类型", dataIndex: "flow_type", render: (v: string) => label(FLOW_TYPE, v) },
        { title: "入场类型", dataIndex: "entry_type", render: (v: string | null) => label(ENTRY_TYPE, v) },
        { title: "在途工单数", dataIndex: "inflight_count", align: "right" },
        { title: "流程版本", dataIndex: "current_flow_version", align: "right" },
        { title: "状态", dataIndex: "status", render: (v: string) => label(FLOW_STATUS, v) },
        { title: "更新时间", dataIndex: "updated_at", render: fmtTime },
        { title: "操作", key: "op", render: (_, f) => ops(f) },
      ]} />
      <Drawer open={!!detail} width={720} title={detail ? detail.flow_id + " " + detail.flow_name : ""} onClose={() => setDetail(null)}>
        {detail ? (
          <>
            <Descriptions size="small" column={2} bordered items={[
              { key: "t", label: "流程类型", children: label(FLOW_TYPE, detail.flow_type) },
              { key: "e", label: "入场类型", children: label(ENTRY_TYPE, detail.entry_type) },
              { key: "s", label: "状态", children: label(FLOW_STATUS, detail.status) },
              { key: "v", label: "流程版本", children: detail.current_flow_version },
            ]} />
            {detail.flow_type === "ENTRY" ? <Steps className="svc-stages" size="small" current={-1} items={detail.stages.filter((s) => s.stage_kind !== "EXTRA").map((s) => ({ title: s.stage_name }))} style={{ marginTop: 16 }} /> : null}
            <div className="svc-subtitle">流程阶段</div>
            <Table<FlowStage> rowKey="seq" size="small" pagination={false} dataSource={detail.stages} columns={[
              { title: "顺序", dataIndex: "seq", align: "right", width: 60 },
              { title: "阶段", dataIndex: "stage_name" },
              { title: "处理人", dataIndex: "handler_type", render: (v: string, s) => label(HANDLER, v) + (s.handler_ref ? "（" + s.handler_ref + "）" : "") },
              { title: "审核方式", dataIndex: "approve_mode", render: (v: string) => ({ SINGLE: "单人审核", SEQUENTIAL: "多人逐一审核", ANY: "多人任意审核" } as Record<string, string>)[v] ?? v },
            ]} />
            {detail.materials.length ? (
              <>
                <div className="svc-subtitle">材料清单</div>
                <Table rowKey="name" size="small" pagination={false} dataSource={detail.materials} columns={[
                  { title: "材料", dataIndex: "name" },
                  { title: "所属阶段", dataIndex: "required_stage", render: (v: string) => detail.stages.find((s) => s.stage_kind === v)?.stage_name ?? v },
                  { title: "是否必交", dataIndex: "required", render: (v: boolean) => (v ? "必交" : "选交") },
                ]} />
              </>
            ) : null}
            <div style={{ marginTop: 12 }}>{ops(detail)}</div>
          </>
        ) : null}
      </Drawer>
      <Modal open={creating} title="新建流程" onCancel={() => setCreating(false)} onOk={create} okText="保存草稿" destroyOnHidden>
        <Form form={form} layout="vertical">
          <Form.Item name="flow_name" label="流程名称" rules={[{ required: true, message: "请填写流程名称" }, { min: 2, max: 50, message: "流程名称须为 2–50 字" }]}><Input /></Form.Item>
          <Form.Item name="flow_type" label="流程类型" rules={[{ required: true }]}><Radio.Group options={options(FLOW_TYPE)} /></Form.Item>
          <Form.Item noStyle shouldUpdate={(p, c) => p.flow_type !== c.flow_type}>
            {({ getFieldValue }) => getFieldValue("flow_type") === "ENTRY" ? (
              <Form.Item name="entry_type" label="入场类型" rules={[{ required: true, message: "请选择入场类型" }]}><Select options={options(ENTRY_TYPE)} /></Form.Item>
            ) : null}
          </Form.Item>
          <div className="svc-note">入场流程默认包含背景核查、面试、安全培训、入场四个阶段。</div>
        </Form>
      </Modal>
    </>
  );
}
