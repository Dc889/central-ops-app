import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Descriptions, Drawer, Form, Input, Modal, Select, Space, Table, message } from "antd";
import { api, describeError } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import { LOG_TYPE, fmtNum, fmtTime, label, options } from "./dict";
import "./p4.css";

interface LogRow {
  log_id: string; log_time: string; level: string; log_type: string; account: string; src_ip: string; dst_ip: string;
  mobile: string; action: string; result: string; content: string; ci_id: string | null; host_name: string | null; parse_status: string;
}
interface SearchResult { rows: LogRow[]; total: number }
interface Bucket { key: string; count: number }
interface Panel { panel_id: string; title: string; value: number; series: Record<string, unknown>[]; error_count?: number }
interface ClusterRule { cluster_rule_id: string; rule_name: string; log_type: string; algorithm: string; similarity: number; status: string; updated_at: string }
interface Group { group_id: string; template: string; count: number; ratio: number; sample: string; label: string | null }
interface RunResult { run: { cluster_run_id: string; saved: boolean; status: string }; summary: { group_count: number; total: number; scattered: number; noise: number }; groups: Group[] }
interface AccessRecord { access_id: string; user_id: string; log_id: string; reason: string; granted_at: string; expire_at: string }

const HOSTS = [
  { value: "HOST000001", label: "gpu-a01" }, { value: "HOST000002", label: "gpu-a02" }, { value: "HOST000003", label: "gpu-a03" }, { value: "HOST000004", label: "gpu-b01" },
];
const LEVEL_OPTIONS = ["ERROR", "WARN", "INFO"].map((v) => ({ value: v, label: v }));

function Bars({ rows, nameKey, valueKey }: { rows: Record<string, unknown>[]; nameKey: string; valueKey: string }) {
  const max = Math.max(1, ...rows.map((r) => Number(r[valueKey]) || 0));
  if (!rows.length) return <div className="p4-bars">暂无数据</div>;
  return <div className="p4-bars">{rows.map((r, i) => (
    <div className="p4-bar" key={i}>
      <span>{String(r[nameKey] ?? "") || "（空）"}</span>
      <span className="p4-bar-track"><span className="p4-bar-fill" style={{ display: "block", width: ((Number(r[valueKey]) || 0) / max) * 100 + "%" }} /></span>
      <span className="p4-num">{fmtNum(Number(r[valueKey]) || 0)}</span>
    </div>
  ))}</div>;
}

export default function LogsExplorePage({ tab }: { tab: string }) {
  return tab === "clusters" ? <ClustersTab /> : <DashboardTab />;
}

function DashboardTab() {
  const { state } = useAuth();
  const roles = state.kind === "authenticated" ? state.me.roles : [];
  const canPlain = roles.includes("R6") || roles.includes("R1");
  const [keyword, setKeyword] = useState("");
  const [level, setLevel] = useState<string>();
  const [host, setHost] = useState<string>();
  const [logType, setLogType] = useState<string>();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [rows, setRows] = useState<LogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [trend, setTrend] = useState<Bucket[]>([]);
  const [levels, setLevels] = useState<Bucket[]>([]);
  const [panels, setPanels] = useState<Panel[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<{ row: LogRow; plain: boolean } | null>(null);
  const [plainFor, setPlainFor] = useState<LogRow | null>(null);
  const [reason, setReason] = useState("");
  const [records, setRecords] = useState<AccessRecord[]>([]);

  const filter = useCallback(() => ({ keyword: keyword || undefined, level, ci_id: host, log_type: logType }), [keyword, level, host, logType]);
  const range = useCallback(() => ({ from: from ? from.replace(" ", "T") : undefined, to: to ? to.replace(" ", "T") : undefined }), [from, to]);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [s, t, l, d] = await Promise.all([
        api.post<SearchResult>("/logs/search", { filter: filter(), range: range(), page: 1, page_size: 50 }),
        api.post<{ buckets: Bucket[] }>("/logs/aggregate", { filter: filter(), range: range(), agg: { metric: "COUNT", group_by: "time" } }),
        api.post<{ buckets: Bucket[] }>("/logs/aggregate", { filter: filter(), range: range(), agg: { metric: "COUNT", group_by: "level" } }),
        api.post<{ panels: Panel[] }>("/log/dashboards/LD000001/query", {}),
      ]);
      setRows(s.rows); setTotal(s.total); setTrend(t.buckets); setLevels(l.buckets); setPanels(d.panels);
      if (canPlain) {
        const rec = await api.get<{ items: AccessRecord[] }>("/log/plain-access", { page: 1, page_size: 20 });
        setRecords(rec.items);
      }
    } catch (e) { setError(describeError(e)); } finally { setLoading(false); }
  }, [filter, range, canPlain]);
  useEffect(() => { void load(); }, [load]);

  const openDetail = async (r: LogRow) => {
    try { setDetail(await api.get<{ row: LogRow; plain: boolean }>("/logs/" + r.log_id)); }
    catch (e) { message.error(describeError(e)); }
  };
  const submitPlain = async () => {
    if (!plainFor) return;
    try {
      await api.post("/logs/" + plainFor.log_id + "/plain-access", { reason: reason.trim() });
      message.success("明文查看已记录");
      const d = await api.get<{ row: LogRow; plain: boolean }>("/logs/" + plainFor.log_id);
      setDetail(d); setPlainFor(null); setReason("");
      await load();
    } catch (e) { message.error(describeError(e)); }
  };
  const rank = panels.find((p) => p.panel_id === "P3");
  const errorCount = panels.find((p) => p.panel_id === "P2")?.error_count ?? 0;
  const bastionTotal = panels.find((p) => p.panel_id === "P1")?.value ?? 0;

  return <div className="wb-surface">
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    <dl className="wb-counts">
      <div><dt>检索结果</dt><dd>{fmtNum(total)}</dd></div>
      <div><dt>堡垒机日志量</dt><dd>{fmtNum(bastionTotal)}</dd></div>
      <div><dt>ERROR 数</dt><dd className={errorCount ? "status-abnormal" : undefined}>{fmtNum(errorCount)}</dd></div>
      <div><dt>活动日志告警</dt><dd>{fmtNum(panels.find((p) => p.panel_id === "P4")?.value ?? 0)}</dd></div>
    </dl>
    <div className="wb-tools">
      <Input.Search allowClear aria-label="关键字" placeholder="关键字" value={keyword} onChange={(e) => setKeyword(e.target.value)} onSearch={(v) => setKeyword(v.trim())} />
      <Select aria-label="级别" placeholder="级别" allowClear value={level} onChange={setLevel} options={LEVEL_OPTIONS} />
      <Select aria-label="主机" placeholder="主机" allowClear value={host} onChange={setHost} options={HOSTS} />
      <Select aria-label="日志类型" placeholder="日志类型" allowClear value={logType} onChange={setLogType} options={options(LOG_TYPE)} />
      <Input aria-label="开始时间" placeholder="开始时间 2026-12-29T10:00" value={from} onChange={(e) => setFrom(e.target.value)} style={{ width: 210 }} />
      <Input aria-label="结束时间" placeholder="结束时间" value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 180 }} />
      <Button onClick={() => void load()}>查询日志</Button>
    </div>
    <div className="p4-split">
      <div><div className="p4-subtitle">日志量趋势</div><Bars rows={trend as unknown as Record<string, unknown>[]} nameKey="key" valueKey="count" /></div>
      <div><div className="p4-subtitle">级别分布</div><Bars rows={levels as unknown as Record<string, unknown>[]} nameKey="key" valueKey="count" /></div>
    </div>
    {rank && <><div className="p4-subtitle">失败登录排行</div><Bars rows={rank.series} nameKey="account" valueKey="count" /></>}
    <div className="p4-subtitle">日志列表</div>
    <Table<LogRow> size="middle" rowKey="log_id" loading={loading} dataSource={rows} pagination={{ pageSize: 20, showSizeChanger: false }} scroll={{ x: "max-content" }} locale={{ emptyText: "没有符合条件的数据" }}
      columns={[
        { title: "时间", dataIndex: "log_time", render: fmtTime },
        { title: "级别", dataIndex: "level", render: (v: string) => <span className={v === "ERROR" || v === "FATAL" ? "status-abnormal" : undefined}>{v || "—"}</span> },
        { title: "日志类型", dataIndex: "log_type", render: (v: string) => label(LOG_TYPE, v) },
        { title: "主机", dataIndex: "host_name", render: (v: string | null, r) => v ?? r.ci_id ?? "—" },
        { title: "账号", dataIndex: "account", render: (v: string) => v || "—" },
        { title: "动作", dataIndex: "action", render: (v: string) => v || "—" },
        { title: "结果", dataIndex: "result", render: (v: string) => v || "—" },
        { title: "内容", dataIndex: "content", ellipsis: true },
        { title: "操作", key: "op", render: (_, r) => <Button type="link" className="p4-link" onClick={() => void openDetail(r)}>查看详情</Button> },
      ]} />
    {canPlain && <>
      <div className="p4-subtitle">明文查看记录</div>
      <Table<AccessRecord> size="small" rowKey="access_id" dataSource={records} pagination={false} locale={{ emptyText: "暂无记录" }}
        columns={[
          { title: "记录编号", dataIndex: "access_id" },
          { title: "账号", dataIndex: "user_id" },
          { title: "日志编号", dataIndex: "log_id" },
          { title: "查看理由", dataIndex: "reason" },
          { title: "授权时间", dataIndex: "granted_at", render: fmtTime },
          { title: "到期时间", dataIndex: "expire_at", render: fmtTime },
        ]} />
    </>}
    <Drawer title="日志详情" width={640} open={!!detail} onClose={() => setDetail(null)}
      extra={detail && canPlain && !detail.plain ? <Button onClick={() => { setPlainFor(detail.row); setReason(""); }}>查看明文</Button> : null}>
      {detail && <Descriptions column={1} size="small" bordered items={[
        { key: "id", label: "日志编号", children: detail.row.log_id },
        { key: "time", label: "日志时间", children: fmtTime(detail.row.log_time) },
        { key: "level", label: "级别", children: detail.row.level || "—" },
        { key: "type", label: "日志类型", children: label(LOG_TYPE, detail.row.log_type) },
        { key: "host", label: "关联主机", children: detail.row.host_name ?? detail.row.ci_id ?? "—" },
        { key: "account", label: "账号", children: detail.row.account || "—" },
        { key: "mobile", label: "手机号", children: detail.row.mobile || "—" },
        { key: "src", label: "来源地址", children: detail.row.src_ip || "—" },
        { key: "dst", label: "目标地址", children: detail.row.dst_ip || "—" },
        { key: "content", label: "内容", children: detail.row.content },
        { key: "plain", label: "明文授权", children: detail.plain ? "已授权，10 分钟内有效" : "未授权" },
      ]} />}
    </Drawer>
    <Modal title="查看明文" open={!!plainFor} onCancel={() => setPlainFor(null)} onOk={() => void submitPlain()} okText="提交查看" destroyOnHidden>
      <Form layout="vertical">
        <Form.Item label="查看理由" required validateStatus={reason && (reason.trim().length < 5 || reason.trim().length > 200) ? "error" : undefined}
          help={reason && (reason.trim().length < 5 || reason.trim().length > 200) ? "查看理由须为 5–200 字" : undefined}>
          <Input.TextArea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
        </Form.Item>
      </Form>
    </Modal>
  </div>;
}

function ClustersTab() {
  const { state } = useAuth();
  const roles = state.kind === "authenticated" ? state.me.roles : [];
  const canWrite = roles.includes("R6");
  const [rules, setRules] = useState<ClusterRule[]>([]);
  const [result, setResult] = useState<RunResult | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const list = await api.get<{ items: ClusterRule[] }>("/log/cluster-rules", { page: 1, page_size: 50 });
      setRules(list.items);
      const runs = await api.get<{ items: { cluster_run_id: string }[] }>("/log/cluster-runs", { page: 1, page_size: 20 });
      if (runs.items.length) setResult(await api.get<RunResult>("/log/cluster-runs/" + runs.items[0].cluster_run_id));
    } catch (e) { setError(describeError(e)); } finally { setLoading(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (r: ClusterRule) => {
    try {
      const res = await api.post<{ cluster_run_id: string }>("/log/cluster-rules/" + r.cluster_rule_id + "/runs", {});
      setResult(await api.get<RunResult>("/log/cluster-runs/" + res.cluster_run_id));
      message.success("聚类执行完成");
    } catch (e) { message.error(describeError(e)); }
  };
  const save = async () => {
    if (!result) return;
    try { await api.post("/log/cluster-runs/" + result.run.cluster_run_id + "/save", {}); message.success("聚类结果已保存"); setResult(await api.get<RunResult>("/log/cluster-runs/" + result.run.cluster_run_id)); }
    catch (e) { message.error(describeError(e)); }
  };
  const toMonitor = async (g: Group) => {
    try {
      const d = await api.post<{ draft: { condition: { template: string }; window_sec: number } }>("/log/cluster-groups/" + g.group_id + "/to-monitor", {});
      message.success("已生成监控规则草稿：模板匹配 " + d.draft.condition.template + "，窗口 " + d.draft.window_sec + " 秒");
    } catch (e) { message.error(describeError(e)); }
  };
  const create = async () => {
    const v = await form.validateFields();
    try {
      await api.post("/log/cluster-rules", { rule_name: v.rule_name, log_type: v.log_type, algorithm: v.algorithm, similarity: Number(v.similarity), min_samples: 1 });
      message.success("聚类规则已保存"); setCreating(false); form.resetFields(); await load();
    } catch (e) { message.error(describeError(e)); }
  };

  return <div className="wb-surface">
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    <div className="wb-tools">
      <span className="wb-total" style={{ marginLeft: 0 }}>共 {rules.length} 条</span>
      {canWrite && <Button type="primary" style={{ marginLeft: "auto" }} onClick={() => setCreating(true)}>新建聚类规则</Button>}
    </div>
    <Table<ClusterRule> size="middle" rowKey="cluster_rule_id" loading={loading} dataSource={rules} pagination={false} locale={{ emptyText: "没有符合条件的数据" }}
      columns={[
        { title: "规则编号", dataIndex: "cluster_rule_id" },
        { title: "规则名称", dataIndex: "rule_name" },
        { title: "日志类型", dataIndex: "log_type", render: (v: string) => label(LOG_TYPE, v) },
        { title: "聚类算法", dataIndex: "algorithm" },
        { title: "相似度", dataIndex: "similarity", align: "right" },
        { title: "更新时间", dataIndex: "updated_at", render: fmtTime },
        { title: "操作", key: "op", render: (_, r) => canWrite ? <Button type="link" className="p4-link" onClick={() => void run(r)}>执行聚类</Button> : null },
      ]} />
    {result && <div className="p4-section">
      <div className="wb-tools">
        <div className="p4-subtitle" style={{ margin: 0 }}>聚类结果 {result.run.cluster_run_id}{result.run.saved ? "（已保存）" : ""}</div>
        {canWrite && !result.run.saved && <Button onClick={() => void save()}>保存结果</Button>}
      </div>
      <dl className="wb-counts">
        <div><dt>类别数</dt><dd>{result.summary.group_count}</dd></div>
        <div><dt>样本总数</dt><dd>{fmtNum(result.summary.total)}</dd></div>
        <div><dt>零散数</dt><dd>{result.summary.scattered}</dd></div>
        <div><dt>噪声数</dt><dd>{result.summary.noise}</dd></div>
      </dl>
      <Table<Group> size="middle" rowKey="group_id" dataSource={result.groups} pagination={false}
        columns={[
          { title: "模板", dataIndex: "template" },
          { title: "条数", dataIndex: "count", align: "right", render: fmtNum },
          { title: "占比", dataIndex: "ratio", align: "right", render: (v: number) => v + "%" },
          { title: "样例", dataIndex: "sample" },
          { title: "标记", dataIndex: "label", render: (v: string | null) => v ? <span className="status-abnormal">{v}</span> : "—" },
          { title: "操作", key: "op", render: (_, g) => canWrite && g.label === "疑似异常" ? <Button type="link" className="p4-link" onClick={() => void toMonitor(g)}>设为监控规则</Button> : null },
        ]} />
    </div>}
    <Modal title="新建聚类规则" open={creating} onCancel={() => setCreating(false)} onOk={() => void create()} okText="保存规则" destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ log_type: "BASTION", algorithm: "DRAIN", similarity: 0.8 }}>
        <Form.Item name="rule_name" label="规则名称" rules={[{ required: true, message: "规则名称必填" }]}><Input /></Form.Item>
        <Form.Item name="log_type" label="日志类型"><Select options={options(LOG_TYPE)} /></Form.Item>
        <Form.Item name="algorithm" label="聚类算法"><Select options={[{ value: "DRAIN", label: "Drain" }, { value: "KMEANS", label: "K 均值" }, { value: "DBSCAN", label: "DBSCAN" }]} /></Form.Item>
        <Form.Item name="similarity" label="相似度" rules={[{ required: true, message: "相似度必填" }]}><Input type="number" step={0.1} min={0} max={1} /></Form.Item>
      </Form>
    </Modal>
    <Space />
  </div>;
}
