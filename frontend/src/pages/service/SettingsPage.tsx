import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Checkbox, Descriptions, Drawer, Form, Input, InputNumber, Modal, Popconfirm, Radio, Select, Space, Switch, Table, message } from "antd";
import { api, describeError, type Page } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import { CONN_STATUS, ENABLE_STATUS, FLOW_TYPE, MATCH_FIELD, SENDER_POLICY, SLA_STATUS, TICKET_TYPE, UNIT, dash, fmtTime, label, options } from "./dict";
import "./service.css";

interface Flow { flow_id: string; flow_name: string; flow_type: string; status: string }
interface Target { value: number; unit: string }
interface Sla {
  sla_id: string; sla_name: string; status: string; flow_ids: string[]; priority: number;
  match_rules: { logic: string; conditions: { field: string; op: string; value: string }[] };
  response_target: Target; resolve_target: Target; start_cond: { response: string; resolve: string }; stop_cond: { response: string; resolve: string };
  pause_cond: string; calendar: { work_hours: unknown; use_holiday: boolean }; response_rate: number | null; resolve_rate: number | null; row_version: number; updated_at: string;
}
interface Channel {
  channel_id: string; channel_name: string; mailbox: string; protocol: string; host: string; port: number; use_tls: boolean; username: string; secret_masked: string;
  smtp_host: string | null; smtp_port: number | null; smtp_tls: boolean; ticket_type: string; default_biz_id: string | null; flow_id: string; sender_policy: string; domains: string[];
  poll_seconds: number; auto_reply: boolean; status: string; conn_status: string; today_created: number; row_version: number; updated_at: string;
}

const targetText = (t: Target | undefined) => (t ? t.value + " " + label(UNIT, t.unit) : "—");
const pct = (v: number | null) => (v === null || v === undefined ? "—" : (v * 100).toFixed(2) + "%");

export default function SettingsPage({ tab }: { tab: string }) {
  const { state } = useAuth();
  const roles = state.kind === "authenticated" ? state.me.roles : [];
  const canAdmin = roles.includes("R1");
  if (tab === "mail") return <MailTab canAdmin={canAdmin} />;
  return <SlaTab canAdmin={canAdmin} canSimulate={roles.some((r) => ["R1", "R2", "R3", "R5"].includes(r))} />;
}

// ---------------- SLA 策略 ----------------
function SlaTab({ canAdmin, canSimulate }: { canAdmin: boolean; canSimulate: boolean }) {
  const [rows, setRows] = useState<Sla[]>([]);
  const [flows, setFlows] = useState<Flow[]>([]);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<string>();
  const [editing, setEditing] = useState<{ row: Sla | null } | null>(null);
  const [detail, setDetail] = useState<Sla | null>(null);
  const [sim, setSim] = useState<Sla | null>(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const [d, f] = await Promise.all([
        api.get<Page<Sla>>("/slas", { page_size: 100, status }),
        api.get<Page<Flow>>("/flows", { page_size: 100 }),
      ]);
      setRows(d.items);
      setFlows(f.items);
    } catch (e) { setError(describeError(e)); }
  }, [status]);
  useEffect(() => { void load(); }, [load]);
  const flowName = (id: string) => flows.find((f) => f.flow_id === id)?.flow_name ?? id;

  const toggle = async (s: Sla) => {
    try {
      await api.post("/slas/" + s.sla_id + (s.status === "ENABLED" ? "/disable" : "/enable"), { row_version: s.row_version });
      message.success(s.status === "ENABLED" ? "SLA 已停用" : "SLA 已启用");
      await load();
    } catch (e) { message.error(describeError(e)); }
  };
  const remove = async (s: Sla) => {
    try { await api.del("/slas/" + s.sla_id); message.success("已删除"); await load(); } catch (e) { message.error(describeError(e)); }
  };

  return (
    <>
      <div className="svc-toolbar">
        <div className="svc-filters">
          <Select allowClear placeholder="状态" style={{ width: 120 }} value={status} onChange={setStatus} options={options(SLA_STATUS)} />
        </div>
        {canAdmin ? <Button type="primary" onClick={() => setEditing({ row: null })}>新建 SLA</Button> : null}
      </div>
      {error ? <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} /> : null}
      <Table<Sla> rowKey="sla_id" size="middle" dataSource={rows} pagination={false} columns={[
        { title: "策略编号", dataIndex: "sla_id", render: (v: string, s) => <Button type="link" className="svc-link" onClick={() => setDetail(s)}>{v}</Button> },
        { title: "策略名称", dataIndex: "sla_name" },
        { title: "适用流程", dataIndex: "flow_ids", render: (v: string[]) => (v.length ? v.map(flowName).join("、") : "—") },
        { title: "服务时间", key: "cal", render: (_, s) => (s.calendar?.work_hours === "ALL_DAY" ? "7×24" : "工作日 09:00–18:00") + (s.calendar?.use_holiday ? "（含法定节假日）" : "") },
        { title: "响应时限", dataIndex: "response_target", align: "right", render: targetText },
        { title: "解决时限", dataIndex: "resolve_target", align: "right", render: targetText },
        { title: "优先级", dataIndex: "priority", align: "right" },
        { title: "状态", dataIndex: "status", render: (v: string) => label(SLA_STATUS, v) },
        { title: "更新时间", dataIndex: "updated_at", render: fmtTime },
        { title: "操作", key: "op", render: (_, s) => (
          <Space size={4}>
            {canSimulate ? <Button type="link" className="svc-link" onClick={() => setSim(s)}>试算</Button> : null}
            {canAdmin ? <Button type="link" className="svc-link" onClick={() => setEditing({ row: s })}>编辑</Button> : null}
            {canAdmin ? <Button type="link" className="svc-link" onClick={() => toggle(s)}>{s.status === "ENABLED" ? "停用" : "启用"}</Button> : null}
            {canAdmin && s.status !== "ENABLED" ? <Popconfirm title="确认删除该 SLA？" onConfirm={() => remove(s)}><Button type="link" danger className="svc-link">删除</Button></Popconfirm> : null}
          </Space>
        ) },
      ]} />
      <SlaModal state={editing} flows={flows.filter((f) => f.status === "PUBLISHED")} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />
      <SimulateModal sla={sim} onClose={() => setSim(null)} />
      <Drawer open={!!detail} width={640} title={detail ? detail.sla_id + " " + detail.sla_name : ""} onClose={() => setDetail(null)}>
        {detail ? <Descriptions size="small" column={2} bordered items={[
          { key: "s", label: "状态", children: label(SLA_STATUS, detail.status) },
          { key: "p", label: "匹配优先级", children: detail.priority },
          { key: "f", label: "适用流程", children: detail.flow_ids.length ? detail.flow_ids.map(flowName).join("、") : "—", span: 2 },
          { key: "m", label: "匹配条件", span: 2, children: detail.match_rules?.conditions?.length ? detail.match_rules.conditions.map((c) => label(MATCH_FIELD, c.field) + (c.op === "IN" ? " 属于 " : " = ") + c.value).join(detail.match_rules.logic === "OR" ? " 或 " : " 且 ") : "全部匹配" },
          { key: "r", label: "响应时限", children: targetText(detail.response_target) },
          { key: "v", label: "解决时限", children: targetText(detail.resolve_target) },
          { key: "c", label: "服务时间", children: (detail.calendar?.work_hours === "ALL_DAY" ? "7×24" : "周一至周五 09:00–18:00") + (detail.calendar?.use_holiday ? "，应用法定节假日" : "") },
          { key: "rs", label: "解决开始条件", children: detail.start_cond?.resolve === "FIRST_ACCEPTED" ? "首次受理" : "正式提交" },
          { key: "rr", label: "响应达标率", children: pct(detail.response_rate) },
          { key: "vr", label: "解决达标率", children: pct(detail.resolve_rate) },
        ]} /> : null}
      </Drawer>
    </>
  );
}

function SlaModal({ state, flows, onClose, onSaved }: { state: { row: Sla | null } | null; flows: Flow[]; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const row = state?.row ?? null;
  useEffect(() => {
    if (!state) return;
    form.resetFields();
    const r = state.row;
    form.setFieldsValue(r ? {
      sla_name: r.sla_name, flow_ids: r.flow_ids, priority: r.priority, work_mode: r.calendar?.work_hours === "ALL_DAY" ? "ALL_DAY" : "WORKDAY", use_holiday: r.calendar?.use_holiday,
      match_field: r.match_rules?.conditions?.[0]?.field, match_value: r.match_rules?.conditions?.[0]?.value,
      response_value: r.response_target.value, response_unit: r.response_target.unit, resolve_value: r.resolve_target.value, resolve_unit: r.resolve_target.unit,
      resolve_start: r.start_cond?.resolve ?? "SUBMITTED", resolve_stop: r.stop_cond?.resolve ?? "FINISHED",
    } : { priority: 50, work_mode: "WORKDAY", use_holiday: false, response_value: 2, response_unit: "HOUR", resolve_value: 24, resolve_unit: "HOUR", resolve_start: "SUBMITTED", resolve_stop: "FINISHED" });
  }, [state, form]);

  const save = async () => {
    const v = await form.validateFields();
    setBusy(true);
    try {
      const body = {
        sla_name: v.sla_name, flow_ids: v.flow_ids ?? [], priority: v.priority,
        work_hours: v.work_mode === "ALL_DAY" ? "ALL_DAY" : [{ days: [1, 2, 3, 4, 5], start: "09:00", end: "18:00" }], use_holiday: !!v.use_holiday,
        match_rules: { logic: "AND", conditions: v.match_field && v.match_value ? [{ field: v.match_field, op: "EQ", value: v.match_value }] : [] },
        response_target: { value: v.response_value, unit: v.response_unit }, resolve_target: { value: v.resolve_value, unit: v.resolve_unit },
        start_cond: { response: "SUBMITTED", resolve: v.resolve_start }, stop_cond: { response: "STAGE_ACCEPTED", resolve: v.resolve_stop },
        cancel_cond: "CANCEL_ON_ABORT", pause_cond: "SUSPEND_RETURN",
      };
      if (row) await api.put("/slas/" + row.sla_id, { ...body, row_version: row.row_version });
      else await api.post("/slas", body);
      message.success(row ? "SLA 已保存" : "SLA 已保存为草稿");
      onSaved();
    } catch (e) { message.error(describeError(e)); } finally { setBusy(false); }
  };

  return (
    <Modal open={!!state} title={row ? "编辑 SLA" : "新建 SLA"} onCancel={onClose} onOk={save} confirmLoading={busy} okText="保存 SLA" destroyOnHidden width={680}>
      <Form form={form} layout="vertical">
        <div className="svc-grid">
          <Form.Item name="sla_name" label="SLA 名称" rules={[{ required: true, message: "请填写 SLA 名称" }]}><Input maxLength={50} /></Form.Item>
          <Form.Item name="priority" label="匹配优先级" tooltip="1–999，数字越小越优先" rules={[{ required: true, message: "请填写优先级" }]}><InputNumber min={1} max={999} precision={0} style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="flow_ids" label="适用流程"><Select mode="multiple" options={flows.map((f) => ({ value: f.flow_id, label: f.flow_name + "（" + label(FLOW_TYPE, f.flow_type) + "）" }))} /></Form.Item>
          <Form.Item name="work_mode" label="服务时间"><Radio.Group options={[{ value: "WORKDAY", label: "周一至周五 09:00–18:00" }, { value: "ALL_DAY", label: "7×24" }]} /></Form.Item>
          <Form.Item name="use_holiday" label="法定节假日" valuePropName="checked" tooltip="开启后锁定周一至周五 09:00–18:00，法定节假日全天不计时"><Checkbox>应用法定节假日</Checkbox></Form.Item>
          <Form.Item label="匹配条件">
            <Space.Compact style={{ width: "100%" }}>
              <Form.Item name="match_field" noStyle><Select allowClear placeholder="全部匹配" style={{ width: "50%" }} options={options(MATCH_FIELD)} /></Form.Item>
              <Form.Item name="match_value" noStyle><Input placeholder="取值，如 L1" style={{ width: "50%" }} /></Form.Item>
            </Space.Compact>
          </Form.Item>
          <Form.Item label="响应时限" required>
            <Space.Compact style={{ width: "100%" }}>
              <Form.Item name="response_value" noStyle rules={[{ required: true, message: "请填写响应时限" }]}><InputNumber min={1} style={{ width: "60%" }} /></Form.Item>
              <Form.Item name="response_unit" noStyle><Select style={{ width: "40%" }} options={options(UNIT)} /></Form.Item>
            </Space.Compact>
          </Form.Item>
          <Form.Item label="解决时限" required>
            <Space.Compact style={{ width: "100%" }}>
              <Form.Item name="resolve_value" noStyle rules={[{ required: true, message: "请填写解决时限" }]}><InputNumber min={1} style={{ width: "60%" }} /></Form.Item>
              <Form.Item name="resolve_unit" noStyle><Select style={{ width: "40%" }} options={options(UNIT)} /></Form.Item>
            </Space.Compact>
          </Form.Item>
          <Form.Item name="resolve_start" label="解决计时开始"><Select options={[{ value: "SUBMITTED", label: "正式提交" }, { value: "FIRST_ACCEPTED", label: "首次受理" }]} /></Form.Item>
          <Form.Item name="resolve_stop" label="解决计时结束"><Select options={[{ value: "FINISHED", label: "工单结束" }, { value: "CLOSED", label: "工单关闭" }]} /></Form.Item>
        </div>
      </Form>
    </Modal>
  );
}

function SimulateModal({ sla, onClose }: { sla: Sla | null; onClose: () => void }) {
  const [start, setStart] = useState("");
  const [result, setResult] = useState<{ due_at: string; steps: { step: string; hours: number }[] } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setResult(null); setStart(dayjsLocal()); }, [sla]);
  const run = async () => {
    if (!sla) return;
    setBusy(true);
    try {
      setResult(await api.post("/slas/simulate", { config: { calendar: sla.calendar, resolve_target: sla.resolve_target }, start_at: start }));
    } catch (e) { message.error(describeError(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open={!!sla} title={sla ? "试算：" + sla.sla_name : ""} onCancel={onClose} onOk={run} confirmLoading={busy} okText="开始试算">
      <Form layout="vertical">
        <Form.Item label="开始时间"><Input value={start} onChange={(e) => setStart(e.target.value)} placeholder="2026-12-31T16:00:00+08:00" /></Form.Item>
      </Form>
      {result ? (
        <>
          <Descriptions size="small" column={1} bordered items={[{ key: "d", label: "解决截止时间", children: fmtTime(result.due_at) }]} />
          <Table size="small" style={{ marginTop: 8 }} pagination={false} rowKey={(_, i) => String(i)} dataSource={result.steps} columns={[{ title: "计时步骤", dataIndex: "step" }, { title: "小时", dataIndex: "hours", align: "right" }]} />
        </>
      ) : null}
    </Modal>
  );
}

function dayjsLocal() {
  const d = new Date(Date.now() + 8 * 3600 * 1000);
  return d.toISOString().slice(0, 19) + "+08:00";
}

// ---------------- 邮件渠道 ----------------
function MailTab({ canAdmin }: { canAdmin: boolean }) {
  const [rows, setRows] = useState<Channel[]>([]);
  const [flows, setFlows] = useState<Flow[]>([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<{ row: Channel | null } | null>(null);
  const [inbox, setInbox] = useState<{ inbox_id: string; channel_id: string; from_addr: string; subject: string; received_at: string; status: string; ticket_no: string | null }[]>([]);

  const load = useCallback(async () => {
    setError("");
    try {
      const [d, f, ib] = await Promise.all([
        api.get<Page<Channel>>("/mail-channels", { page_size: 100 }),
        api.get<Page<Flow>>("/flows", { page_size: 100 }),
        api.get<Page<{ inbox_id: string; channel_id: string; from_addr: string; subject: string; received_at: string; status: string; ticket_no: string | null }>>("/mail-inbox", { page_size: 20 }),
      ]);
      setRows(d.items); setFlows(f.items); setInbox(ib.items);
    } catch (e) { setError(describeError(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const toggle = async (c: Channel) => {
    try {
      await api.post("/mail-channels/" + c.channel_id + (c.status === "ENABLED" ? "/disable" : "/enable"), { row_version: c.row_version });
      message.success(c.status === "ENABLED" ? "渠道已停用" : "渠道已启用");
      await load();
    } catch (e) { message.error(describeError(e)); }
  };
  const test = async (c: Channel) => {
    try {
      const r = await api.post<{ conn_status: string; latency_ms: number; message: string }>("/mail-channels/test", { channel_id: c.channel_id, protocol: c.protocol, host: c.host, port: c.port, username: c.username });
      if (r.conn_status === "SUCCESS") message.success(c.protocol + " 收信连接成功，耗时 " + r.latency_ms + " 毫秒");
      else message.error(r.message);
      await load();
    } catch (e) { message.error(describeError(e)); }
  };
  const remove = async (c: Channel) => {
    try { await api.del("/mail-channels/" + c.channel_id); message.success("已删除"); await load(); } catch (e) { message.error(describeError(e)); }
  };
  const INBOX_STATUS: Record<string, string> = { CREATED: "已建单", PENDING_CONFIRM: "待确认", IGNORED: "已忽略", FAILED: "失败", DUPLICATE: "重复" };

  return (
    <>
      <div className="svc-toolbar">
        <div />
        {canAdmin ? <Button type="primary" onClick={() => setEditing({ row: null })}>新建渠道</Button> : null}
      </div>
      {error ? <Alert type="error" showIcon message={error} style={{ marginBottom: 12 }} /> : null}
      <Table<Channel> rowKey="channel_id" size="middle" dataSource={rows} pagination={false} columns={[
        { title: "渠道编号", dataIndex: "channel_id" },
        { title: "渠道名称", dataIndex: "channel_name" },
        { title: "收件邮箱", dataIndex: "mailbox" },
        { title: "收信协议", key: "p", render: (_, c) => c.protocol + " " + c.host + ":" + c.port },
        { title: "发信服务器", key: "smtp", render: (_, c) => (c.smtp_host ? "SMTP " + c.smtp_host + ":" + dash(c.smtp_port) : "—") },
        { title: "工单类型", dataIndex: "ticket_type", render: (v: string) => label(TICKET_TYPE, v) },
        { title: "绑定流程", dataIndex: "flow_id", render: (v: string) => flows.find((f) => f.flow_id === v)?.flow_name ?? v },
        { title: "最近测试结果", dataIndex: "conn_status", render: (v: string) => <span className={v === "FAILED" ? "svc-abnormal" : undefined}>{label(CONN_STATUS, v)}</span> },
        { title: "今日建单", dataIndex: "today_created", align: "right" },
        { title: "状态", dataIndex: "status", render: (v: string) => label(ENABLE_STATUS, v) },
        { title: "操作", key: "op", render: (_, c) => canAdmin ? (
          <Space size={4}>
            <Button type="link" className="svc-link" onClick={() => test(c)}>测试连接</Button>
            <Button type="link" className="svc-link" onClick={() => setEditing({ row: c })}>编辑</Button>
            <Button type="link" className="svc-link" onClick={() => toggle(c)}>{c.status === "ENABLED" ? "停用" : "启用"}</Button>
            {c.status !== "ENABLED" ? <Popconfirm title="确认删除该渠道？" onConfirm={() => remove(c)}><Button type="link" danger className="svc-link">删除</Button></Popconfirm> : null}
          </Space>
        ) : null },
      ]} />
      <div className="svc-subtitle">收信记录</div>
      <Table rowKey="inbox_id" size="small" dataSource={inbox} pagination={false} columns={[
        { title: "收信时间", dataIndex: "received_at", render: fmtTime },
        { title: "渠道", dataIndex: "channel_id", render: (v: string) => rows.find((c) => c.channel_id === v)?.channel_name ?? v },
        { title: "发件人", dataIndex: "from_addr" },
        { title: "主题", dataIndex: "subject" },
        { title: "处理结果", dataIndex: "status", render: (v: string) => <span className={v === "FAILED" ? "svc-abnormal" : undefined}>{label(INBOX_STATUS, v)}</span> },
        { title: "工单编号", dataIndex: "ticket_no", render: dash },
      ]} />
      <ChannelModal state={editing} flows={flows.filter((f) => f.status === "PUBLISHED")} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} />
    </>
  );
}

function ChannelModal({ state, flows, onClose, onSaved }: { state: { row: Channel | null } | null; flows: Flow[]; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState<string>("");
  const row = state?.row ?? null;
  const ticketType = Form.useWatch("ticket_type", form);
  const senderPolicy = Form.useWatch("sender_policy", form);
  useEffect(() => {
    if (!state) return;
    setTesting("");
    form.resetFields();
    const r = state.row;
    form.setFieldsValue(r ? { ...r, secret: undefined, domains: r.domains } : { protocol: "IMAP", port: 993, use_tls: true, smtp_port: 465, smtp_tls: true, ticket_type: "ENTRY", sender_policy: "PLATFORM_USER", poll_seconds: 30, auto_reply: true });
  }, [state, form]);

  const save = async () => {
    const v = await form.validateFields();
    setBusy(true);
    try {
      const body = { ...v, domains: Array.isArray(v.domains) ? v.domains : typeof v.domains === "string" && v.domains ? v.domains.split(/[,，\s]+/) : [] };
      if (row) await api.put("/mail-channels/" + row.channel_id, { ...body, row_version: row.row_version });
      else await api.post("/mail-channels", body);
      message.success(row ? "渠道已保存" : "渠道已新建，默认停用");
      onSaved();
    } catch (e) { message.error(describeError(e)); } finally { setBusy(false); }
  };
  const test = async (kind: "recv" | "smtp") => {
    const v = form.getFieldsValue();
    setTesting(kind);
    try {
      const body = kind === "recv"
        ? { channel_id: row?.channel_id, protocol: v.protocol, host: v.host, port: v.port, username: v.username || v.mailbox, secret: v.secret }
        : { channel_id: row?.channel_id, protocol: "SMTP", host: v.smtp_host, port: v.smtp_port, username: v.username || v.mailbox, secret: v.secret };
      const r = await api.post<{ conn_status: string; latency_ms: number; message: string }>("/mail-channels/test", body);
      const name = kind === "recv" ? v.protocol + " 收信" : "SMTP 发信";
      if (r.conn_status === "SUCCESS") message.success(name + "连接成功，耗时 " + r.latency_ms + " 毫秒"); else message.error(name + "：" + r.message);
    } catch (e) { message.error(describeError(e)); } finally { setTesting(""); }
  };

  return (
    <Modal open={!!state} title={row ? "编辑渠道" : "新建渠道"} onCancel={onClose} onOk={save} confirmLoading={busy} okText="保存渠道" destroyOnHidden width={720}>
      <Form form={form} layout="vertical">
        <div className="svc-grid">
          <Form.Item name="channel_name" label="渠道名称" rules={[{ required: true, message: "请填写渠道名称" }]}><Input maxLength={50} /></Form.Item>
          <Form.Item name="mailbox" label="收件邮箱" rules={[{ required: true, message: "请填写收件邮箱" }, { type: "email", message: "邮箱地址格式不正确" }]}><Input /></Form.Item>
          <Form.Item name="protocol" label="收信协议" rules={[{ required: true }]}><Radio.Group options={[{ value: "IMAP", label: "IMAP" }, { value: "POP3", label: "POP3" }]} /></Form.Item>
          <Form.Item name="use_tls" label="收信加密连接" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="host" label="收信服务器" rules={[{ required: true, message: "请填写收信服务器" }]}><Input /></Form.Item>
          <Form.Item name="port" label="收信端口" rules={[{ required: true, message: "请填写端口" }]}><InputNumber min={1} max={65535} precision={0} style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="smtp_host" label="SMTP 发信服务器"><Input /></Form.Item>
          <Form.Item name="smtp_port" label="SMTP 发信端口"><InputNumber min={1} max={65535} precision={0} style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="username" label="账号"><Input /></Form.Item>
          <Form.Item name="secret" label="密码" tooltip={row ? "留空表示不修改" : undefined}><Input.Password autoComplete="new-password" /></Form.Item>
          <Form.Item name="ticket_type" label="工单类型" rules={[{ required: true }]}><Select options={options(TICKET_TYPE)} onChange={() => form.setFieldValue("flow_id", undefined)} /></Form.Item>
          <Form.Item name="flow_id" label="绑定流程" rules={[{ required: true, message: "请选择绑定流程" }]}>
            <Select options={flows.filter((f) => f.flow_type === ticketType).map((f) => ({ value: f.flow_id, label: f.flow_name }))} />
          </Form.Item>
          {ticketType !== "ENTRY" ? <Form.Item name="default_biz_id" label="默认业务系统" rules={[{ required: true, message: "事件、请求渠道须选择默认业务系统" }]}>
            <Select options={[{ value: "BIZ-001", label: "智能客服推理" }, { value: "BIZ-002", label: "智能文档处理" }, { value: "BIZ-003", label: "模型训练平台" }, { value: "BIZ-004", label: "内部测试环境" }]} />
          </Form.Item> : null}
          <Form.Item name="sender_policy" label="发件人范围" rules={[{ required: true }]}><Select options={options(SENDER_POLICY)} /></Form.Item>
          {senderPolicy === "DOMAIN" ? <Form.Item name="domains" label="允许的邮箱域名" rules={[{ required: true, message: "至少填写一个域名" }]}><Select mode="tags" /></Form.Item> : null}
          <Form.Item name="poll_seconds" label="收取间隔（秒）" rules={[{ required: true, message: "请填写收取间隔" }]}><InputNumber min={2} max={3600} precision={0} style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="auto_reply" label="自动回执" valuePropName="checked"><Switch /></Form.Item>
        </div>
        <Space>
          <Button loading={testing === "recv"} onClick={() => test("recv")}>测试收信连接</Button>
          <Button loading={testing === "smtp"} onClick={() => test("smtp")}>测试发信连接</Button>
        </Space>
      </Form>
    </Modal>
  );
}
