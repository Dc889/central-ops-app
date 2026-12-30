import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert, Button, Checkbox, Descriptions, Drawer, Form, Input, InputNumber, Modal, Popconfirm, Radio, Select, Space, Table, Tabs, Timeline, message,
} from "antd";
import { api, describeError, type Page } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import {
  ACTION, CLOSE_REASON, ENABLE_STATUS, HANDLE_STATUS, LEVEL, ON_EXPIRE, OVERWRITE, RECOVER_STATUS, SHIELD_REASON, SHIELD_STATUS,
  SHIELD_TYPE, dash, fmtTime, label, options,
} from "./dict";
import { useSearchParams } from "react-router-dom";
import { LiveRefreshProvider, useLiveMark, useLiveTask } from "./LiveRefresh";
import AlertMetricChart from "./AlertMetricChart";
import MetricChart from "./MetricChart";
import "./monitor.css";

interface AlertRow {
  alert_id: string; source: string; ci_id: string | null; ci_name: string | null; card_id: string | null; slot_no?: number | null; metric_code: string | null;
  biz_id: string | null; biz_name: string | null; title: string; level: string; last_value: number | null;
  owner_user_id: string | null; owner_name: string | null; claimant_id: string | null; claimant_name: string | null;
  recover_status: string; handle_status: string; shielded: boolean; occurred_at: string; recovered_at: string | null;
  closed_at: string | null; close_reason: string | null; row_version: number; ticket_no: string | null; allowed_actions: string[];
  repeat_count: number;
}
interface AlertStats { global: { active: number; critical: number; major: number; unclaimed: number; recovered_today: number; noise_reduction: number | null }; mine: { pending: number } }
interface Shield {
  rule_id: string; name: string; shield_type: string; targets: string[]; status: string; time_range: { kind: string; start_at: string; end_at: string } | null;
  upstream: { ci_id: string } | null; max_duration_min: number | null; reason: { kind: string; note?: string }; on_expire: string; hit_count: number; row_version: number; updated_at: string;
}
interface Enrich {
  rule_id: string; name: string; status: string; order_no: number; extract_rules: { source: string; method: string; pattern: string; field: string }[];
  cmdb_model: string | null; fill_fields: { attr: string; target: string }[]; replace_rules: { field: string; from?: string; to?: string; template?: boolean }[];
  overwrite: string; row_version: number; updated_at: string; hits_24h: number; match_rate: number | null;
}

const levelText = (v: string) => <span className={v === "CRITICAL" ? "status-abnormal" : undefined}>{label(LEVEL, v)}</span>;
const ASSIGNEES = [
  { value: "ops01", label: "李明（ops01）" }, { value: "ops03", label: "孙悦（ops03）" }, { value: "admin01", label: "陈启明（admin01）" },
];

export default function AlertsPage({ tab }: { tab: string }) {
  const enabled = tab === "overview" || tab === "analysis";
  return <LiveRefreshProvider enabled={enabled}><AlertsContent tab={tab} /></LiveRefreshProvider>;
}

function AlertsContent({ tab }: { tab: string }) {
  const { state } = useAuth();
  const me = state.kind === "authenticated" ? state.me : null;
  const roles = me?.roles ?? [];
  if (tab === "shield") return <ShieldTab canWrite={roles.includes("R1")} />;
  if (tab === "enrich") return <EnrichTab canWrite={roles.includes("R1")} />;
  if (tab === "analysis") return <AnalysisTab canConclude={roles.some((r) => r === "R1" || r === "R4")} />;
  return <OverviewTab roles={roles} />;
}

// ---------------- 告警总览 ----------------
const VIEWS = [
  { value: "ACTIVE", label: "活动告警" },
  { value: "OPEN", label: "未关闭" },
  { value: "UNASSIGNED", label: "未认领" },
  { value: "TO_CLOSE", label: "已恢复待关闭" },
  { value: "SHIELDED", label: "已屏蔽" },
  { value: "HISTORY", label: "告警历史" },
];

function OverviewTab({ roles }: { roles: string[] }) {
  const [view, setView] = useState("ACTIVE");
  const [scope, setScope] = useState("ALL");
  const [rows, setRows] = useState<AlertRow[]>([]);
  const [stats, setStats] = useState<AlertStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [keyword, setKeyword] = useState("");
  const [level, setLevel] = useState<string>();
  const [searchParams] = useSearchParams();
  const requestedAlert = searchParams.get("alert");
  const [detailId, setDetailId] = useState<string | null>(requestedAlert);
  useEffect(() => { setDetailId(requestedAlert); }, [requestedAlert]);
  const mark = useLiveMark();
  const listSeq = useRef(0);
  const listBusy = useRef(false);
  const load = useCallback(async (silent = false) => {
    if (silent && listBusy.current) return;
    const id = ++listSeq.current;
    listBusy.current = true;
    if (!silent) { setLoading(true); setError(""); }
    try {
      const [list, st] = await Promise.all([
        api.get<Page<AlertRow>>("/alerts", { scope, view, page: 1, page_size: 100, keyword: keyword || undefined, level }),
        api.get<AlertStats>("/alerts/stats"),
      ]);
      if (id !== listSeq.current) return;
      setRows(list.items); setStats(st);
      setError(""); mark(true);
    } catch (e) { if (id === listSeq.current) { mark(false); if (!silent) setError(describeError(e)); } }
    finally { if (id === listSeq.current) { listBusy.current = false; setLoading(false); } }
  }, [scope, view, keyword, level, mark]);
  useLiveTask(load);
  useEffect(() => { void load(); }, [load]);

  return <div className="wb-surface">
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    {stats && <dl className="wb-counts">
      <div><dt>活动告警</dt><dd>{stats.global.active}</dd></div>
      <div><dt>紧急</dt><dd className={stats.global.critical ? "status-abnormal" : undefined}>{stats.global.critical}</dd></div>
      <div><dt>重要</dt><dd>{stats.global.major}</dd></div>
      <div><dt>未认领</dt><dd>{stats.global.unclaimed}</dd></div>
      <div><dt>已恢复</dt><dd>{stats.global.recovered_today}</dd></div>
      <div><dt>待我处理</dt><dd>{stats.mine.pending}</dd></div>
    </dl>}
    <div className="wb-tools">
      <Radio.Group value={view} onChange={(e) => setView(e.target.value)} optionType="button" options={VIEWS} />
      <Select aria-label="范围" value={scope} onChange={setScope} options={[{ value: "ALL", label: "全部告警" }, { value: "MINE", label: "我的告警" }]} />
      <Input.Search allowClear aria-label="关键字" placeholder="搜索告警名称、编号或对象" onSearch={(v) => setKeyword(v.trim())} />
      <Select aria-label="级别" placeholder="级别" allowClear value={level} onChange={setLevel} options={options(LEVEL)} />
      <span className="wb-total">共 {rows.length} 条</span>
    </div>
    <Table<AlertRow> size="middle" rowKey="alert_id" loading={loading} dataSource={rows} pagination={false} scroll={{ x: "max-content" }} locale={{ emptyText: "没有符合条件的数据" }} columns={[
      { title: "告警编号", dataIndex: "alert_id" },
      { title: "告警名称", dataIndex: "title", render: (v, a) => <Button type="link" className="mon-link" onClick={() => setDetailId(a.alert_id)}>{v}</Button> },
      { title: "级别", dataIndex: "level", render: levelText },
      { title: "告警对象", key: "obj", render: (_, a) => (a.ci_name ?? "未匹配资产") + (a.card_id ? " / " + a.card_id + " 号卡" : "") },
      { title: "所属业务", dataIndex: "biz_name", render: dash },
      { title: "责任人", dataIndex: "owner_name", render: dash },
      { title: "认领人", dataIndex: "claimant_name", render: dash },
      { title: "恢复状态", dataIndex: "recover_status", render: (v) => label(RECOVER_STATUS, v) },
      { title: "处理状态", dataIndex: "handle_status", render: (v) => label(HANDLE_STATUS, v) },
      { title: "发生时间", dataIndex: "occurred_at", render: fmtTime },
      { title: "操作", key: "op", render: (_, a) => <Button type="link" size="small" onClick={() => setDetailId(a.alert_id)}>查看</Button> },
    ]} />
    <AlertDrawer alertId={detailId} roles={roles} onClose={() => setDetailId(null)} onChanged={load} />
  </div>;
}

function AlertDrawer({ alertId, roles, onClose, onChanged }: { alertId: string | null; roles: string[]; onClose: () => void; onChanged: () => Promise<void> }) {
  const [a, setA] = useState<AlertRow | null>(null);
  const [actions, setActions] = useState<{ action_id: string; action: string; operator_id: string; occurred_at: string; detail: Record<string, unknown> }[]>([]);
  const [dialog, setDialog] = useState<"assign" | "close" | "ticket" | null>(null);
  const seq = useRef(0);
  const dialogRef = useRef(dialog);
  dialogRef.current = dialog;
  const load = useCallback(async (silent = false) => {
    if (!alertId) { seq.current += 1; setA(null); return; }
    if (silent && dialogRef.current) return;
    const id = ++seq.current;
    try {
      const [d, acts] = await Promise.all([api.get<AlertRow>("/alerts/" + alertId), api.get<typeof actions>("/alerts/" + alertId + "/actions")]);
      if (id === seq.current) { setA(d); setActions(acts); }
    } catch (e) { if (!silent && id === seq.current) message.error(describeError(e)); }
  }, [alertId]);
  useEffect(() => { void load(); return () => { seq.current += 1; }; }, [load]);
  useLiveTask(load, !!alertId);
  const run = async (path: string, body: Record<string, unknown>, ok: string) => {
    if (!a) return;
    try { await api.post("/alerts/" + a.alert_id + path, { row_version: a.row_version, ...body }); message.success(ok); setDialog(null); await load(); await onChanged(); }
    catch (e) { message.error(describeError(e)); }
  };
  const can = (x: string) => !!a && a.allowed_actions.includes(x);
  return <Drawer width={640} title="告警详情" open={!!alertId} onClose={onClose}
    extra={a && <Space wrap>
      {can("CLAIM") && <Button type="primary" onClick={() => run("/claim", {}, "告警已认领")}>认领告警</Button>}
      {can("ASSIGN") && <Button onClick={() => setDialog("assign")}>分派告警</Button>}
      {can("START") && <Button onClick={() => run("/start", { handle_mode: "RESPOND_ONLY" }, "告警已开始处理")}>开始处理</Button>}
      {can("TO_TICKET") && <Button onClick={() => setDialog("ticket")}>转事件工单</Button>}
      {can("CLOSE") && <Button danger onClick={() => setDialog("close")}>关闭告警</Button>}
    </Space>}>
    {a && <>
      <Descriptions column={2} size="small" items={[
        { key: "id", label: "告警编号", children: a.alert_id },
        { key: "t", label: "告警名称", children: a.title },
        { key: "l", label: "级别", children: levelText(a.level) },
        { key: "o", label: "告警对象", children: (a.ci_id ? a.ci_id + " " : "") + (a.ci_name ?? "未匹配资产") + (a.card_id ? " / " + a.card_id + " 号卡" : "") },
        { key: "m", label: "监控指标", children: dash(a.metric_code) },
        { key: "v", label: "最近值", children: dash(a.last_value) },
        { key: "b", label: "所属业务", children: a.biz_id ? a.biz_id + " " + (a.biz_name ?? "") : "—" },
        { key: "ow", label: "责任人", children: dash(a.owner_name) },
        { key: "cl", label: "认领人", children: dash(a.claimant_name) },
        { key: "r", label: "恢复状态", children: label(RECOVER_STATUS, a.recover_status) },
        { key: "h", label: "处理状态", children: label(HANDLE_STATUS, a.handle_status) + (a.shielded ? "（已屏蔽）" : "") },
        { key: "tk", label: "关联工单", children: dash(a.ticket_no) },
        { key: "oc", label: "发生时间", children: fmtTime(a.occurred_at) },
        { key: "rc", label: "恢复时间", children: fmtTime(a.recovered_at) },
        { key: "cc", label: "关闭时间", children: fmtTime(a.closed_at) },
        { key: "cr", label: "关闭原因", children: label(CLOSE_REASON, a.close_reason) },
      ]} />
      <Space style={{ margin: "12px 0" }}><Button href={"/monitor/alerts?tab=analysis&alert=" + a.alert_id}>查看告警分析</Button></Space>
      {a.metric_code && a.ci_id && <>
        <h3 className="mon-subtitle">最近指标曲线</h3>
        <AlertMetricChart ciId={a.ci_id} metricCode={a.metric_code} slotNo={a.slot_no} cardId={a.card_id} paused={!!dialog} />
      </>}
      <h3 className="mon-subtitle">处理轨迹</h3>
      <Timeline items={actions.map((x) => ({ children: <Space wrap><span>{fmtTime(x.occurred_at)}</span><span>{label(ACTION, x.action)}</span><span>{x.operator_id === "SYSTEM" ? "系统" : x.operator_id}</span>{typeof x.detail?.rule_id === "string" && <span>{String(x.detail.rule_id)}</span>}{typeof x.detail?.ticket_no === "string" && <span>{String(x.detail.ticket_no)}</span>}</Space> }))} />
    </>}
    {a && dialog && <div className="mon-inline-form">
      {dialog === "assign" && <><h3 className="mon-subtitle">分派告警</h3><AssignForm onCancel={() => setDialog(null)} onOk={(target) => run("/assign", { target_user_id: target }, "告警已分派")} /></>}
      {dialog === "ticket" && <><h3 className="mon-subtitle">转事件工单</h3><TicketForm title={a.title} onCancel={() => setDialog(null)} onOk={async (body) => {
        try { const r = await api.post<{ ticket_no: string }>("/alerts/" + a.alert_id + "/to-ticket", { row_version: a.row_version, ...body }); message.success("事件工单已创建：" + r.ticket_no); setDialog(null); await load(); await onChanged(); }
        catch (e) { message.error(describeError(e)); }
      }} /></>}
      {dialog === "close" && <><h3 className="mon-subtitle">关闭告警</h3><CloseForm onCancel={() => setDialog(null)} onOk={(body) => run("/close", body, "告警已关闭")} /></>}
    </div>}
    <span hidden>{roles.join(",")}</span>
  </Drawer>;
}

function AssignForm({ onOk, onCancel }: { onOk: (target: string) => void; onCancel: () => void }) {
  const [form] = Form.useForm();
  return <Form form={form} layout="vertical" onFinish={(v) => onOk(v.target_user_id)}>
    <Form.Item name="target_user_id" label="处理人" rules={[{ required: true, message: "请选择处理人" }]}><Select options={ASSIGNEES} /></Form.Item>
    <Space><Button type="primary" htmlType="submit">确认分派</Button><Button onClick={onCancel}>取消</Button></Space>
  </Form>;
}
function TicketForm({ title, onOk, onCancel }: { title: string; onOk: (b: Record<string, unknown>) => void; onCancel: () => void }) {
  const [form] = Form.useForm();
  return <Form form={form} layout="vertical" initialValues={{ title, urgency: "MEDIUM" }} onFinish={onOk}>
    <Form.Item name="title" label="工单标题" rules={[{ required: true, message: "请输入工单标题" }]}><Input maxLength={100} /></Form.Item>
    <Form.Item name="urgency" label="紧急程度"><Select options={[{ value: "HIGH", label: "高" }, { value: "MEDIUM", label: "中" }, { value: "LOW", label: "低" }]} /></Form.Item>
    <Space><Button type="primary" htmlType="submit">创建工单</Button><Button onClick={onCancel}>取消</Button></Space>
  </Form>;
}
function CloseForm({ onOk, onCancel }: { onOk: (b: Record<string, unknown>) => void; onCancel: () => void }) {
  const [form] = Form.useForm();
  return <Form form={form} layout="vertical" initialValues={{ close_reason: "RESOLVED" }} onFinish={onOk}>
    <Form.Item name="close_reason" label="关闭原因" rules={[{ required: true }]}><Select options={options({ RESOLVED: "已解决", FALSE_ALARM: "误报", DUPLICATE: "重复告警", OTHER: "其他" })} /></Form.Item>
    <Form.Item name="remark" label="备注"><Input.TextArea rows={2} maxLength={200} /></Form.Item>
    <Space><Button type="primary" htmlType="submit" danger>确认关闭</Button><Button onClick={onCancel}>取消</Button></Space>
  </Form>;
}

// ---------------- 告警分析 ----------------
function AnalysisTab({ canConclude }: { canConclude: boolean }) {
  const initial = new URLSearchParams(window.location.search).get("alert");
  const [candidates, setCandidates] = useState<AlertRow[]>([]);
  const [alertId, setAlertId] = useState<string | undefined>(initial ?? undefined);
  const [relate, setRelate] = useState<string[]>(["HOST", "BIZ"]);
  const [data, setData] = useState<{ summary: Record<string, unknown>; series: { ts: number; value: number }[]; related: { alert_id: string; title: string; ci_name: string; occurred_at: string; metric_code: string | null; source: string; level: string }[]; hints: string[]; impacted_biz: { biz_id: string; biz_name: string }[]; conclusion: { cause_category: string; conclusion: string; confirmed_by: string } | null } | null>(null);
  const [logs, setLogs] = useState<{ log_time: string; host: string; level: string; content: string }[]>([]);
  const [actions, setActions] = useState<{ action_id: string; action: string; operator_id: string; occurred_at: string }[]>([]);
  const [error, setError] = useState("");
  const [form] = Form.useForm();
  const [subTab, setSubTab] = useState("related");
  useEffect(() => {
    api.get<Page<AlertRow>>("/alerts", { scope: "ALL", view: "ALL", page: 1, page_size: 100 }).then((p) => {
      setCandidates(p.items);
      setAlertId((cur) => cur ?? p.items[0]?.alert_id);
    }).catch((e) => setError(describeError(e)));
  }, []);
  const mark = useLiveMark();
  const seq = useRef(0);
  const load = useCallback(async (silent = false) => {
    if (!alertId) return;
    const id = ++seq.current;
    if (!silent) setError("");
    try {
      const [an, lg, ac] = await Promise.all([
        api.get<typeof data>("/alerts/" + alertId + "/analysis", { relate_by: (relate.length ? relate : ["HOST"]).join(",") }),
        api.get<{ rows: typeof logs }>("/alerts/" + alertId + "/related-logs"),
        api.get<typeof actions>("/alerts/" + alertId + "/actions"),
      ]);
      if (id !== seq.current) return;
      setData(an); setLogs(lg.rows); setActions(ac); setError(""); mark(true);
      if (silent) {
        const list = await api.get<Page<AlertRow>>("/alerts", { scope: "ALL", view: "ALL", page: 1, page_size: 100 });
        if (id === seq.current) setCandidates(list.items);
      }
    } catch (e) { if (id === seq.current) { mark(false); if (!silent) setError(describeError(e)); } }
  }, [alertId, relate, mark]);
  useEffect(() => { void load(); return () => { seq.current += 1; }; }, [load]);
  useLiveTask(load);
  const save = async () => {
    if (!alertId) return;
    const v = await form.validateFields();
    try { await api.post("/alerts/" + alertId + "/conclusions", v); message.success("分析结论已保存"); form.resetFields(); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const s = data?.summary ?? {};
  return <div className="wb-surface">
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    <div className="wb-tools">
      <Select aria-label="选择告警" placeholder="选择告警" style={{ width: 380 }} showSearch optionFilterProp="label" value={alertId} onChange={setAlertId}
        options={candidates.map((a) => ({ value: a.alert_id, label: a.alert_id + " " + a.title }))} />
      <Checkbox.Group value={relate} onChange={(v) => setRelate(v as string[])} options={[{ value: "HOST", label: "同主机" }, { value: "BIZ", label: "同业务" }, { value: "METRIC", label: "同指标" }]} />
    </div>
    {data && <>
      <Descriptions bordered size="small" column={4} items={[
        { key: "t", label: "告警名称", children: dash(s.title) },
        { key: "l", label: "级别", children: levelText(String(s.level ?? "")) },
        { key: "o", label: "告警对象", children: dash(s.ci_name) + (s.card_id ? " / " + s.card_id + " 号卡" : "") },
        { key: "m", label: "告警指标", children: dash(s.metric_code) },
        { key: "v", label: "最近值", children: dash(s.last_value) },
        { key: "b", label: "所属业务", children: dash(s.biz_id) },
        { key: "ow", label: "责任人", children: dash(s.owner_user_id) },
        { key: "oc", label: "发生时间", children: fmtTime(s.occurred_at) },
      ]} />
      {data.hints.length > 0 && <Alert type="info" style={{ marginTop: 12 }} message={data.hints.join(" ")} />}
      <div className="mon-analysis">
        <div>
          <h3 className="mon-subtitle">最近指标曲线</h3>
          {data.summary.ci_id && data.summary.metric_code
            ? <AlertMetricChart ciId={String(data.summary.ci_id)} metricCode={String(data.summary.metric_code)} slotNo={typeof s.slot_no === "number" ? s.slot_no : undefined} cardId={typeof s.card_id === "string" ? s.card_id : undefined} fallback={data.series} />
            : <MetricChart points={data.series} metricCode={data.summary.metric_code ? String(data.summary.metric_code) : null} />}
        </div>
        <div>
          <h3 className="mon-subtitle">受影响业务</h3>
          {data.impacted_biz.length ? data.impacted_biz.map((b) => <div key={b.biz_id}>{b.biz_id} {b.biz_name}</div>) : <span>—</span>}
        </div>
      </div>
      <Tabs size="small" activeKey={subTab} renderTabBar={() => <Radio.Group className="mon-subtabs" optionType="button" value={subTab} onChange={(e) => setSubTab(e.target.value)} options={[{ value: "related", label: "关联告警" }, { value: "logs", label: "同时段日志" }, { value: "actions", label: "处理轨迹" }]} />} items={[
        { key: "related", label: "关联告警", children: <Table size="small" rowKey="alert_id" pagination={false} dataSource={data.related} locale={{ emptyText: "没有关联告警" }} columns={[
          { title: "告警编号", dataIndex: "alert_id" }, { title: "告警名称", dataIndex: "title" }, { title: "告警对象", dataIndex: "ci_name" },
          { title: "级别", dataIndex: "level", render: levelText }, { title: "告警指标", dataIndex: "metric_code", render: dash }, { title: "告警时间", dataIndex: "occurred_at", render: fmtTime },
        ]} /> },
        { key: "logs", label: "同时段日志", children: <Table size="small" rowKey={(r) => r.log_time + r.content} pagination={false} dataSource={logs} columns={[
          { title: "时间", dataIndex: "log_time", render: fmtTime }, { title: "主机", dataIndex: "host" }, { title: "级别", dataIndex: "level", render: (v) => <span className={v === "ERROR" ? "status-abnormal" : undefined}>{v}</span> }, { title: "内容", dataIndex: "content" },
        ]} /> },
        { key: "actions", label: "处理轨迹", children: <Timeline items={actions.map((x) => ({ children: <Space><span>{fmtTime(x.occurred_at)}</span><span>{label(ACTION, x.action)}</span><span>{x.operator_id === "SYSTEM" ? "系统" : x.operator_id}</span></Space> }))} /> },
      ]} />
      <h3 className="mon-subtitle">人工结论</h3>
      {data.conclusion && <Descriptions size="small" column={3} items={[
        { key: "c", label: "原因分类", children: data.conclusion.cause_category },
        { key: "t", label: "结论", children: data.conclusion.conclusion },
        { key: "b", label: "确认人", children: data.conclusion.confirmed_by },
      ]} />}
      {canConclude && <Form form={form} layout="inline" onFinish={save}>
        <Form.Item name="cause_category" rules={[{ required: true, message: "请选择原因分类" }]}><Select aria-label="原因分类" placeholder="原因分类" style={{ width: 160 }} options={["硬件故障", "散热异常", "负载过高", "网络异常", "误报", "其他"].map((v) => ({ value: v, label: v }))} /></Form.Item>
        <Form.Item name="conclusion" rules={[{ required: true, message: "请输入结论" }]}><Input aria-label="结论" placeholder="结论" style={{ width: 360 }} maxLength={200} /></Form.Item>
        <Button type="primary" htmlType="submit">保存结论</Button>
      </Form>}
    </>}
  </div>;
}

// ---------------- 屏蔽规则 ----------------
function ShieldTab({ canWrite }: { canWrite: boolean }) {
  const [rows, setRows] = useState<Shield[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [keyword, setKeyword] = useState("");
  const [status, setStatus] = useState<string>();
  const [detail, setDetail] = useState<Shield | null>(null);
  const [creating, setCreating] = useState(false);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const list = await api.get<Page<Shield>>("/alert-shields", { page: 1, page_size: 100, keyword: keyword || undefined, status });
      setRows(list.items);
      setDetail((d) => (d ? list.items.find((s) => s.rule_id === d.rule_id) ?? null : d));
    } catch (e) { setError(describeError(e)); } finally { setLoading(false); }
  }, [keyword, status]);
  useEffect(() => { void load(); }, [load]);
  const release = async (s: Shield) => {
    try { await api.post("/alert-shields/" + s.rule_id + "/disable", { row_version: s.row_version }); message.success("屏蔽规则已提前解除"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const remove = async (s: Shield) => {
    try { await api.del("/alert-shields/" + s.rule_id, { row_version: s.row_version }); message.success("屏蔽规则已删除"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const period = (s: Shield) => s.shield_type === "TIME" && s.time_range ? fmtTime(s.time_range.start_at) + " 至 " + fmtTime(s.time_range.end_at) : s.max_duration_min ? "最长 " + s.max_duration_min + " 分钟" : "—";
  return <div className="wb-surface">
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    <div className="wb-tools">
      <Input.Search allowClear aria-label="关键字" placeholder="搜索规则名称" onSearch={(v) => setKeyword(v.trim())} />
      <Select aria-label="状态" placeholder="状态" allowClear value={status} onChange={setStatus} options={options(SHIELD_STATUS)} />
      <span className="wb-total">共 {rows.length} 条</span>
      {canWrite && <Button type="primary" onClick={() => setCreating(true)}>新建屏蔽规则</Button>}
    </div>
    <Table<Shield> size="middle" rowKey="rule_id" loading={loading} dataSource={rows} pagination={false} scroll={{ x: "max-content" }} locale={{ emptyText: "没有符合条件的数据" }} columns={[
      { title: "规则编号", dataIndex: "rule_id" },
      { title: "规则名称", dataIndex: "name", render: (v, s) => <Button type="link" className="mon-link" onClick={() => setDetail(s)}>{v}</Button> },
      { title: "屏蔽方式", dataIndex: "shield_type", render: (v) => label(SHIELD_TYPE, v) },
      { title: "屏蔽对象", dataIndex: "targets", render: (v: string[]) => v.join("、") },
      { title: "屏蔽时间", key: "p", render: (_, s) => period(s) },
      { title: "屏蔽原因", dataIndex: "reason", render: (v: Shield["reason"]) => label(SHIELD_REASON, v?.kind) },
      { title: "状态", dataIndex: "status", render: (v) => label(SHIELD_STATUS, v) },
      { title: "已屏蔽条数", dataIndex: "hit_count", align: "right" },
      { title: "操作", key: "op", render: (_, s) => <Space size={4} wrap>
        <Button type="link" size="small" onClick={() => setDetail(s)}>查看</Button>
        {canWrite && ["SCHEDULED", "ACTIVE"].includes(s.status) && <Popconfirm title="确认提前解除该屏蔽？" onConfirm={() => release(s)}><Button type="link" size="small">提前解除</Button></Popconfirm>}
        {canWrite && <Popconfirm title="确认删除该屏蔽规则？" onConfirm={() => remove(s)}><Button type="link" size="small" danger>删除</Button></Popconfirm>}
      </Space> },
    ]} />
    <ShieldDrawer shield={detail} canWrite={canWrite} onRelease={release} onClose={() => setDetail(null)} />
    {creating && <ShieldModal onClose={() => setCreating(false)} onSaved={() => { setCreating(false); void load(); }} />}
  </div>;
}

function ShieldDrawer({ shield, canWrite, onRelease, onClose }: { shield: Shield | null; canWrite: boolean; onRelease: (s: Shield) => Promise<void>; onClose: () => void }) {
  const [hits, setHits] = useState<{ alert_id: string; title: string; ci_name: string; occurred_at: string; recover_status: string }[]>([]);
  useEffect(() => {
    if (!shield) { setHits([]); return; }
    api.get<Page<{ alert_id: string; title: string; ci_name: string; occurred_at: string; recover_status: string }>>("/alert-shields/" + shield.rule_id + "/hits").then((p) => setHits(p.items)).catch(() => setHits([]));
  }, [shield]);
  return <Drawer width={620} title="屏蔽规则详情" open={!!shield} onClose={onClose}
    extra={shield && canWrite && ["SCHEDULED", "ACTIVE"].includes(shield.status) ? <Button onClick={() => onRelease(shield)}>提前解除</Button> : null}>
    {shield && <>
      <Descriptions column={1} size="small" items={[
        { key: "id", label: "规则编号", children: shield.rule_id },
        { key: "n", label: "规则名称", children: shield.name },
        { key: "t", label: "屏蔽方式", children: label(SHIELD_TYPE, shield.shield_type) },
        { key: "o", label: "屏蔽对象", children: shield.targets.join("、") },
        { key: "p", label: "屏蔽时间", children: shield.time_range ? fmtTime(shield.time_range.start_at) + " 至 " + fmtTime(shield.time_range.end_at) : "—" },
        { key: "u", label: "上游对象", children: dash(shield.upstream?.ci_id) },
        { key: "r", label: "屏蔽原因", children: label(SHIELD_REASON, shield.reason?.kind) + (shield.reason?.note ? "：" + shield.reason.note : "") },
        { key: "e", label: "解除后处理", children: label(ON_EXPIRE, shield.on_expire) },
        { key: "s", label: "状态", children: label(SHIELD_STATUS, shield.status) },
      ]} />
      <h3 className="mon-subtitle">被屏蔽告警</h3>
      <Table size="small" rowKey="alert_id" pagination={false} dataSource={hits} locale={{ emptyText: "暂无被屏蔽告警" }} columns={[
        { title: "告警编号", dataIndex: "alert_id" }, { title: "告警名称", dataIndex: "title" }, { title: "告警对象", dataIndex: "ci_name" },
        { title: "发生时间", dataIndex: "occurred_at", render: fmtTime }, { title: "恢复状态", dataIndex: "recover_status", render: (v) => label(RECOVER_STATUS, v) },
      ]} />
    </>}
  </Drawer>;
}

function toLocalInput(d: Date) {
  const p = (n: number) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes());
}
const toIso = (v: string) => v.length === 16 ? v + ":00+08:00" : v + "+08:00";

function ShieldModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const type: string = Form.useWatch("shield_type", form) ?? "TIME";
  const reasonKind: string = Form.useWatch("reason_kind", form) ?? "MAINTAIN";
  const [downstream, setDownstream] = useState<{ ci_id: string; ci_name: string }[] | null>(null);
  const preview = async () => {
    const up = form.getFieldValue("upstream");
    if (!up) { message.warning("请先选择上游对象"); return; }
    try { const r = await api.post<{ downstream: typeof downstream }>("/alert-shields/preview", { upstream: { ci_id: up } }); setDownstream(r.downstream ?? []); }
    catch (e) { message.error(describeError(e)); }
  };
  const submit = async () => {
    const v = await form.validateFields();
    const body: Record<string, unknown> = {
      name: v.name, shield_type: v.shield_type, targets: v.shield_type === "TIME" ? v.targets : [v.upstream],
      reason: { kind: v.reason_kind, note: v.reason_note }, on_expire: v.on_expire ?? "RELEASE",
    };
    if (v.shield_type === "TIME") body.time_range = { kind: "ONCE", start_at: toIso(v.start_at), end_at: toIso(v.end_at) };
    else { body.upstream = { ci_id: v.upstream, metric_code: "net_device_down" }; body.max_duration_min = v.max_duration_min; body.downstream_match = { metric_code: "collect_interrupted" }; }
    setSaving(true);
    try { await api.post("/alert-shields", body); message.success("屏蔽规则已创建"); onSaved(); }
    catch (e) { message.error(describeError(e)); } finally { setSaving(false); }
  };
  const now = new Date();
  return <Modal open title="新建屏蔽规则" okText="保存" cancelText="取消" confirmLoading={saving} onOk={submit} onCancel={onClose} width={640}>
    <Form form={form} layout="vertical" initialValues={{ shield_type: "TIME", reason_kind: "MAINTAIN", on_expire: "RELEASE", start_at: toLocalInput(now), end_at: toLocalInput(new Date(now.getTime() + 30 * 60000)), max_duration_min: 120 }}>
      <Form.Item name="name" label="规则名称" rules={[{ required: true, message: "请输入规则名称" }]}><Input maxLength={64} /></Form.Item>
      <Form.Item name="shield_type" label="屏蔽方式" rules={[{ required: true }]}><Radio.Group options={options(SHIELD_TYPE)} onChange={() => setDownstream(null)} /></Form.Item>
      {type === "TIME" ? <>
        <Form.Item name="targets" label="屏蔽对象" rules={[{ required: true, message: "请选择屏蔽对象" }]} tooltip="不允许不加区分地全选所有设备">
          <Select mode="multiple" options={["HOST000001", "HOST000002", "HOST000003", "HOST000004", "HOST000005", "HOST000006", "HOST000007", "HOST000008", "HOST000009", "HOST000010", "HOST000011", "HOST000012"].map((h) => ({ value: h, label: h }))} />
        </Form.Item>
        <div className="mon-grid">
          <Form.Item name="start_at" label="开始时间" rules={[{ required: true, message: "请填写开始时间" }]}><Input type="datetime-local" /></Form.Item>
          <Form.Item name="end_at" label="结束时间" rules={[{ required: true, message: "请填写结束时间" }]}><Input type="datetime-local" /></Form.Item>
        </div>
      </> : <>
        <Form.Item name="upstream" label="上游对象" rules={[{ required: true, message: "请选择上游对象" }]}>
          <Select options={[{ value: "NET000001", label: "sw-core-01（NET000001）" }, { value: "NET000002", label: "sw-core-02（NET000002）" }]} onChange={() => setDownstream(null)} />
        </Form.Item>
        <Form.Item name="max_duration_min" label="最长屏蔽时长（分钟）" rules={[{ required: true, message: "请填写最长屏蔽时长" }]}><InputNumber min={1} max={1440} precision={0} style={{ width: "100%" }} /></Form.Item>
        <Button onClick={preview}>预览下游设备</Button>
        {downstream && <div style={{ margin: "8px 0" }}>下游设备：{downstream.map((d) => d.ci_name + "（" + d.ci_id + "）").join("、") || "无"}</div>}
      </>}
      <div className="mon-grid" style={{ marginTop: 12 }}>
        <Form.Item name="reason_kind" label="屏蔽原因" rules={[{ required: true, message: "请选择屏蔽原因" }]}><Select options={options(SHIELD_REASON)} /></Form.Item>
        <Form.Item name="on_expire" label="解除后处理"><Select options={options(ON_EXPIRE)} /></Form.Item>
      </div>
      <Form.Item name="reason_note" label="原因说明" rules={reasonKind === "OTHER" ? [{ required: true, message: "原因为其他时须填写说明" }] : []}><Input.TextArea rows={2} maxLength={200} /></Form.Item>
    </Form>
  </Modal>;
}

// ---------------- 丰富规则 ----------------
function EnrichTab({ canWrite }: { canWrite: boolean }) {
  const [rows, setRows] = useState<Enrich[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [keyword, setKeyword] = useState("");
  const [editing, setEditing] = useState<Enrich | null | undefined>(undefined);
  const [unmatched, setUnmatched] = useState<{ alert_id: string; title: string }[] | null>(null);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { const list = await api.get<Page<Enrich>>("/alert-enrich-rules", { page: 1, page_size: 100, keyword: keyword || undefined }); setRows(list.items); }
    catch (e) { setError(describeError(e)); } finally { setLoading(false); }
  }, [keyword]);
  useEffect(() => { void load(); }, [load]);
  const toggle = async (r: Enrich) => {
    try { await api.post("/alert-enrich-rules/" + r.rule_id + (r.status === "ENABLED" ? "/disable" : "/enable"), { row_version: r.row_version }); message.success(r.status === "ENABLED" ? "丰富规则已停用" : "丰富规则已启用"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const remove = async (r: Enrich) => {
    try { await api.del("/alert-enrich-rules/" + r.rule_id, { row_version: r.row_version }); message.success("丰富规则已删除"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const move = async (index: number, dir: -1 | 1) => {
    const next = [...rows];
    const j = index + dir;
    if (j < 0 || j >= next.length) return;
    [next[index], next[j]] = [next[j], next[index]];
    try { await api.put("/alert-enrich-rules/order", { items: next.map((r, i) => ({ rule_id: r.rule_id, order_no: i + 1 })) }); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const showUnmatched = async () => {
    try { const p = await api.get<Page<{ alert_id: string; title: string }>>("/alerts/unmatched"); setUnmatched(p.items); }
    catch (e) { message.error(describeError(e)); }
  };
  return <div className="wb-surface">
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    <div className="wb-tools">
      <Input.Search allowClear aria-label="关键字" placeholder="搜索规则名称" onSearch={(v) => setKeyword(v.trim())} />
      <Button onClick={showUnmatched}>查看未匹配清单</Button>
      <span className="wb-total">共 {rows.length} 条</span>
      {canWrite && <Button type="primary" onClick={() => setEditing(null)}>新建丰富规则</Button>}
    </div>
    <Table<Enrich> size="middle" rowKey="rule_id" loading={loading} dataSource={rows} pagination={false} scroll={{ x: "max-content" }} locale={{ emptyText: "没有符合条件的数据" }} columns={[
      { title: "执行顺序", dataIndex: "order_no", align: "right" },
      { title: "规则编号", dataIndex: "rule_id" },
      { title: "规则名称", dataIndex: "name" },
      { title: "补充属性", dataIndex: "fill_fields", render: (v: Enrich["fill_fields"]) => v.length ? v.map((f) => f.attr).join("、") : "—" },
      { title: "近 24 小时命中数", dataIndex: "hits_24h", align: "right" },
      { title: "匹配成功率", dataIndex: "match_rate", align: "right", render: (v: number | null) => v === null ? "—" : Math.round(v * 1000) / 10 + "%" },
      { title: "状态", dataIndex: "status", render: (v) => label(ENABLE_STATUS, v) },
      { title: "更新时间", dataIndex: "updated_at", render: fmtTime },
      { title: "操作", key: "op", render: (_, r, i) => <Space size={4} wrap>
        {canWrite && <Button type="link" size="small" disabled={i === 0} onClick={() => move(i, -1)}>上移</Button>}
        {canWrite && <Button type="link" size="small" disabled={i === rows.length - 1} onClick={() => move(i, 1)}>下移</Button>}
        {canWrite && <Button type="link" size="small" onClick={() => setEditing(r)}>编辑</Button>}
        {canWrite && <Button type="link" size="small" onClick={() => toggle(r)}>{r.status === "ENABLED" ? "停用" : "启用"}</Button>}
        {canWrite && <Popconfirm title="确认删除该丰富规则？" onConfirm={() => remove(r)}><Button type="link" size="small" danger>删除</Button></Popconfirm>}
      </Space> },
    ]} />
    <Drawer width={520} title="未匹配清单" open={!!unmatched} onClose={() => setUnmatched(null)}>
      <Table size="small" rowKey="alert_id" pagination={false} dataSource={unmatched ?? []} locale={{ emptyText: "暂无未匹配资产的告警" }} columns={[{ title: "告警编号", dataIndex: "alert_id" }, { title: "告警名称", dataIndex: "title" }]} />
    </Drawer>
    {editing !== undefined && <EnrichModal rule={editing} nextOrder={rows.length + 1} onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); void load(); }} />}
  </div>;
}

const FILL_ATTRS = [
  { value: "biz_id", label: "业务编号" }, { value: "biz_name", label: "业务名称" }, { value: "owner_name", label: "责任人姓名" },
  { value: "room", label: "机房位置" }, { value: "svc_level", label: "服务等级" },
];

function EnrichModal({ rule, nextOrder, onClose, onSaved }: { rule: Enrich | null; nextOrder: number; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const [test, setTest] = useState<{ before: Record<string, unknown>; after: Record<string, unknown> & { enrich_attrs?: Record<string, unknown> }; matched: boolean } | null>(null);
  useEffect(() => {
    if (rule) form.setFieldsValue({ name: rule.name, order_no: rule.order_no, pattern: rule.extract_rules[0]?.pattern ?? "", use_cmdb: !!rule.cmdb_model, fill: rule.fill_fields.map((f) => f.attr), replace_from: rule.replace_rules[0]?.from ?? "", replace_to: rule.replace_rules[0]?.to ?? "", overwrite: rule.overwrite });
    else form.setFieldsValue({ order_no: nextOrder, pattern: "host=(\\d+\\.\\d+\\.\\d+\\.\\d+)", use_cmdb: true, fill: ["biz_id", "biz_name", "owner_name", "room", "svc_level"], overwrite: "KEEP", replace_from: "accel_temp_high", replace_to: "算力卡过热" });
  }, [rule, nextOrder, form]);
  const build = (v: Record<string, unknown>) => ({
    name: v.name, order_no: Number(v.order_no),
    extract_rules: v.pattern ? [{ source: "raw_content", method: "REGEX", pattern: v.pattern, field: "src_addr" }] : [],
    cmdb_model: v.use_cmdb ? "HOST" : null,
    match_key: v.use_cmdb ? { alert_field: "src_addr", ci_field: "intranet_ip" } : null,
    fill_fields: ((v.fill as string[]) ?? []).map((attr) => ({ attr, target: attr === "biz_id" ? "biz_no" : attr })),
    replace_rules: v.replace_from ? [{ field: "title", from: v.replace_from, to: v.replace_to ?? "", mode: "TEXT" }] : [],
    overwrite: v.overwrite ?? "KEEP", on_miss: "MARK_PASS",
  });
  const submit = async () => {
    const v = await form.validateFields();
    setSaving(true);
    try {
      if (rule) await api.put("/alert-enrich-rules/" + rule.rule_id, { ...build(v), row_version: rule.row_version });
      else await api.post("/alert-enrich-rules", build(v));
      message.success(rule ? "丰富规则已保存" : "丰富规则已创建，状态为停用");
      onSaved();
    } catch (e) { message.error(describeError(e)); } finally { setSaving(false); }
  };
  const runTest = async () => {
    const v = form.getFieldsValue();
    try { setTest(await api.post("/alert-enrich-rules/test", { rule: build(v), sample: {} })); }
    catch (e) { message.error(describeError(e)); }
  };
  const flat = (o: Record<string, unknown>) => Object.entries(o).flatMap(([k, v]) => k === "enrich_attrs" && v && typeof v === "object" ? Object.entries(v as Record<string, unknown>) : [[k, v] as [string, unknown]]);
  return <Modal open title={rule ? "编辑丰富规则" : "新建丰富规则"} okText="保存" cancelText="取消" confirmLoading={saving} onOk={submit} onCancel={onClose} width={860}>
    <div className="mon-enrich">
      <Form form={form} layout="vertical">
        <div className="mon-grid">
          <Form.Item name="name" label="规则名称" rules={[{ required: true, message: "请输入规则名称" }]}><Input maxLength={64} /></Form.Item>
          <Form.Item name="order_no" label="执行顺序" rules={[{ required: true, message: "请输入执行顺序" }]}><InputNumber min={1} precision={0} style={{ width: "100%" }} /></Form.Item>
        </div>
        <div className="mon-subtitle">字符提取</div>
        <Form.Item name="pattern" label="提取表达式" tooltip="从告警原文中提取主机地址，写入 src_addr"><Input placeholder="正则表达式" /></Form.Item>
        <div className="mon-subtitle">匹配 CMDB 并补充</div>
        <Form.Item name="use_cmdb" valuePropName="checked"><Checkbox>按内网地址匹配算力服务器</Checkbox></Form.Item>
        <Form.Item name="fill" label="补充属性"><Select mode="multiple" options={FILL_ATTRS} /></Form.Item>
        <Form.Item name="overwrite" label="字段已有值时"><Select options={options(OVERWRITE)} /></Form.Item>
        <div className="mon-subtitle">字符替换</div>
        <Space align="baseline">
          <Form.Item name="replace_from" label="原告警名称"><Input /></Form.Item>
          <Form.Item name="replace_to" label="替换为"><Input /></Form.Item>
        </Space>
      </Form>
      <div className="mon-test">
        <Space><Button onClick={runTest}>测试规则</Button></Space>
        {test && <div className="mon-compare">
          <div><h4>丰富前</h4>{flat(test.before).map(([k, v]) => <div key={k}><span className="mon-k">{k}</span>{dash(v)}</div>)}</div>
          <div><h4>丰富后</h4>{flat(test.after).map(([k, v]) => {
            const before = Object.fromEntries(flat(test.before))[k];
            return <div key={k} className={before !== v ? "mon-changed" : undefined}><span className="mon-k">{k}</span>{dash(v)}</div>;
          })}</div>
        </div>}
      </div>
    </div>
  </Modal>;
}
