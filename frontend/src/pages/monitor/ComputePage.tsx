import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert, Button, Descriptions, Drawer, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Table, Tag, message,
} from "antd";
import { api, describeError, type Page } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import type { CiItem } from "../../api/types";
import {
  CATEGORY, COLLECT_STATE, DEVICE_MODELS, ENABLE_STATUS, LEVEL, OBJ_MODEL, PLUGIN_STATUS, PLUGIN_TYPE, POLICY_TYPE,
  TARGET_DISPATCH, TASK_STATUS, VALUE_TYPE, dash, fmtTime, label, options,
} from "./dict";
import { LiveRefreshBar, LiveRefreshProvider, useLiveMark, useLiveTask } from "./LiveRefresh";
import MetricChart, { fetchSeries, type SeriesPoint } from "./MetricChart";
import ComputeOverview from "./ComputeOverview";
import "./monitor.css";

interface Metric {
  metric_code: string; obj_model: string; metric_name: string; category: string; value_type: string; unit: string | null;
  default_threshold: number | null; description: string | null; builtin: boolean; row_version: number; updated_at: string;
  ref_count: number; refs: { type: string; id: string; name: string }[];
}
interface PluginVersion { plugin_version: string; status: string; metric_map: { raw_metric: string; metric_code: string }[]; row_version: number }
interface Plugin {
  plugin_id: string; plugin_name: string; plugin_type: string; device_models: string[]; remark: string | null; row_version: number;
  updated_at: string; versions: PluginVersion[]; deployed_hosts: string[];
}
interface TargetState { ci_id: string; dispatch_status: string; collect_state: string | null; dispatch_batch: number; fail_reason: string | null }
interface Task {
  task_id: string; plugin_id: string; plugin_version: string; deploy_status: string; dispatched_at: string | null; task_name: string;
  obj_model: string; targets: string[]; interval_sec: number; row_version: number; updated_at: string; target_states: TargetState[]; plugin_disabled: boolean;
}
interface Condition { operator: string; threshold: number; consecutive: number; level: string }
interface Policy {
  policy_id: string; space_id: string; policy_version: number; metric_code: string | null; policy_name: string; policy_type: string;
  task_ids: string[]; obj_model: string; targets: string[]; status: string; row_version: number; updated_at: string; conditions: Condition[];
}
interface TaskStats { task_count: number; covered: number; coverage: number | null; failed: number }

const OPERATORS = [">", "≥", "<", "≤", "=", "≠"];
const latestVersion = (p: Plugin) => p.versions[p.versions.length - 1];
const pluginStatus = (p: Plugin) => (p.versions.some((v) => v.status === "DEPLOYED") ? "DEPLOYED" : latestVersion(p).status);
const abnormal = (text: string) => <span className={/失败|异常|中断|部分成功/.test(text) ? "status-abnormal" : undefined}>{text}</span>;

function useHosts() {
  const [hosts, setHosts] = useState<CiItem[]>([]);
  const load = useCallback(async () => {
    try {
      const p = await api.get<Page<CiItem>>("/cmdb/cis", { ci_type: "HOST", page: 1, page_size: 100 });
      setHosts([...p.items].sort((a, b) =>
        (a.ci_name ?? "").localeCompare(b.ci_name ?? "", "zh-CN", { numeric: true }) || a.ci_id.localeCompare(b.ci_id, "zh-CN", { numeric: true })));
    } catch { /* 保留已获取的主机列表 */ }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useLiveTask(load);
  return hosts;
}

export default function ComputePage({ tab }: { tab: string }) {
  return <LiveRefreshProvider><ComputeContent tab={tab} /></LiveRefreshProvider>;
}

function ComputeContent({ tab }: { tab: string }) {
  const { state } = useAuth();
  const roles = state.kind === "authenticated" ? state.me.roles : [];
  const canWrite = roles.includes("R1");
  const hosts = useHosts();
  const hostName = useCallback((id: string) => hosts.find((h) => h.ci_id === id)?.ci_name ?? id, [hosts]);
  if (tab === "overview") return <ComputeOverview />;
  if (tab === "policies") return <PoliciesTab canWrite={canWrite} hosts={hosts} hostName={hostName} />;
  if (tab === "metrics") return <MetricsTab canWrite={canWrite} hosts={hosts} />;
  if (tab === "plugins") return <PluginsTab canWrite={canWrite} hosts={hosts} />;
  return <TasksTab canWrite={canWrite} hosts={hosts} hostName={hostName} />;
}

type HostName = (id: string) => string;

// ---------------- 采集任务 ----------------
function TasksTab({ canWrite, hosts, hostName }: { canWrite: boolean; hosts: CiItem[]; hostName: HostName }) {
  const [rows, setRows] = useState<Task[]>([]);
  const [stats, setStats] = useState<TaskStats | null>(null);
  const [plugins, setPlugins] = useState<Plugin[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [keyword, setKeyword] = useState("");
  const [status, setStatus] = useState<string>();
  const [detail, setDetail] = useState<Task | null>(null);
  const [editing, setEditing] = useState<Task | null | undefined>(undefined);
  const [hostDetail, setHostDetail] = useState<string | null>(null);

  const mark = useLiveMark();
  const listSeq = useRef(0);
  const listBusy = useRef(false);
  const load = useCallback(async (silent = false) => {
    if (silent && listBusy.current) return;
    const id = ++listSeq.current;
    listBusy.current = true;
    if (!silent) { setLoading(true); setError(""); }
    try {
      const [list, st, pl] = await Promise.all([
        api.get<Page<Task>>("/mon/tasks", { page: 1, page_size: 100, keyword: keyword || undefined, deploy_status: status }),
        api.get<TaskStats>("/mon/task-stats"),
        api.get<Page<Plugin>>("/mon/plugins", { page: 1, page_size: 100 }),
      ]);
      if (id !== listSeq.current) return;
      setRows(list.items); setStats(st); setPlugins(pl.items);
      setDetail((d) => (d ? list.items.find((t) => t.task_id === d.task_id) ?? null : d));
      setError(""); mark(true);
    } catch (e) { if (id === listSeq.current) { mark(false); if (!silent) setError(describeError(e)); } }
    finally { if (id === listSeq.current) { listBusy.current = false; setLoading(false); } }
  }, [keyword, status, mark]);
  useLiveTask(load);
  useEffect(() => { void load(); }, [load]);

  const act = async (t: Task, action: "dispatch" | "retry" | "stop", ci_ids?: string[]) => {
    try {
      const r = await api.post<{ status: string }>("/mon/tasks/" + t.task_id + "/" + action, { row_version: t.row_version, ...(ci_ids ? { ci_ids } : {}) });
      message.success({ dispatch: "下发完成，任务状态：" + label(TASK_STATUS, r.status), retry: "重试完成，任务状态：" + label(TASK_STATUS, r.status), stop: "任务已停止" }[action]);
      await load();
    } catch (e) { message.error(describeError(e)); }
  };
  const remove = async (t: Task) => {
    try { await api.del("/mon/tasks/" + t.task_id, { row_version: t.row_version }); message.success("采集任务已删除"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const pluginName = (id: string) => plugins.find((p) => p.plugin_id === id)?.plugin_name ?? id;

  return <div className="wb-surface">
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    {stats && <dl className="wb-counts">
      <div><dt>采集任务</dt><dd>{stats.task_count}</dd></div>
      <div><dt>已覆盖主机</dt><dd>{stats.covered}</dd></div>
      <div><dt>覆盖率</dt><dd>{stats.coverage === null ? "—" : Math.round(stats.coverage * 1000) / 10 + "%"}</dd></div>
      <div><dt>下发异常任务</dt><dd className={stats.failed ? "status-abnormal" : undefined}>{stats.failed}</dd></div>
    </dl>}
    <div className="wb-tools">
      <Input.Search allowClear aria-label="关键字" placeholder="搜索任务名称" onSearch={(v) => setKeyword(v.trim())} />
      <Select aria-label="状态" placeholder="状态" allowClear value={status} onChange={setStatus} options={options(TASK_STATUS)} />
      <span className="wb-total">共 {rows.length} 条</span>
      {canWrite && <Button type="primary" onClick={() => setEditing(null)}>新建采集任务</Button>}
    </div>
    <Table<Task> size="middle" rowKey="task_id" loading={loading} dataSource={rows} pagination={false} scroll={{ x: "max-content" }} locale={{ emptyText: "没有符合条件的数据" }}
      columns={[
        { title: "任务编号", dataIndex: "task_id" },
        { title: "任务名称", dataIndex: "task_name", render: (v, t) => <Button type="link" className="mon-link" onClick={() => setDetail(t)}>{v}</Button> },
        { title: "采集插件", dataIndex: "plugin_id", render: (v, t) => <>{pluginName(v)} {t.plugin_version}{t.plugin_disabled && <span className="status-abnormal"> 插件已停用</span>}</> },
        { title: "对象模型", dataIndex: "obj_model", render: (v) => label(OBJ_MODEL, v) },
        { title: "采集对象数", dataIndex: "targets", align: "right", render: (v: string[]) => v.length },
        { title: "采集周期", dataIndex: "interval_sec", align: "right", render: (v) => v + " 秒" },
        { title: "状态", dataIndex: "deploy_status", render: (v) => abnormal(label(TASK_STATUS, v)) },
        { title: "下发时间", dataIndex: "dispatched_at", render: fmtTime },
        { title: "操作", key: "op", render: (_, t) => <Space size={4} wrap>
          <Button type="link" size="small" onClick={() => setDetail(t)}>查看</Button>
          {canWrite && ["NOT_DISPATCHED", "STOPPED"].includes(t.deploy_status) && <Button type="link" size="small" onClick={() => setEditing(t)}>编辑</Button>}
          {canWrite && t.deploy_status === "NOT_DISPATCHED" && <Button type="link" size="small" onClick={() => act(t, "dispatch")}>下发任务</Button>}
          {canWrite && t.deploy_status === "STOPPED" && <Button type="link" size="small" onClick={() => act(t, "dispatch")}>重新下发</Button>}
          {canWrite && ["PARTIAL", "FAILED"].includes(t.deploy_status) && <Button type="link" size="small" onClick={() => act(t, "retry")}>重试失败目标</Button>}
          {canWrite && ["SUCCESS", "PARTIAL", "FAILED"].includes(t.deploy_status) && <Popconfirm title="停止后各目标不再采集，确认停止？" onConfirm={() => act(t, "stop")}><Button type="link" size="small">停止任务</Button></Popconfirm>}
          {canWrite && <Popconfirm title="确认删除该采集任务？" onConfirm={() => remove(t)}><Button type="link" size="small" danger>删除</Button></Popconfirm>}
        </Space> },
      ]} />
    <Drawer width={640} title="采集任务详情" open={!!detail} onClose={() => setDetail(null)}>
      {detail && <>
        <Descriptions column={2} size="small" items={[
          { key: "id", label: "任务编号", children: detail.task_id },
          { key: "name", label: "任务名称", children: detail.task_name },
          { key: "plugin", label: "采集插件", children: pluginName(detail.plugin_id) + " " + detail.plugin_version },
          { key: "model", label: "对象模型", children: label(OBJ_MODEL, detail.obj_model) },
          { key: "interval", label: "采集周期", children: detail.interval_sec + " 秒" },
          { key: "status", label: "状态", children: abnormal(label(TASK_STATUS, detail.deploy_status)) },
          { key: "at", label: "下发时间", children: fmtTime(detail.dispatched_at) },
          { key: "up", label: "更新时间", children: fmtTime(detail.updated_at) },
        ]} />
        <h3 className="mon-subtitle">逐台下发结果</h3>
        <Table<TargetState> size="small" rowKey="ci_id" pagination={false} dataSource={detail.target_states} columns={[
          { title: "主机编号", dataIndex: "ci_id" },
          { title: "主机名称", dataIndex: "ci_id", key: "n", render: (v) => <Button type="link" className="mon-link" onClick={() => setHostDetail(v)}>{hostName(v)}</Button> },
          { title: "下发结果", dataIndex: "dispatch_status", render: (v) => abnormal(label(TARGET_DISPATCH, v)) },
          { title: "采集状态", dataIndex: "collect_state", render: (v) => abnormal(label(COLLECT_STATE, v)) },
          { title: "下发批次", dataIndex: "dispatch_batch", align: "right" },
          { title: "失败原因", dataIndex: "fail_reason", render: dash },
          ...(canWrite && ["PARTIAL", "FAILED"].includes(detail.deploy_status) ? [{ title: "操作", key: "op", render: (_: unknown, s: TargetState) => s.dispatch_status === "FAILED" ? <Button type="link" size="small" onClick={() => act(detail, "retry", [s.ci_id])}>重试</Button> : null }] : []),
        ]} />
      </>}
    </Drawer>
    <HostMonitorDrawer ciId={hostDetail} onClose={() => setHostDetail(null)} />
    {editing !== undefined && <TaskModal task={editing} plugins={plugins} hosts={hosts} onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); void load(); }} />}
  </div>;
}

function HostMonitorDrawer({ ciId, onClose }: { ciId: string | null; onClose: () => void }) {
  const [data, setData] = useState<{ host: { ci_id: string; ci_name: string; device_model: string; run_status: string }; targets: (TargetState & { task_id: string; task_name: string; plugin_version: string })[] } | null>(null);
  const load = useCallback(async () => {
    if (!ciId) { setData(null); return; }
    try { setData(await api.get<typeof data>("/mon/hosts/" + ciId)); }
    catch { /* 保留已获取的主机信息 */ }
  }, [ciId]);
  useEffect(() => { setData(null); void load(); }, [load]);
  useLiveTask(load, !!ciId);
  return <Drawer width={600} title="主机监控详情" open={!!ciId} onClose={onClose}>
    {data && <>
      <Descriptions column={2} size="small" items={[
        { key: "id", label: "主机编号", children: data.host.ci_id },
        { key: "n", label: "主机名称", children: data.host.ci_name },
        { key: "m", label: "型号", children: data.host.device_model },
        { key: "s", label: "运行状态", children: data.host.run_status === "OFFLINE" ? <span className="status-abnormal">离线</span> : "在线" },
      ]} />
      <h3 className="mon-subtitle">关联采集任务</h3>
      <Table size="small" rowKey="task_id" pagination={false} dataSource={data.targets} locale={{ emptyText: "该主机暂无采集任务" }} columns={[
        { title: "任务名称", dataIndex: "task_name" },
        { title: "插件版本", dataIndex: "plugin_version" },
        { title: "下发结果", dataIndex: "dispatch_status", render: (v) => abnormal(label(TARGET_DISPATCH, v)) },
        { title: "采集状态", dataIndex: "collect_state", render: (v) => abnormal(label(COLLECT_STATE, v)) },
      ]} />
    </>}
  </Drawer>;
}

function TaskModal({ task, plugins, hosts, onClose, onSaved }: { task: Task | null; plugins: Plugin[]; hosts: CiItem[]; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const pluginKey: string | undefined = Form.useWatch("plugin", form);
  const deployed = useMemo(() => plugins.flatMap((p) => p.versions.filter((v) => v.status === "DEPLOYED").map((v) => ({ value: p.plugin_id + "@" + v.plugin_version, label: p.plugin_name + " " + v.plugin_version, models: p.device_models }))), [plugins]);
  const models = deployed.find((d) => d.value === pluginKey)?.models;
  const hostOptions = hosts.map((h) => {
    const mismatch = !!models && !models.includes(h.device_model ?? "");
    return { value: h.ci_id, label: h.ci_name + "（" + h.ci_id + "，" + h.device_model + (h.run_status === "OFFLINE" ? "，离线" : "") + "）" + (mismatch ? "，型号不符" : ""), disabled: mismatch };
  });
  useEffect(() => {
    if (task) form.setFieldsValue({ task_name: task.task_name, plugin: task.plugin_id + "@" + task.plugin_version, obj_model: task.obj_model, targets: task.targets, interval_sec: task.interval_sec });
    else form.setFieldsValue({ obj_model: "CARD", interval_sec: 2 });
  }, [task, form]);
  const submit = async () => {
    const v = await form.validateFields();
    const [plugin_id, plugin_version] = String(v.plugin).split("@");
    const body = { task_name: v.task_name, plugin_id, plugin_version, obj_model: v.obj_model, targets: v.targets, interval_sec: v.interval_sec };
    setSaving(true);
    try {
      if (task) await api.put("/mon/tasks/" + task.task_id, { ...body, row_version: task.row_version });
      else await api.post("/mon/tasks", body);
      message.success(task ? "采集任务已保存" : "采集任务已创建，状态为待下发");
      onSaved();
    } catch (e) { message.error(describeError(e)); } finally { setSaving(false); }
  };
  return <Modal open title={task ? "编辑采集任务" : "新建采集任务"} okText="保存" cancelText="取消" confirmLoading={saving} onOk={submit} onCancel={onClose} destroyOnHidden width={640}>
    <Form form={form} layout="vertical" preserve={false}>
      <Form.Item name="task_name" label="任务名称" rules={[{ required: true, message: "请输入任务名称" }]}><Input maxLength={64} /></Form.Item>
      <Form.Item name="plugin" label="采集插件" rules={[{ required: true, message: "请选择已部署的采集插件" }]} tooltip="只能选用已部署的插件版本，保存时锁定具体版本">
        <Select options={deployed} onChange={() => form.setFieldValue("targets", [])} />
      </Form.Item>
      <Form.Item name="obj_model" label="对象模型" rules={[{ required: true }]} tooltip="对象模型为算力卡时，任务仍下发到主机，插件为该主机下每张卡分别上报">
        <Select options={options(OBJ_MODEL)} />
      </Form.Item>
      <Form.Item name="targets" label="采集目标" rules={[{ required: true, message: "请选择采集目标" }]} tooltip="与插件适用型号不符的主机不可选">
        <Select mode="multiple" options={hostOptions} optionFilterProp="label" disabled={!pluginKey} />
      </Form.Item>
      <Form.Item name="interval_sec" label="采集周期（秒）" rules={[{ required: true, message: "请输入采集周期" }]}>
        <InputNumber min={2} max={3600} precision={0} style={{ width: "100%" }} />
      </Form.Item>
    </Form>
  </Modal>;
}

// ---------------- 监控策略 ----------------
function PoliciesTab({ canWrite, hosts, hostName }: { canWrite: boolean; hosts: CiItem[]; hostName: HostName }) {
  const [rows, setRows] = useState<Policy[]>([]);
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [keyword, setKeyword] = useState("");
  const [status, setStatus] = useState<string>();
  const [detail, setDetail] = useState<Policy | null>(null);
  const [editing, setEditing] = useState<Policy | null | undefined>(undefined);
  const mark = useLiveMark();
  const listSeq = useRef(0);
  const listBusy = useRef(false);
  const load = useCallback(async (silent = false) => {
    if (silent && listBusy.current) return;
    const id = ++listSeq.current;
    listBusy.current = true;
    if (!silent) { setLoading(true); setError(""); }
    try {
      const [list, ms, ts] = await Promise.all([
        api.get<Page<Policy>>("/mon/policies", { page: 1, page_size: 100, keyword: keyword || undefined, status }),
        api.get<Page<Metric>>("/mon/metrics", { page: 1, page_size: 100 }),
        api.get<Page<Task>>("/mon/tasks", { page: 1, page_size: 100 }),
      ]);
      if (id !== listSeq.current) return;
      setRows(list.items); setMetrics(ms.items); setTasks(ts.items);
      setDetail((d) => (d ? list.items.find((p) => p.policy_id === d.policy_id) ?? null : d));
      setError(""); mark(true);
    } catch (e) { if (id === listSeq.current) { mark(false); if (!silent) setError(describeError(e)); } }
    finally { if (id === listSeq.current) { listBusy.current = false; setLoading(false); } }
  }, [keyword, status, mark]);
  useLiveTask(load);
  useEffect(() => { void load(); }, [load]);
  const toggle = async (p: Policy) => {
    try { await api.post("/mon/policies/" + p.policy_id + (p.status === "ENABLED" ? "/disable" : "/enable"), { row_version: p.row_version }); message.success(p.status === "ENABLED" ? "监控策略已停用" : "监控策略已启用"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const remove = async (p: Policy) => {
    try { await api.del("/mon/policies/" + p.policy_id, { row_version: p.row_version }); message.success("监控策略已删除"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const metricName = (c: string | null) => (c ? metrics.find((m) => m.metric_code === c)?.metric_name ?? c : "—");
  const condText = (p: Policy) => p.policy_type === "NODATA" ? "连续无数据" : p.conditions.map((c) => "连续 " + c.consecutive + " 次 " + c.operator + " " + c.threshold + "（" + label(LEVEL, c.level) + "）").join("；");
  const taskName = (id: string) => tasks.find((t) => t.task_id === id)?.task_name ?? id;
  return <div className="wb-surface">
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    <div className="wb-tools">
      <Input.Search allowClear aria-label="关键字" placeholder="搜索策略名称" onSearch={(v) => setKeyword(v.trim())} />
      <Select aria-label="状态" placeholder="状态" allowClear value={status} onChange={setStatus} options={options(ENABLE_STATUS)} />
      <span className="wb-total">共 {rows.length} 条</span>
      {canWrite && <Button type="primary" onClick={() => setEditing(null)}>新建监控策略</Button>}
    </div>
    <Table<Policy> size="middle" rowKey="policy_id" loading={loading} dataSource={rows} pagination={false} scroll={{ x: "max-content" }} locale={{ emptyText: "没有符合条件的数据" }} columns={[
      { title: "策略编号", dataIndex: "policy_id" },
      { title: "策略名称", dataIndex: "policy_name", render: (v, p) => <Button type="link" className="mon-link" onClick={() => setDetail(p)}>{v}</Button> },
      { title: "策略类型", dataIndex: "policy_type", render: (v) => label(POLICY_TYPE, v) },
      { title: "监控指标", dataIndex: "metric_code", render: metricName },
      { title: "触发条件", key: "cond", render: (_, p) => condText(p) },
      { title: "绑定任务", dataIndex: "task_ids", render: (v: string[]) => v.map(taskName).join("、") },
      { title: "策略版本", dataIndex: "policy_version", align: "right" },
      { title: "状态", dataIndex: "status", render: (v) => label(ENABLE_STATUS, v) },
      { title: "操作", key: "op", render: (_, p) => <Space size={4} wrap>
        <Button type="link" size="small" onClick={() => setDetail(p)}>查看</Button>
        {canWrite && <Button type="link" size="small" onClick={() => setEditing(p)}>编辑</Button>}
        {canWrite && <Button type="link" size="small" onClick={() => toggle(p)}>{p.status === "ENABLED" ? "停用" : "启用"}</Button>}
        {canWrite && <Popconfirm title="确认删除该监控策略？" onConfirm={() => remove(p)}><Button type="link" size="small" danger>删除</Button></Popconfirm>}
      </Space> },
    ]} />
    <Drawer width={600} title="监控策略详情" open={!!detail} onClose={() => setDetail(null)}>
      {detail && <>
        <Descriptions column={1} size="small" items={[
          { key: "id", label: "策略编号", children: detail.policy_id },
          { key: "n", label: "策略名称", children: detail.policy_name },
          { key: "t", label: "策略类型", children: label(POLICY_TYPE, detail.policy_type) },
          { key: "m", label: "监控指标", children: metricName(detail.metric_code) },
          { key: "o", label: "对象模型", children: label(OBJ_MODEL, detail.obj_model) },
          { key: "task", label: "数据来源", children: detail.task_ids.map(taskName).join("、") },
          { key: "tg", label: "监控目标", children: detail.targets.map(hostName).join("、") },
          { key: "sp", label: "权限空间", children: detail.space_id },
          { key: "v", label: "策略版本", children: detail.policy_version },
          { key: "s", label: "状态", children: label(ENABLE_STATUS, detail.status) },
          { key: "u", label: "更新时间", children: fmtTime(detail.updated_at) },
        ]} />
        <h3 className="mon-subtitle">检测规则</h3>
        <Table<Condition> size="small" rowKey={(c) => c.level} pagination={false} dataSource={detail.conditions} locale={{ emptyText: "无阈值规则" }} columns={[
          { title: "比较方式", dataIndex: "operator" },
          { title: "阈值", dataIndex: "threshold", align: "right" },
          { title: "连续次数", dataIndex: "consecutive", align: "right" },
          { title: "告警级别", dataIndex: "level", render: (v) => label(LEVEL, v) },
        ]} />
      </>}
    </Drawer>
    {editing !== undefined && <PolicyModal policy={editing} metrics={metrics} tasks={tasks} hosts={hosts} onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); void load(); }} />}
  </div>;
}

function PolicyModal({ policy, metrics, tasks, hosts, onClose, onSaved }: { policy: Policy | null; metrics: Metric[]; tasks: Task[]; hosts: CiItem[]; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const objModel: string = Form.useWatch("obj_model", form) ?? "CARD";
  const policyType: string = Form.useWatch("policy_type", form) ?? "THRESHOLD";
  useEffect(() => {
    if (policy) form.setFieldsValue({ ...policy, conditions: policy.conditions.length ? policy.conditions : [{ operator: ">", consecutive: 3, level: "MAJOR" }] });
    else form.setFieldsValue({ policy_type: "THRESHOLD", obj_model: "CARD", status: "ENABLED", conditions: [{ operator: ">", threshold: 85, consecutive: 3, level: "MAJOR" }] });
  }, [policy, form]);
  const submit = async () => {
    const v = await form.validateFields();
    const body = {
      policy_name: v.policy_name, policy_type: v.policy_type, task_ids: v.task_ids, obj_model: v.obj_model, targets: v.targets,
      space_id: policy?.space_id ?? "SPACE-001", metric_code: v.policy_type === "NODATA" ? null : v.metric_code,
      conditions: v.policy_type === "NODATA" ? [] : (v.conditions as Condition[]).map((c) => ({ ...c, threshold: Number(c.threshold), consecutive: Number(c.consecutive) })),
      recover_cond: { consecutive: 3 }, active_time: { kind: "ALL_DAY" }, notify: { target: "CMDB_OWNER" }, status: v.status ?? "ENABLED",
    };
    setSaving(true);
    try {
      if (policy) await api.put("/mon/policies/" + policy.policy_id, { ...body, row_version: policy.row_version });
      else await api.post("/mon/policies", body);
      message.success(policy ? "监控策略已保存，策略版本递增" : "监控策略已创建");
      onSaved();
    } catch (e) { message.error(describeError(e)); } finally { setSaving(false); }
  };
  return <Modal open title={policy ? "编辑监控策略" : "新建监控策略"} okText="保存" cancelText="取消" confirmLoading={saving} onOk={submit} onCancel={onClose} width={720}>
    <Form form={form} layout="vertical" preserve={false} initialValues={policy ? { ...policy, conditions: policy.conditions.length ? policy.conditions : [{ operator: ">", consecutive: 3, level: "MAJOR" }] } : { policy_type: "THRESHOLD", obj_model: "CARD", status: "ENABLED", conditions: [{ operator: ">", threshold: 85, consecutive: 3, level: "MAJOR" }] }}>
      <div className="mon-grid">
        <Form.Item name="policy_name" label="策略名称" rules={[{ required: true, message: "请输入策略名称" }]}><Input maxLength={64} /></Form.Item>
        <Form.Item name="policy_type" label="策略类型" rules={[{ required: true }]}><Select options={options(POLICY_TYPE)} /></Form.Item>
        <Form.Item name="obj_model" label="对象模型" rules={[{ required: true }]}><Select options={options(OBJ_MODEL)} onChange={() => form.setFieldValue("metric_code", undefined)} /></Form.Item>
        {policyType !== "NODATA" && <Form.Item name="metric_code" label="监控指标" rules={[{ required: true, message: "请选择监控指标" }]}>
          <Select showSearch optionFilterProp="label" options={metrics.filter((m) => m.obj_model === objModel).map((m) => ({ value: m.metric_code, label: m.metric_name + "（" + m.metric_code + "）" }))} />
        </Form.Item>}
        <Form.Item name="task_ids" label="数据来源" rules={[{ required: true, message: "请选择采集任务" }]}>
          <Select mode="multiple" options={tasks.filter((t) => t.obj_model === objModel).map((t) => ({ value: t.task_id, label: t.task_name + "（" + label(TASK_STATUS, t.deploy_status) + "）" }))} />
        </Form.Item>
        <Form.Item name="targets" label="监控目标" rules={[{ required: true, message: "请选择监控目标" }]}>
          <Select mode="multiple" optionFilterProp="label" options={hosts.map((h) => ({ value: h.ci_id, label: h.ci_name + "（" + h.ci_id + "）" }))} />
        </Form.Item>
        <Form.Item name="status" label="状态"><Select options={options(ENABLE_STATUS)} /></Form.Item>
      </div>
      {policyType !== "NODATA" && <>
        <div className="mon-subtitle">检测规则</div>
        <Form.List name="conditions" rules={[{ validator: async (_, v) => { if (!v || v.length < 1) throw new Error("至少一条检测规则"); } }]}>
          {(fields, { add, remove }, { errors }) => <>
            {fields.map((f) => <Space key={f.key} align="baseline" wrap className="mon-cond">
              <Form.Item name={[f.name, "operator"]} rules={[{ required: true, message: "请选择比较方式" }]}><Select aria-label="比较方式" style={{ width: 90 }} options={OPERATORS.map((o) => ({ value: o, label: o }))} /></Form.Item>
              <Form.Item name={[f.name, "threshold"]} rules={[{ required: true, message: "请输入阈值" }]}><InputNumber aria-label="阈值" placeholder="阈值" /></Form.Item>
              <Form.Item name={[f.name, "consecutive"]} rules={[{ required: true, message: "请输入连续次数" }]}><InputNumber aria-label="连续次数" min={1} precision={0} placeholder="连续次数" /></Form.Item>
              <Form.Item name={[f.name, "level"]} rules={[{ required: true, message: "请选择告警级别" }]}><Select aria-label="告警级别" style={{ width: 110 }} placeholder="告警级别" options={options(LEVEL)} /></Form.Item>
              {fields.length > 1 && <Button type="link" danger onClick={() => remove(f.name)}>移除</Button>}
            </Space>)}
            {fields.length < 4 && <Button type="dashed" onClick={() => add({ operator: ">", consecutive: 3 })}>添加规则</Button>}
            <Form.ErrorList errors={errors} />
          </>}
        </Form.List>
      </>}
    </Form>
  </Modal>;
}

// ---------------- 监控指标 ----------------
function MetricsTab({ canWrite, hosts }: { canWrite: boolean; hosts: CiItem[] }) {
  const [rows, setRows] = useState<Metric[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [keyword, setKeyword] = useState("");
  const [category, setCategory] = useState<string>();
  const [detail, setDetail] = useState<Metric | null>(null);
  const [editing, setEditing] = useState<Metric | null | undefined>(undefined);
  const mark = useLiveMark();
  const listSeq = useRef(0);
  const listBusy = useRef(false);
  const load = useCallback(async (silent = false) => {
    if (silent && listBusy.current) return;
    const id = ++listSeq.current;
    listBusy.current = true;
    if (!silent) { setLoading(true); setError(""); }
    try {
      const list = await api.get<Page<Metric>>("/mon/metrics", { page: 1, page_size: 100, keyword: keyword || undefined, category });
      if (id !== listSeq.current) return;
      setRows(list.items);
      setDetail((d) => (d ? list.items.find((m) => m.metric_code === d.metric_code) ?? null : d));
      setError(""); mark(true);
    } catch (e) { if (id === listSeq.current) { mark(false); if (!silent) setError(describeError(e)); } }
    finally { if (id === listSeq.current) { listBusy.current = false; setLoading(false); } }
  }, [keyword, category, mark]);
  useLiveTask(load);
  useEffect(() => { void load(); }, [load]);
  const remove = async (m: Metric) => {
    try { await api.del("/mon/metrics/" + m.metric_code, { row_version: m.row_version }); message.success("监控指标已删除"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const tree = [
    { key: "HOST", name: "主机" }, { key: "HARDWARE", name: "硬件健康" }, { key: "CARD", name: "算力卡" },
  ];
  return <div className="wb-surface mon-split">
    <div className="mon-tree">
      <button type="button" className={"mon-tree-item" + (!category ? " active" : "")} onClick={() => setCategory(undefined)}>全部指标</button>
      {tree.map((t) => <button type="button" key={t.key} className={"mon-tree-item" + (category === t.key ? " active" : "")} onClick={() => setCategory(t.key)}>{t.name}</button>)}
    </div>
    <div className="mon-main">
      {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
      <div className="wb-tools">
        <Input.Search allowClear aria-label="关键字" placeholder="搜索指标名称或编码" onSearch={(v) => setKeyword(v.trim())} />
        <span className="wb-total">共 {rows.length} 条</span>
        {canWrite && <Button type="primary" onClick={() => setEditing(null)}>新建监控指标</Button>}
      </div>
      <Table<Metric> size="middle" rowKey="metric_code" loading={loading} dataSource={rows} pagination={false} scroll={{ x: "max-content" }} locale={{ emptyText: "没有符合条件的数据" }} columns={[
        { title: "指标编码", dataIndex: "metric_code" },
        { title: "指标名称", dataIndex: "metric_name", render: (v, m) => <Button type="link" className="mon-link" onClick={() => setDetail(m)}>{v}</Button> },
        { title: "指标分类", dataIndex: "category", render: (v) => label(CATEGORY, v) },
        { title: "对象模型", dataIndex: "obj_model", render: (v) => label(OBJ_MODEL, v) },
        { title: "数据类型", dataIndex: "value_type", render: (v) => label(VALUE_TYPE, v) },
        { title: "单位", dataIndex: "unit", render: dash },
        { title: "引用数", dataIndex: "ref_count", align: "right" },
        { title: "更新时间", dataIndex: "updated_at", render: fmtTime },
        { title: "操作", key: "op", render: (_, m) => <Space size={4}>
          <Button type="link" size="small" onClick={() => setDetail(m)}>查看</Button>
          {canWrite && <Button type="link" size="small" onClick={() => setEditing(m)}>编辑</Button>}
          {canWrite && <Popconfirm title="确认删除该监控指标？" onConfirm={() => remove(m)}><Button type="link" size="small" danger disabled={m.ref_count > 0}>删除</Button></Popconfirm>}
        </Space> },
      ]} />
    </div>
    <MetricDrawer metric={detail} hosts={hosts} onClose={() => setDetail(null)} />
    {editing !== undefined && <MetricModal metric={editing} onClose={() => setEditing(undefined)} onSaved={() => { setEditing(undefined); void load(); }} />}
  </div>;
}

function MetricDrawer({ metric, hosts, onClose }: { metric: Metric | null; hosts: CiItem[]; onClose: () => void }) {
  const [ci, setCi] = useState<string>();
  const [points, setPoints] = useState<SeriesPoint[]>([]);
  const [error, setError] = useState("");
  const seq = useRef(0);
  const code = metric?.metric_code;
  const mark = useLiveMark();
  const load = useCallback(async () => {
    if (!code || !ci) return;
    const id = ++seq.current;
    try {
      const d = await fetchSeries(code, ci);
      if (id === seq.current) { setPoints(d); setError(""); mark(true); }
    } catch (e) {
      if (id === seq.current) { setError(describeError(e)); mark(false); }
    }
  }, [code, ci, mark]);
  useEffect(() => {
    setPoints([]); setError("");
    void load();
    return () => { seq.current += 1; };
  }, [load]);
  useEffect(() => { setCi(undefined); }, [code]);
  useLiveTask(load, !!code && !!ci);
  return <Drawer width={680} title="监控指标详情" open={!!metric} onClose={onClose}>
    {metric && <>
      <LiveRefreshBar />
      <h3 className="mon-subtitle">最近曲线</h3>
      <Select aria-label="预览设备" placeholder="选择一台设备" style={{ width: 260 }} value={ci} onChange={setCi} showSearch optionFilterProp="label"
        options={hosts.map((h) => ({ value: h.ci_id, label: h.ci_name + "（" + h.ci_id + "）" }))} />
      {error && <Alert type="error" showIcon message={error} style={{ marginTop: 8 }} />}
      {ci && points.length > 0 && <MetricChart points={points} metricCode={metric.metric_code} metricName={metric.metric_name} unit={metric.unit} />}
      <h3 className="mon-subtitle">指标信息</h3>
      <Descriptions column={1} size="small" items={[
        { key: "c", label: "指标编码", children: metric.metric_code },
        { key: "n", label: "指标名称", children: metric.metric_name },
        { key: "cat", label: "指标分类", children: label(CATEGORY, metric.category) },
        { key: "o", label: "对象模型", children: label(OBJ_MODEL, metric.obj_model) },
        { key: "t", label: "数据类型", children: label(VALUE_TYPE, metric.value_type) },
        { key: "u", label: "单位", children: dash(metric.unit) },
        { key: "th", label: "参考阈值", children: dash(metric.default_threshold) },
        { key: "d", label: "说明", children: dash(metric.description) },
      ]} />
      <h3 className="mon-subtitle">引用来源</h3>
      {metric.refs.length ? <Space wrap>{metric.refs.map((r) => <Tag key={r.type + r.id}>{(r.type === "PLUGIN" ? "采集插件：" : "监控策略：") + r.name}</Tag>)}</Space> : <span>暂无引用</span>}
    </>}
  </Drawer>;
}

function MetricModal({ metric, onClose, onSaved }: { metric: Metric | null; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const valueType = Form.useWatch("value_type", form);
  const locked = !!metric && metric.ref_count > 0;
  useEffect(() => {
    if (metric) form.setFieldsValue(metric);
    else form.setFieldsValue({ category: "CARD", obj_model: "CARD", value_type: "NUMBER" });
  }, [metric, form]);
  const submit = async () => {
    const v = await form.validateFields();
    setSaving(true);
    try {
      if (metric) await api.put("/mon/metrics/" + metric.metric_code, { ...v, row_version: metric.row_version });
      else await api.post("/mon/metrics", v);
      message.success(metric ? "监控指标已保存" : "监控指标已创建");
      onSaved();
    } catch (e) { message.error(describeError(e)); } finally { setSaving(false); }
  };
  return <Modal open title={metric ? "编辑监控指标" : "新建监控指标"} okText="保存" cancelText="取消" confirmLoading={saving} onOk={submit} onCancel={onClose} width={600}>
    <Form form={form} layout="vertical" preserve={false}>
      <div className="mon-grid">
        <Form.Item name="metric_name" label="指标名称" rules={[{ required: true, message: "请输入指标名称" }]}><Input maxLength={64} /></Form.Item>
        <Form.Item name="metric_code" label="指标编码" rules={[{ required: true, message: "请输入指标编码" }, { pattern: /^[a-z][a-z0-9_]{1,63}$/, message: "以小写字母开头，只能包含小写字母、数字和下划线" }]} tooltip="编码唯一，删除后不可复用">
          <Input disabled={!!metric} />
        </Form.Item>
        <Form.Item name="category" label="指标分类" rules={[{ required: true }]}><Select options={options(CATEGORY)} /></Form.Item>
        <Form.Item name="obj_model" label="对象模型" rules={[{ required: true }]} tooltip={locked ? "指标已被引用，不能修改对象模型、数据类型和单位" : undefined}><Select options={options(OBJ_MODEL)} disabled={locked} /></Form.Item>
        <Form.Item name="value_type" label="数据类型" rules={[{ required: true }]}><Select options={options(VALUE_TYPE)} disabled={locked} /></Form.Item>
        <Form.Item name="unit" label="单位" rules={valueType === "NUMBER" ? [{ required: true, message: "数值型指标须填写单位" }] : []}><Input disabled={locked} placeholder="如 ℃、%、W" /></Form.Item>
        <Form.Item name="default_threshold" label="参考阈值"><InputNumber style={{ width: "100%" }} /></Form.Item>
      </div>
      <Form.Item name="description" label="说明"><Input.TextArea rows={2} maxLength={200} /></Form.Item>
    </Form>
  </Modal>;
}

// ---------------- 采集插件 ----------------
function PluginsTab({ canWrite, hosts }: { canWrite: boolean; hosts: CiItem[] }) {
  const [rows, setRows] = useState<Plugin[]>([]);
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [keyword, setKeyword] = useState("");
  const [model, setModel] = useState<string>();
  const [detail, setDetail] = useState<Plugin | null>(null);
  const [creating, setCreating] = useState(false);
  const mark = useLiveMark();
  const listSeq = useRef(0);
  const listBusy = useRef(false);
  const load = useCallback(async (silent = false) => {
    if (silent && listBusy.current) return;
    const id = ++listSeq.current;
    listBusy.current = true;
    if (!silent) { setLoading(true); setError(""); }
    try {
      const [list, ms] = await Promise.all([
        api.get<Page<Plugin>>("/mon/plugins", { page: 1, page_size: 100, keyword: keyword || undefined, device_model: model }),
        api.get<Page<Metric>>("/mon/metrics", { page: 1, page_size: 100 }),
      ]);
      if (id !== listSeq.current) return;
      setRows(list.items); setMetrics(ms.items);
      setDetail((d) => (d ? list.items.find((p) => p.plugin_id === d.plugin_id) ?? null : d));
      setError(""); mark(true);
    } catch (e) { if (id === listSeq.current) { mark(false); if (!silent) setError(describeError(e)); } }
    finally { if (id === listSeq.current) { listBusy.current = false; setLoading(false); } }
  }, [keyword, model, mark]);
  useLiveTask(load);
  useEffect(() => { void load(); }, [load]);
  const versionAction = async (p: Plugin, v: PluginVersion, action: "deploy" | "disable") => {
    try { await api.post("/mon/plugins/" + p.plugin_id + "/versions/" + encodeURIComponent(v.plugin_version) + "/" + action, { row_version: v.row_version }); message.success(action === "deploy" ? "插件版本已部署" : "插件版本已停用"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const remove = async (p: Plugin) => {
    try { await api.del("/mon/plugins/" + p.plugin_id, { row_version: p.row_version }); message.success("采集插件已删除"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  return <div className="wb-surface">
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    <div className="wb-tools">
      <Input.Search allowClear aria-label="关键字" placeholder="搜索插件名称" onSearch={(v) => setKeyword(v.trim())} />
      <Select aria-label="适用型号" placeholder="适用型号" allowClear value={model} onChange={setModel} options={DEVICE_MODELS.map((m) => ({ value: m, label: m }))} />
      <span className="wb-total">共 {rows.length} 条</span>
      {canWrite && <Button type="primary" onClick={() => setCreating(true)}>新建采集插件</Button>}
    </div>
    <Table<Plugin> size="middle" rowKey="plugin_id" loading={loading} dataSource={rows} pagination={false} scroll={{ x: "max-content" }} locale={{ emptyText: "没有符合条件的数据" }} columns={[
      { title: "插件编号", dataIndex: "plugin_id" },
      { title: "插件名称", dataIndex: "plugin_name", render: (v, p) => <Button type="link" className="mon-link" onClick={() => setDetail(p)}>{v}</Button> },
      { title: "插件类型", dataIndex: "plugin_type", render: (v) => label(PLUGIN_TYPE, v) },
      { title: "适用型号", dataIndex: "device_models", render: (v: string[]) => v.join("、") },
      { title: "指标映射数", key: "map", align: "right", render: (_, p) => latestVersion(p).metric_map.length },
      { title: "版本", key: "ver", render: (_, p) => latestVersion(p).plugin_version },
      { title: "状态", key: "st", render: (_, p) => abnormal(label(PLUGIN_STATUS, pluginStatus(p))) },
      { title: "更新时间", dataIndex: "updated_at", render: fmtTime },
      { title: "操作", key: "op", render: (_, p) => {
        const v = latestVersion(p);
        return <Space size={4} wrap>
          <Button type="link" size="small" onClick={() => setDetail(p)}>查看</Button>
          {canWrite && ["UNDEPLOYED", "DEPLOY_ERROR"].includes(v.status) && <Button type="link" size="small" onClick={() => versionAction(p, v, "deploy")}>{v.status === "DEPLOY_ERROR" ? "重试部署" : "部署"}</Button>}
          {canWrite && v.status === "DEPLOYED" && <Popconfirm title="停用后不能被新任务选用，已有任务继续运行。确认停用？" onConfirm={() => versionAction(p, v, "disable")}><Button type="link" size="small">停用</Button></Popconfirm>}
          {canWrite && <Popconfirm title="确认删除该采集插件？" onConfirm={() => remove(p)}><Button type="link" size="small" danger>删除</Button></Popconfirm>}
        </Space>;
      } },
    ]} />
    <PluginDrawer plugin={detail} metrics={metrics} hosts={hosts} canWrite={canWrite} onChanged={load} onClose={() => setDetail(null)} />
    {creating && <PluginModal metrics={metrics} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); void load(); }} />}
  </div>;
}

function PluginDrawer({ plugin, metrics, hosts, canWrite, onChanged, onClose }: { plugin: Plugin | null; metrics: Metric[]; hosts: CiItem[]; canWrite: boolean; onChanged: () => Promise<void>; onClose: () => void }) {
  const [ci, setCi] = useState<string>();
  const [points, setPoints] = useState<{ raw_metric: string; metric_code: string; value: number; ts: string }[] | null>(null);
  const [newVersion, setNewVersion] = useState(false);
  useEffect(() => { setCi(undefined); setPoints(null); }, [plugin?.plugin_id]);
  const metricName = (c: string) => metrics.find((m) => m.metric_code === c)?.metric_name ?? c;
  const tryCollect = async () => {
    if (!plugin || !ci) return;
    const v = latestVersion(plugin);
    try { const r = await api.post<{ points: typeof points }>("/mon/plugins/" + plugin.plugin_id + "/versions/" + encodeURIComponent(v.plugin_version) + "/try-collect", { ci_id: ci }); setPoints(r.points ?? []); }
    catch (e) { message.error(describeError(e)); }
  };
  return <Drawer width={640} title="采集插件详情" open={!!plugin} onClose={onClose}>
    {plugin && <>
      <Descriptions column={2} size="small" items={[
        { key: "id", label: "插件编号", children: plugin.plugin_id },
        { key: "n", label: "插件名称", children: plugin.plugin_name },
        { key: "t", label: "插件类型", children: label(PLUGIN_TYPE, plugin.plugin_type) },
        { key: "m", label: "适用型号", children: plugin.device_models.join("、") },
        { key: "h", label: "已下发设备", children: plugin.deployed_hosts.length },
        { key: "r", label: "备注", children: dash(plugin.remark) },
      ]} />
      <h3 className="mon-subtitle">版本</h3>
      <Table<PluginVersion> size="small" rowKey="plugin_version" pagination={false} dataSource={[...plugin.versions].reverse()} columns={[
        { title: "版本", dataIndex: "plugin_version" },
        { title: "状态", dataIndex: "status", render: (v) => abnormal(label(PLUGIN_STATUS, v)) },
        { title: "指标映射", dataIndex: "metric_map", render: (v: PluginVersion["metric_map"]) => v.map((x) => x.raw_metric + " → " + metricName(x.metric_code)).join("；") },
      ]} />
      {canWrite && <Button style={{ marginTop: 12 }} onClick={() => setNewVersion(true)}>新建插件版本</Button>}
      <h3 className="mon-subtitle">试采集</h3>
      <Space>
        <Select aria-label="试采集主机" placeholder="选择同型号主机" style={{ width: 260 }} value={ci} onChange={setCi} showSearch optionFilterProp="label"
          options={hosts.filter((h) => plugin.device_models.includes(h.device_model ?? "")).map((h) => ({ value: h.ci_id, label: h.ci_name + "（" + h.ci_id + "）" }))} />
        <Button onClick={tryCollect} disabled={!ci || !canWrite}>试采集</Button>
      </Space>
      {points && <Table size="small" style={{ marginTop: 12 }} rowKey="raw_metric" pagination={false} dataSource={points} columns={[
        { title: "原始指标", dataIndex: "raw_metric" },
        { title: "统一指标", dataIndex: "metric_code", render: metricName },
        { title: "采集值", dataIndex: "value", align: "right" },
        { title: "采集时间", dataIndex: "ts", render: fmtTime },
      ]} />}
      {newVersion && <PluginModal plugin={plugin} metrics={metrics} onClose={() => setNewVersion(false)} onSaved={() => { setNewVersion(false); void onChanged(); }} />}
    </>}
  </Drawer>;
}

function PluginModal({ plugin, metrics, onClose, onSaved }: { plugin?: Plugin; metrics: Metric[]; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (plugin) form.setFieldsValue({ metric_map: latestVersion(plugin).metric_map });
    else form.setFieldsValue({ plugin_type: "EXPORTER", plugin_version: "1.0.0", metric_map: [{ raw_metric: "", metric_code: undefined }] });
  }, [plugin, form]);
  const submit = async () => {
    const v = await form.validateFields();
    setSaving(true);
    try {
      if (plugin) await api.post("/mon/plugins/" + plugin.plugin_id + "/versions", { plugin_version: v.plugin_version, metric_map: v.metric_map });
      else await api.post("/mon/plugins", v);
      message.success(plugin ? "插件版本已创建，状态为未部署" : "采集插件已创建，状态为未部署");
      onSaved();
    } catch (e) { message.error(describeError(e)); } finally { setSaving(false); }
  };
  return <Modal open title={plugin ? "新建插件版本" : "新建采集插件"} okText="保存" cancelText="取消" confirmLoading={saving} onOk={submit} onCancel={onClose} width={680}>
    <Form form={form} layout="vertical" preserve={false}>
      {!plugin && <div className="mon-grid">
        <Form.Item name="plugin_name" label="插件名称" rules={[{ required: true, message: "请输入插件名称" }]}><Input maxLength={64} /></Form.Item>
        <Form.Item name="plugin_type" label="插件类型" rules={[{ required: true }]}><Select options={options(PLUGIN_TYPE)} /></Form.Item>
        <Form.Item name="device_models" label="适用型号" rules={[{ required: true, message: "请选择适用型号" }]}><Select mode="multiple" options={DEVICE_MODELS.map((m) => ({ value: m, label: m }))} /></Form.Item>
      </div>}
      <Form.Item name="plugin_version" label="版本号" rules={[{ required: true, message: "请输入版本号" }]}><Input style={{ width: 200 }} /></Form.Item>
      <div className="mon-subtitle">指标映射</div>
      <Form.List name="metric_map" rules={[{ validator: async (_, v) => { if (!v || v.length < 1) throw new Error("至少配置一项指标映射"); } }]}>
        {(fields, { add, remove }, { errors }) => <>
          {fields.map((f) => <Space key={f.key} align="baseline" className="mon-cond">
            <Form.Item name={[f.name, "raw_metric"]} rules={[{ required: true, message: "请输入原始指标名" }]}><Input aria-label="原始指标名" placeholder="原始指标名" style={{ width: 240 }} /></Form.Item>
            <span>→</span>
            <Form.Item name={[f.name, "metric_code"]} rules={[{ required: true, message: "请选择统一指标" }]}><Select aria-label="统一指标" placeholder="统一指标" style={{ width: 260 }} showSearch optionFilterProp="label" options={metrics.map((m) => ({ value: m.metric_code, label: m.metric_name + "（" + m.metric_code + "）" }))} /></Form.Item>
            {fields.length > 1 && <Button type="link" danger onClick={() => remove(f.name)}>移除</Button>}
          </Space>)}
          <Button type="dashed" onClick={() => add({ raw_metric: "" })}>添加映射</Button>
          <Form.ErrorList errors={errors} />
        </>}
      </Form.List>
      {!plugin && <Form.Item name="remark" label="备注" style={{ marginTop: 12 }}><Input.TextArea rows={2} maxLength={200} /></Form.Item>}
    </Form>
  </Modal>;
}
