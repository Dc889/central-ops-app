import { useCallback, useEffect, useState } from "react";
import { Tabs, Alert, Button, Checkbox, Descriptions, Drawer, Form, Input, InputNumber, Modal, Popconfirm, Radio, Select, Space, Switch, Table, message } from "antd";
import { api, ApiError, describeError, type Page } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import {
  ANSWER_STATUS, ENABLE_STATUS, FOLLOWUP_STATUS, GROUP_MODE, RESPONDENT_TYPE, SCOPE_MODE, TICKET_ROLE, TRIGGER_EVENT, dash, fmtTime, label, options,
} from "./dict";
import "./service.css";

interface Survey {
  survey_id: string; name: string; priority: number; description: string | null; status: string; current_survey_version: number; scale: number; valid_days: number;
  dimensions: { dim_id: string; dim_name: string; sort_no: number; required: boolean }[]; answer_count: number; avg_score: number | null; row_version: number; updated_at: string;
}
interface Answer { answer_id: string; ticket_no: string; ticket_title: string | null; respondent_id: string; respondent_name: string | null; scores: Record<string, number>; total_score: number | null; suggestion: string | null; status: string; submitted_at: string | null }
interface Trigger {
  trigger_id: string; name: string; survey_id: string; survey_name: string | null; respondent_id: string; respondent_name: string | null; events: string[]; scope_mode: string; flow_ids: string[];
  delay_min: number; sample_pct: number; cooldown: number; status: string; row_version: number; updated_at: string;
}
interface Respondent { respondent_id: string; name: string; current_respondent_version: number; row_version: number; updated_at: string; config: { type: string[]; user_ids: string[]; group_ids: string[]; ticket_roles: string[]; group_mode: string | null; exclude_handlers: boolean } }
interface Followup {
  followup_id: string; answer_id: string; status: string; result: string | null; operator_name: string | null; finished_at: string | null; row_version: number;
  ticket_no: string | null; ticket_title: string | null; respondent_name: string | null; total_score: number | null; suggestion: string | null; submitted_at: string | null;
}
interface Flow { flow_id: string; flow_name: string }

interface PendingDimension { dim_id: string; sort_no?: number; dim_name: string; required?: boolean }
interface PendingSurvey {
  answer_id?: string; id?: string; survey_id?: string;
  survey_name?: string; name?: string;
  ticket_no?: string; ticket_title?: string | null;
  dimensions?: PendingDimension[];
}
type PendingList = PendingSurvey[] | { items?: PendingSurvey[]; records?: PendingSurvey[]; list?: PendingSurvey[] };
const DEFAULT_DIMENSIONS: PendingDimension[] = [
  { dim_id: "D1", sort_no: 1, dim_name: "响应速度", required: true },
  { dim_id: "D2", sort_no: 2, dim_name: "处理质量", required: true },
  { dim_id: "D3", sort_no: 3, dim_name: "服务态度", required: true },
];
const pendingId = (r: PendingSurvey) => r.answer_id ?? r.id ?? r.survey_id ?? "";
const pendingUnavailable = "待填问卷接口尚未上线，后端就绪后即可在线填答";
const pendingError = (e: unknown) => e instanceof ApiError && [404, 405].includes(e.status) ? pendingUnavailable : describeError(e);

function PendingSurveys({ active }: { active: boolean }) {
  const [rows, setRows] = useState<PendingSurvey[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<PendingSurvey | null>(null);
  const [busy, setBusy] = useState(false);
  const [form] = Form.useForm<{ scores?: Record<string, number>; suggestion?: string }>();
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const data = await api.get<PendingList>("/surveys/pending");
      setRows(Array.isArray(data) ? data : data.items ?? data.records ?? data.list ?? []);
    } catch (e) { setRows([]); setError(pendingError(e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { if (active) void load(); }, [active, load]);
  const dims = selected?.dimensions && selected.dimensions.length > 0
    ? [...selected.dimensions].sort((a, b) => (a.sort_no ?? 0) - (b.sort_no ?? 0))
    : DEFAULT_DIMENSIONS;
  const submit = async () => {
    const id = selected ? pendingId(selected) : "";
    if (!id || busy) return;
    setBusy(true);
    try {
      const values = await form.validateFields();
      await api.post("/surveys/" + encodeURIComponent(id) + "/submit", {
        scores: values.scores ?? {},
        suggestion: values.suggestion ?? "",
      });
      message.success("问卷提交成功"); setSelected(null); await load();
    } catch (e) { if (e instanceof Error) message.error(pendingError(e)); }
    finally { setBusy(false); }
  };
  return <>
    {error ? <Alert type="warning" showIcon message={error} /> : null}
    <Table<PendingSurvey> loading={loading} rowKey={pendingId} dataSource={rows} columns={[
      { title: "问卷名称", render: (_, r) => r.survey_name ?? r.name ?? pendingId(r) },
      { title: "工单编号", dataIndex: "ticket_no" },
      { title: "操作", render: (_, r) => <Button type="link" disabled={!pendingId(r)} onClick={() => { form.resetFields(); setSelected(r); }}>填写问卷</Button> },
    ]} />
    <Modal open={selected !== null} title={selected ? "填写问卷 · " + (selected.survey_name ?? selected.name ?? pendingId(selected)) : "填写问卷"} destroyOnHidden onCancel={() => setSelected(null)} onOk={submit} confirmLoading={busy} okText="提交问卷">
      <Form form={form} layout="vertical" preserve={false}>
        {dims.map(d => (
          <Form.Item key={d.dim_id} name={["scores", d.dim_id]} label={d.dim_name} rules={[...(d.required === false ? [] : [{ required: true, message: "请选择评分" }]), { type: "integer", min: 1, max: 5, message: "评分须为 1–5 分" }]}>
            <InputNumber min={1} max={5} precision={0} />
          </Form.Item>
        ))}
        <Form.Item name="suggestion" label="评价建议"><Input.TextArea maxLength={1000} /></Form.Item>
      </Form>
    </Modal>
  </>;
}

export default function SurveyPage({ tab }: { tab: string }) {
  const [activeTab, setActiveTab] = useState("overview");
  const { state } = useAuth();
  const roles = state.kind === "authenticated" ? state.me.roles : [];
  const canAdmin = roles.includes("R1");
  const canFollow = roles.some((r) => r === "R1" || r === "R5");
  if (tab === "triggers") return <TriggerTab canAdmin={canAdmin} />;
  if (tab === "respondents") return <RespondentTab canAdmin={canAdmin} canFollow={canFollow} />;
  return <Tabs activeKey={activeTab} onChange={setActiveTab} items={[{ key: "overview", label: "回访总览", children: <DesignTab canAdmin={canAdmin} /> }, { key: "pending", label: "待填问卷", children: <PendingSurveys active={activeTab === "pending"} /> }]} />;
}

// ---------------- 问卷设计 ----------------
function DesignTab({ canAdmin }: { canAdmin: boolean }) {
  const [rows, setRows] = useState<Survey[]>([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<{ row: Survey | null } | null>(null);
  const [results, setResults] = useState<{ survey: Survey; dims: { dim_id: string; dim_name: string; avg: number | null }[]; answers: Answer[] } | null>(null);

  const load = useCallback(async () => {
    setError("");
    try { setRows((await api.get<Page<Survey>>("/surveys", { page_size: 100 })).items); } catch (e) { setError(describeError(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const toggle = async (s: Survey) => {
    try {
      await api.post("/surveys/" + s.survey_id + (s.status === "ENABLED" ? "/disable" : "/enable"), { row_version: s.row_version });
      message.success(s.status === "ENABLED" ? "问卷已停用" : "问卷已启用");
      await load();
    } catch (e) { message.error(describeError(e)); }
  };
  const remove = async (s: Survey) => {
    try { await api.del("/surveys/" + s.survey_id); message.success("已删除"); await load(); } catch (e) { message.error(describeError(e)); }
  };
  const openResults = async (s: Survey) => {
    try {
      const r = await api.get<{ dims: { dim_id: string; dim_name: string; avg: number | null }[]; answers: Answer[] }>("/surveys/" + s.survey_id + "/results");
      setResults({ survey: s, dims: r.dims, answers: r.answers ?? [] });
    } catch (e) { message.error(describeError(e)); }
  };

  return (
    <>
      <div className="svc-toolbar">
        <div />
        {canAdmin ? <Button type="primary" onClick={() => setEditing({ row: null })}>新建问卷</Button> : null}
      </div>
      {error ? <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} /> : null}
      <Table<Survey> rowKey="survey_id" size="middle" dataSource={rows} pagination={false} columns={[
        { title: "问卷编号", dataIndex: "survey_id" },
        { title: "问卷名称", dataIndex: "name" },
        { title: "评价维度", dataIndex: "dimensions", render: (v: Survey["dimensions"]) => v.map((d) => d.dim_name).join("、") },
        { title: "评分制度", dataIndex: "scale", render: (v: number) => v + " 分制" },
        { title: "有效期", dataIndex: "valid_days", align: "right", render: (v: number) => v + " 天" },
        { title: "版本", dataIndex: "current_survey_version", align: "right" },
        { title: "回收份数", dataIndex: "answer_count", align: "right" },
        { title: "平均分", dataIndex: "avg_score", align: "right", render: (v: number | null) => (v === null ? "—" : v.toFixed(2)) },
        { title: "状态", dataIndex: "status", render: (v: string) => label(ENABLE_STATUS, v) },
        { title: "操作", key: "op", render: (_, s) => (
          <Space size={4}>
            <Button type="link" className="svc-link" onClick={() => openResults(s)}>评价记录</Button>
            {canAdmin ? <Button type="link" className="svc-link" onClick={() => setEditing({ row: s })}>编辑</Button> : null}
            {canAdmin ? <Button type="link" className="svc-link" onClick={() => toggle(s)}>{s.status === "ENABLED" ? "停用" : "启用"}</Button> : null}
            {canAdmin ? <Popconfirm title="确认删除该问卷？" onConfirm={() => remove(s)}><Button type="link" danger className="svc-link">删除</Button></Popconfirm> : null}
          </Space>
        ) },
      ]} />
      <SurveyModal state={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />
      <Drawer open={!!results} width={860} title={results ? results.survey.name + " · 评价记录" : ""} onClose={() => setResults(null)}>
        {results ? (
          <>
            <div className="svc-stats">
              {results.dims.map((d) => (
                <div key={d.dim_id}><div className="svc-stat-label">{d.dim_name}</div><div className="svc-stat-value">{d.avg === null ? "—" : d.avg.toFixed(2)}</div></div>
              ))}
            </div>
            <Table<Answer> rowKey="answer_id" size="small" dataSource={results.answers} pagination={false} columns={[
              { title: "答卷编号", dataIndex: "answer_id" },
              { title: "工单编号", dataIndex: "ticket_no" },
              { title: "工单标题", dataIndex: "ticket_title", render: dash },
              { title: "填写人", dataIndex: "respondent_name", render: (v: string | null, r) => dash(v ?? r.respondent_id) },
              ...results.survey.dimensions.map((d) => ({ title: d.dim_name, key: d.dim_id, align: "right" as const, render: (_: unknown, r: Answer) => dash(r.scores?.[d.dim_id]) })),
              { title: "总分", dataIndex: "total_score", align: "right", render: (v: number | null) => (v === null ? "—" : <span className={v <= 40 ? "svc-abnormal" : undefined}>{v.toFixed(2)}</span>) },
              { title: "评价建议", dataIndex: "suggestion", render: dash },
              { title: "状态", dataIndex: "status", render: (v: string) => label(ANSWER_STATUS, v) },
              { title: "提交时间", dataIndex: "submitted_at", render: fmtTime },
            ]} />
          </>
        ) : null}
      </Drawer>
    </>
  );
}

function SurveyModal({ state, onClose, onSaved }: { state: { row: Survey | null } | null; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const row = state?.row ?? null;
  useEffect(() => {
    if (!state) return;
    form.resetFields();
    const r = state.row;
    form.setFieldsValue(r ? { name: r.name, priority: r.priority, description: r.description ?? undefined, scale: r.scale, valid_days: r.valid_days, dimensions: r.dimensions.map((d) => d.dim_name).join("\n") }
      : { priority: 50, scale: 5, valid_days: 7, dimensions: "响应速度\n处理质量\n服务态度" });
  }, [state, form]);
  const save = async () => {
    const v = await form.validateFields();
    const dims = String(v.dimensions).split(/\n+/).map((s: string) => s.trim()).filter(Boolean);
    if (dims.length < 1 || dims.length > 8) { message.error("评价维度须为 1–8 项"); return; }
    setBusy(true);
    try {
      const body = { name: v.name, priority: v.priority, description: v.description, scale: v.scale, valid_days: v.valid_days, dimensions: dims.map((d: string, i: number) => ({ dim_name: d, sort_no: i + 1, required: true })) };
      if (row) await api.put("/surveys/" + row.survey_id, { ...body, row_version: row.row_version });
      else await api.post("/surveys", { ...body, status: "DISABLED" });
      message.success(row ? "问卷已保存" : "问卷已新建");
      onSaved();
    } catch (e) { message.error(describeError(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open={!!state} title={row ? "编辑问卷" : "新建问卷"} onCancel={onClose} onOk={save} confirmLoading={busy} okText="保存问卷" destroyOnHidden>
      <Form form={form} layout="vertical">
        <Form.Item name="name" label="问卷名称" rules={[{ required: true, message: "请填写问卷名称" }]}><Input maxLength={50} /></Form.Item>
        <div className="svc-grid">
          <Form.Item name="priority" label="优先级" rules={[{ required: true, message: "请填写优先级" }]}><InputNumber min={1} max={99} precision={0} style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="scale" label="评分制度" rules={[{ required: true }]}><Radio.Group options={[{ value: 5, label: "5 分制" }, { value: 10, label: "10 分制" }]} /></Form.Item>
          <Form.Item name="valid_days" label="有效填写期（天）" rules={[{ required: true, message: "请填写有效期" }]}><InputNumber min={1} precision={0} style={{ width: "100%" }} /></Form.Item>
        </div>
        <Form.Item name="dimensions" label="评价维度" tooltip="每行一个维度，1–8 项" rules={[{ required: true, message: "请填写评价维度" }]}><Input.TextArea rows={4} /></Form.Item>
        <Form.Item name="description" label="描述"><Input.TextArea rows={2} maxLength={200} /></Form.Item>
      </Form>
    </Modal>
  );
}

// ---------------- 触发规则 ----------------
function TriggerTab({ canAdmin }: { canAdmin: boolean }) {
  const [rows, setRows] = useState<Trigger[]>([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<{ row: Trigger | null } | null>(null);
  const load = useCallback(async () => {
    setError("");
    try { setRows((await api.get<Page<Trigger>>("/survey-triggers", { page_size: 100 })).items); } catch (e) { setError(describeError(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const toggle = async (t: Trigger) => {
    try {
      await api.post("/survey-triggers/" + t.trigger_id + (t.status === "ENABLED" ? "/disable" : "/enable"), { row_version: t.row_version });
      message.success(t.status === "ENABLED" ? "规则已停用" : "规则已启用");
      await load();
    } catch (e) { message.error(describeError(e)); }
  };
  const remove = async (t: Trigger) => {
    try { await api.del("/survey-triggers/" + t.trigger_id); message.success("已删除"); await load(); } catch (e) { message.error(describeError(e)); }
  };
  return (
    <>
      <div className="svc-toolbar">
        <div />
        {canAdmin ? <Button type="primary" onClick={() => setEditing({ row: null })}>新建规则</Button> : null}
      </div>
      {error ? <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} /> : null}
      <Table<Trigger> rowKey="trigger_id" size="middle" dataSource={rows} pagination={false} columns={[
        { title: "规则编号", dataIndex: "trigger_id" },
        { title: "规则名称", dataIndex: "name" },
        { title: "关联问卷", dataIndex: "survey_name", render: dash },
        { title: "触发时机", dataIndex: "events", render: (v: string[]) => v.map((e) => label(TRIGGER_EVENT, e)).join("、") },
        { title: "生效范围", key: "scope", render: (_, t) => label(SCOPE_MODE, t.scope_mode) + (t.scope_mode !== "ALL" && t.flow_ids.length ? "：" + t.flow_ids.join("、") : "") },
        { title: "填写人方案", dataIndex: "respondent_name", render: dash },
        { title: "延迟发送", dataIndex: "delay_min", align: "right", render: (v: number) => v + " 分钟" },
        { title: "抽样比例", dataIndex: "sample_pct", align: "right", render: (v: number) => v + "%" },
        { title: "同日上限", dataIndex: "cooldown", align: "right" },
        { title: "状态", dataIndex: "status", render: (v: string) => label(ENABLE_STATUS, v) },
        { title: "操作", key: "op", render: (_, t) => canAdmin ? (
          <Space size={4}>
            <Button type="link" className="svc-link" onClick={() => setEditing({ row: t })}>编辑</Button>
            <Button type="link" className="svc-link" onClick={() => toggle(t)}>{t.status === "ENABLED" ? "停用" : "启用"}</Button>
            <Popconfirm title="确认删除该规则？" onConfirm={() => remove(t)}><Button type="link" danger className="svc-link">删除</Button></Popconfirm>
          </Space>
        ) : null },
      ]} />
      <TriggerModal state={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />
    </>
  );
}

function TriggerModal({ state, onClose, onSaved }: { state: { row: Trigger | null } | null; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const [surveys, setSurveys] = useState<Survey[]>([]);
  const [respondents, setRespondents] = useState<Respondent[]>([]);
  const [flows, setFlows] = useState<Flow[]>([]);
  const [busy, setBusy] = useState(false);
  const scope = Form.useWatch("scope_mode", form);
  const row = state?.row ?? null;
  useEffect(() => {
    if (!state) return;
    form.resetFields();
    form.setFieldsValue(state.row ? { ...state.row } : { events: ["FINISHED"], scope_mode: "ALL", delay_min: 0, sample_pct: 100, cooldown: 3 });
    void (async () => {
      try {
        const [s, r, f] = await Promise.all([
          api.get<Page<Survey>>("/surveys", { page_size: 100 }),
          api.get<Page<Respondent>>("/survey-respondents", { page_size: 100 }),
          api.get<Page<Flow>>("/flows", { page_size: 100, status: "PUBLISHED" }),
        ]);
        setSurveys(s.items); setRespondents(r.items); setFlows(f.items);
      } catch (e) { message.error(describeError(e)); }
    })();
  }, [state, form]);
  const save = async () => {
    const v = await form.validateFields();
    setBusy(true);
    try {
      const body = { ...v, flow_ids: v.scope_mode === "ALL" ? [] : v.flow_ids ?? [] };
      if (row) await api.put("/survey-triggers/" + row.trigger_id, { ...body, row_version: row.row_version });
      else await api.post("/survey-triggers", body);
      message.success(row ? "规则已保存" : "规则已新建");
      onSaved();
    } catch (e) { message.error(describeError(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open={!!state} title={row ? "编辑规则" : "新建规则"} onCancel={onClose} onOk={save} confirmLoading={busy} okText="保存规则" destroyOnHidden width={640}>
      <Form form={form} layout="vertical">
        <Form.Item name="name" label="规则名称" rules={[{ required: true, message: "请填写规则名称" }]}><Input maxLength={50} /></Form.Item>
        <div className="svc-grid">
          <Form.Item name="survey_id" label="关联问卷" rules={[{ required: true, message: "请选择已启用问卷" }]}><Select options={surveys.map((s) => ({ value: s.survey_id, label: s.name + (s.status === "ENABLED" ? "" : "（停用）"), disabled: s.status !== "ENABLED" }))} /></Form.Item>
          <Form.Item name="respondent_id" label="填写人方案" rules={[{ required: true, message: "请选择填写人方案" }]}><Select options={respondents.map((r) => ({ value: r.respondent_id, label: r.name }))} /></Form.Item>
          <Form.Item name="events" label="触发事件" rules={[{ required: true, message: "请选择触发事件" }]}><Checkbox.Group options={options(TRIGGER_EVENT)} /></Form.Item>
          <Form.Item name="scope_mode" label="生效流程方式" rules={[{ required: true }]}><Select options={options(SCOPE_MODE)} /></Form.Item>
          {scope === "INCLUDE" || scope === "EXCLUDE" ? <Form.Item name="flow_ids" label="流程范围" rules={[{ required: true, message: "请选择流程范围" }]}><Select mode="multiple" options={flows.map((f) => ({ value: f.flow_id, label: f.flow_name }))} /></Form.Item> : null}
          <Form.Item name="delay_min" label="发送延迟（分钟）"><InputNumber min={0} max={10080} precision={0} style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="sample_pct" label="抽样比例（%）"><InputNumber min={1} max={100} precision={0} style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="cooldown" label="同一人同日任务上限"><InputNumber min={1} max={20} precision={0} style={{ width: "100%" }} /></Form.Item>
        </div>
      </Form>
    </Modal>
  );
}

// ---------------- 回访名单 ----------------
function RespondentTab({ canAdmin, canFollow }: { canAdmin: boolean; canFollow: boolean }) {
  const [rows, setRows] = useState<Respondent[]>([]);
  const [followups, setFollowups] = useState<Followup[]>([]);
  const [stats, setStats] = useState<{ by_answer: { total: number; satisfied: number; rate: number }; by_ticket: { total: number; satisfied: number; rate: number } } | null>(null);
  const [error, setError] = useState("");
  const [fStatus, setFStatus] = useState<string>();
  const [editing, setEditing] = useState<{ row: Respondent | null } | null>(null);
  const [register, setRegister] = useState<Followup | null>(null);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setError("");
    try {
      const [r, f] = await Promise.all([
        api.get<Page<Respondent>>("/survey-respondents", { page_size: 100 }),
        api.get<Page<Followup>>("/survey-followups", { page_size: 100, status: fStatus }),
      ]);
      setRows(r.items); setFollowups(f.items);
      const to = new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 19) + "+08:00";
      const from = new Date(Date.now() + 8 * 3600e3 - 30 * 86400e3).toISOString().slice(0, 19) + "+08:00";
      try { setStats(await api.get("/satisfaction/stats", { from, to })); } catch { setStats(null); }
    } catch (e) { setError(describeError(e)); }
  }, [fStatus]);
  useEffect(() => { void load(); }, [load]);

  const remove = async (r: Respondent) => {
    try { await api.del("/survey-respondents/" + r.respondent_id); message.success("已删除"); await load(); } catch (e) { message.error(describeError(e)); }
  };
  const submitFollow = async () => {
    if (!register) return;
    const v = await form.validateFields();
    try {
      await api.post("/survey-followups/" + register.followup_id + "/finish", { row_version: register.row_version, result: v.result });
      message.success("回访已登记");
      setRegister(null);
      await load();
    } catch (e) { message.error(describeError(e)); }
  };
  const planText = (c: Respondent["config"]) => {
    const parts: string[] = [];
    if (c.type.includes("TICKET_ROLE")) parts.push(c.ticket_roles.map((x) => label(TICKET_ROLE, x)).join("、"));
    if (c.type.includes("USER")) parts.push("个人：" + c.user_ids.join("、"));
    if (c.type.includes("GROUP")) parts.push("用户组：" + c.group_ids.join("、") + "（" + label(GROUP_MODE, c.group_mode) + "）");
    return parts.join("；") || "—";
  };

  return (
    <>
      {error ? <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} /> : null}
      {stats ? (
        <div className="svc-stats">
          <div><div className="svc-stat-label">答卷口径满意度（近 30 天）</div><div className="svc-stat-value">{stats.by_answer.rate.toFixed(2)}%<span className="svc-note">　{stats.by_answer.satisfied}/{stats.by_answer.total}</span></div></div>
          <div><div className="svc-stat-label">工单口径满意度（近 30 天）</div><div className="svc-stat-value">{stats.by_ticket.rate.toFixed(2)}%<span className="svc-note">　{stats.by_ticket.satisfied}/{stats.by_ticket.total}</span></div></div>
        </div>
      ) : null}
      <div className="svc-toolbar">
        <div className="svc-subtitle" style={{ margin: 0 }}>填写人方案</div>
        {canAdmin ? <Button type="primary" onClick={() => setEditing({ row: null })}>新建方案</Button> : null}
      </div>
      <Table<Respondent> rowKey="respondent_id" size="middle" dataSource={rows} pagination={false} columns={[
        { title: "方案编号", dataIndex: "respondent_id" },
        { title: "方案名称", dataIndex: "name" },
        { title: "填写人类型", key: "type", render: (_, r) => r.config.type.map((t) => label(RESPONDENT_TYPE, t)).join("、") },
        { title: "填写人", key: "who", render: (_, r) => planText(r.config) },
        { title: "排除办理人", key: "ex", render: (_, r) => (r.config.exclude_handlers ? "是" : "否") },
        { title: "版本", dataIndex: "current_respondent_version", align: "right" },
        { title: "更新时间", dataIndex: "updated_at", render: fmtTime },
        { title: "操作", key: "op", render: (_, r) => canAdmin ? (
          <Space size={4}>
            <Button type="link" className="svc-link" onClick={() => setEditing({ row: r })}>编辑</Button>
            <Popconfirm title="确认删除该方案？" onConfirm={() => remove(r)}><Button type="link" danger className="svc-link">删除</Button></Popconfirm>
          </Space>
        ) : null },
      ]} />
      <div className="svc-toolbar" style={{ marginTop: 20 }}>
        <div className="svc-subtitle" style={{ margin: 0 }}>低分回访</div>
        <Select allowClear placeholder="回访状态" style={{ width: 120 }} value={fStatus} onChange={setFStatus} options={options(FOLLOWUP_STATUS)} />
      </div>
      <Table<Followup> rowKey="followup_id" size="middle" dataSource={followups} pagination={false} columns={[
        { title: "回访编号", dataIndex: "followup_id" },
        { title: "工单编号", dataIndex: "ticket_no", render: dash },
        { title: "工单标题", dataIndex: "ticket_title", render: dash },
        { title: "填写人", dataIndex: "respondent_name", render: dash },
        { title: "总分", dataIndex: "total_score", align: "right", render: (v: number | null) => (v === null ? "—" : <span className={v <= 40 ? "svc-abnormal" : undefined}>{v.toFixed(2)}</span>) },
        { title: "评价建议", dataIndex: "suggestion", render: dash },
        { title: "提交时间", dataIndex: "submitted_at", render: fmtTime },
        { title: "状态", dataIndex: "status", render: (v: string) => label(FOLLOWUP_STATUS, v) },
        { title: "回访结果", dataIndex: "result", render: dash },
        { title: "登记人", dataIndex: "operator_name", render: dash },
        { title: "操作", key: "op", render: (_, f) => canFollow && f.status === "PENDING" ? <Button type="link" className="svc-link" onClick={() => { form.resetFields(); setRegister(f); }}>登记回访</Button> : null },
      ]} />
      <RespondentModal state={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />
      <Modal open={!!register} title={register ? "登记回访 " + register.followup_id : ""} onCancel={() => setRegister(null)} onOk={submitFollow} okText="提交登记" destroyOnHidden>
        {register ? <Descriptions size="small" column={1} style={{ marginBottom: 12 }} items={[
          { key: "t", label: "工单", children: dash(register.ticket_no) + " " + dash(register.ticket_title) },
          { key: "r", label: "填写人", children: dash(register.respondent_name) },
          { key: "s", label: "总分", children: register.total_score === null ? "—" : register.total_score.toFixed(2) },
          { key: "g", label: "评价建议", children: dash(register.suggestion) },
        ]} /> : null}
        <Form form={form} layout="vertical">
          <Form.Item name="result" label="回访结果" rules={[{ required: true, message: "请填写回访结果" }]}><Input.TextArea rows={4} maxLength={500} /></Form.Item>
        </Form>
      </Modal>
    </>
  );
}

function RespondentModal({ state, onClose, onSaved }: { state: { row: Respondent | null } | null; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const types: string[] = Form.useWatch("type", form) ?? [];
  const row = state?.row ?? null;
  useEffect(() => {
    if (!state) return;
    form.resetFields();
    form.setFieldsValue(state.row ? { name: state.row.name, ...state.row.config } : { type: ["TICKET_ROLE"], ticket_roles: ["APPLICANT"], exclude_handlers: true });
  }, [state, form]);
  const save = async () => {
    const v = await form.validateFields();
    setBusy(true);
    try {
      const body = { name: v.name, type: v.type, user_ids: v.user_ids ?? [], group_ids: v.group_ids ?? [], ticket_roles: v.ticket_roles ?? [], group_mode: v.group_mode, exclude_handlers: !!v.exclude_handlers };
      if (row) await api.put("/survey-respondents/" + row.respondent_id, { ...body, row_version: row.row_version });
      else await api.post("/survey-respondents", body);
      message.success(row ? "方案已保存" : "方案已新建");
      onSaved();
    } catch (e) { message.error(describeError(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open={!!state} title={row ? "编辑方案" : "新建方案"} onCancel={onClose} onOk={save} confirmLoading={busy} okText="保存方案" destroyOnHidden>
      <Form form={form} layout="vertical">
        <Form.Item name="name" label="方案名称" rules={[{ required: true, message: "请填写方案名称" }]}><Input maxLength={50} /></Form.Item>
        <Form.Item name="type" label="填写人类型" rules={[{ required: true, message: "请选择填写人类型" }]}><Checkbox.Group options={options(RESPONDENT_TYPE)} /></Form.Item>
        {types.includes("TICKET_ROLE") ? <Form.Item name="ticket_roles" label="工单相关人" rules={[{ required: true, message: "请选择工单相关人" }]}><Checkbox.Group options={options(TICKET_ROLE)} /></Form.Item> : null}
        {types.includes("USER") ? <Form.Item name="user_ids" label="个人" rules={[{ required: true, message: "至少选择一人" }]}><Select mode="tags" options={[{ value: "admin02", label: "沈舟（admin02）" }, { value: "apply01", label: "许安（apply01）" }]} /></Form.Item> : null}
        {types.includes("GROUP") ? (
          <>
            <Form.Item name="group_ids" label="用户组" rules={[{ required: true, message: "至少选择一组" }]}><Select mode="tags" /></Form.Item>
            <Form.Item name="group_mode" label="组内填写方式" rules={[{ required: true, message: "请选择组内填写方式" }]}><Radio.Group options={options(GROUP_MODE)} /></Form.Item>
          </>
        ) : null}
        <Form.Item name="exclude_handlers" label="排除规则" valuePropName="checked" tooltip="排除办理过该工单的处理人；本人同时是申请人时不排除"><Switch checkedChildren="排除办理人" unCheckedChildren="不排除" /></Form.Item>
      </Form>
    </Modal>
  );
}
