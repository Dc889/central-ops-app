import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Descriptions, Drawer, Form, Input, InputNumber, Modal, Popconfirm, Radio, Select, Space, Table, Tabs, message } from "antd";
import { api, describeError } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import { CLEAN_STATUS, ENABLE, FAIL_STATUS, LEVEL, LOG_TYPE, MASK_ALGO, MASK_STATUS, MASK_TIMING, PARSER, TRIGGER, fmtNum, fmtTime, label, options } from "./dict";
import "./p4.css";

type Row = Record<string, any>;
const useRoles = () => { const { state } = useAuth(); return state.kind === "authenticated" ? state.me.roles : []; };

export default function LogsGovernancePage({ tab }: { tab: string }) {
  if (tab === "masking") return <MaskingTab />;
  if (tab === "storage") return <StorageTab />;
  if (tab === "alerts") return <LogAlertsTab />;
  return <CleaningTab />;
}

const BASTION_MAP = [
  { source: "log_time", target: "log_time" }, { source: "level", target: "level", transform: "uppercase" }, { source: "account", target: "account" },
  { source: "src_ip", target: "src_ip" }, { source: "dst_ip", target: "dst_ip" }, { source: "action", target: "action" }, { source: "result", target: "result" },
  { source: "content", target: "content" },
];

// ---------------- 清洗规则 ----------------
function CleaningTab() {
  const canWrite = useRoles().includes("R6");
  const [view, setView] = useState("rules");
  const [rules, setRules] = useState<Row[]>([]);
  const [stats, setStats] = useState<Row | null>(null);
  const [failures, setFailures] = useState<Row[]>([]);
  const [quarantine, setQuarantine] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<Row | null | undefined>(undefined);
  const [detail, setDetail] = useState<Row | null>(null);
  const [trial, setTrial] = useState<{ ok: boolean; fields: Row | null; errors: Row[] } | null>(null);
  const [form] = Form.useForm();
  const parser = Form.useWatch("parser", form);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const [r, s] = await Promise.all([
        api.get<{ items: Row[] }>("/log/clean-rules", { page: 1, page_size: 100 }),
        api.get<Row>("/log/clean-stats"),
      ]);
      setRules(r.items); setStats(s);
      if (canWrite) {
        const [f, qt] = await Promise.all([
          api.get<{ items: Row[] }>("/log/parse-failures", { page: 1, page_size: 100 }),
          api.get<{ items: Row[] }>("/log/quarantine", { page: 1, page_size: 100 }),
        ]);
        setFailures(f.items); setQuarantine(qt.items);
      }
    } catch (e) { setError(describeError(e)); } finally { setLoading(false); }
  }, [canWrite]);
  useEffect(() => { void load(); }, [load]);

  const openEdit = (r: Row | null) => {
    setEditing(r); setTrial(null);
    form.setFieldsValue(r ? { ...r, field_map_text: JSON.stringify(r.field_map), columns_text: (r.columns || []).join(",") } : {
      rule_name: "", log_type: "APP_ACCESS", parser: "JSON", sample: '{"log_time":"2026-12-29T10:00:00+08:00","account":"appuser","src_ip":"10.99.0.41","dst_ip":"10.10.1.2","mobile":"13812345678","action":"query","result":"success","content":"query ok"}',
      field_map_text: JSON.stringify([{ source: "log_time", target: "log_time" }, { source: "account", target: "account" }, { source: "src_ip", target: "src_ip" }, { source: "dst_ip", target: "dst_ip" }, { source: "mobile", target: "mobile" }, { source: "action", target: "action" }, { source: "result", target: "result" }, { source: "content", target: "content" }]),
      order_no: 100,
    });
  };
  const payload = async () => {
    const v = await form.validateFields();
    let field_map: Row[] = [];
    try { field_map = JSON.parse(v.field_map_text); } catch { throw new Error("字段映射须为 JSON 数组"); }
    return { rule_name: v.rule_name, log_type: v.log_type, parser: v.parser, sample: v.sample, delimiter: v.delimiter || undefined,
      columns: v.columns_text ? String(v.columns_text).split(",").map((s: string) => s.trim()) : undefined, pattern: v.pattern || undefined,
      field_map, time_format: "UTC+08:00", order_no: v.order_no ?? 100 };
  };
  const tryParse = async () => {
    try { const b = await payload(); setTrial(await api.post("/log/clean-rules/try-parse", b)); }
    catch (e) { message.error(e instanceof Error && !(e as any).status ? e.message : describeError(e)); }
  };
  const save = async () => {
    try {
      const b = await payload();
      if (editing) await api.put("/log/clean-rules/" + editing.clean_rule_id, { ...b, row_version: editing.row_version });
      else await api.post("/log/clean-rules", b);
      message.success("清洗规则已保存"); setEditing(undefined); await load();
    } catch (e) { message.error(e instanceof Error && !(e as any).status ? e.message : describeError(e)); }
  };
  const toggle = async (r: Row) => {
    try { await api.post("/log/clean-rules/" + r.clean_rule_id + (r.status === "ENABLED" ? "/disable" : "/enable"), { row_version: r.row_version }); message.success(r.status === "ENABLED" ? "清洗规则已停用" : "清洗规则已启用"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const remove = async (r: Row) => {
    try { await api.del("/log/clean-rules/" + r.clean_rule_id); message.success("清洗规则已删除"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const failAct = async (f: Row, action: "reprocess" | "ignore") => {
    try { await api.post("/log/parse-failures/" + f.failure_id + "/" + action, {}); message.success(action === "reprocess" ? "已重新处理" : "已忽略"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const quarantineRetry = async (qt: Row) => {
    try { await api.post("/log/quarantine/" + qt.quarantine_id + "/reprocess", {}); }
    catch (e) { message.error(describeError(e)); }
  };

  return <div className="wb-surface">
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    {stats && <dl className="wb-counts">
      <div><dt>今日处理量</dt><dd>{fmtNum(stats.today_count)}</dd></div>
      <div><dt>解析成功率</dt><dd>{stats.success_rate === null ? "—" : Math.round(stats.success_rate * 1000) / 10 + "%"}</dd></div>
      <div><dt>失败未处理数</dt><dd className={stats.pending_failures ? "status-abnormal" : undefined}>{fmtNum(stats.pending_failures)}</dd></div>
    </dl>}
    <Tabs size="small" activeKey={view} onChange={setView} items={[{ key: "rules", label: "清洗规则" }, ...(canWrite ? [{ key: "failures", label: "失败队列" }, { key: "quarantine", label: "隔离区" }] : [])]} />
    {view === "rules" && <>
      <div className="wb-tools">
        <span>共 {rules.length} 条</span>
        {canWrite && <Button type="primary" style={{ marginLeft: "auto" }} onClick={() => openEdit(null)}>新建清洗规则</Button>}
      </div>
      <Table<Row> size="middle" rowKey="clean_rule_id" loading={loading} dataSource={rules} pagination={false} scroll={{ x: "max-content" }} locale={{ emptyText: "没有符合条件的数据" }}
        columns={[
          { title: "规则编号", dataIndex: "clean_rule_id" },
          { title: "规则名称", dataIndex: "rule_name", render: (v: string, r: Row) => <Button type="link" className="p4-link" onClick={() => setDetail(r)}>{v}</Button> },
          { title: "日志类型", dataIndex: "log_type", render: (v: string) => label(LOG_TYPE, v) },
          { title: "解析引擎", dataIndex: "parser", render: (v: string) => label(PARSER, v) },
          { title: "执行顺序", dataIndex: "order_no", align: "right" },
          { title: "level 映射", key: "level", render: (_: unknown, r: Row) => (r.field_map || []).some((m: Row) => m.source === "level" && m.target === "level") ? "level → level" : "—" },
          { title: "状态", dataIndex: "status", render: (v: string) => label(CLEAN_STATUS, v) },
          { title: "更新时间", dataIndex: "updated_at", render: fmtTime },
          { title: "操作", key: "op", render: (_: unknown, r: Row) => canWrite ? <Space>
            <Button type="link" className="p4-link" onClick={() => openEdit(r)}>编辑规则</Button>
            <Button type="link" className="p4-link" onClick={() => void toggle(r)}>{r.status === "ENABLED" ? "停用规则" : "启用规则"}</Button>
            {r.status !== "ENABLED" && <Popconfirm title="删除该清洗规则？" onConfirm={() => void remove(r)}><Button type="link" className="p4-link" danger>删除规则</Button></Popconfirm>}
          </Space> : null },
        ]} />
    </>}
    {view === "failures" && <Table<Row> size="middle" rowKey="failure_id" dataSource={failures} pagination={false} scroll={{ x: "max-content" }} locale={{ emptyText: "失败队列为空" }}
      columns={[
        { title: "记录编号", dataIndex: "failure_id" },
        { title: "日志类型", dataIndex: "log_type", render: (v: string) => label(LOG_TYPE, v) },
        { title: "来源地址", dataIndex: "source_addr" },
        { title: "原因", dataIndex: "reason", render: (v: string) => <span className="status-abnormal">{v}</span> },
        { title: "已脱敏内容", dataIndex: "masked_content", ellipsis: true },
        { title: "状态", dataIndex: "status", render: (v: string) => label(FAIL_STATUS, v) },
        { title: "操作", key: "op", render: (_: unknown, f: Row) => f.status === "PENDING" ? <Space>
          <Button type="link" className="p4-link" onClick={() => void failAct(f, "reprocess")}>重新处理</Button>
          <Button type="link" className="p4-link" onClick={() => void failAct(f, "ignore")}>忽略记录</Button>
        </Space> : null },
      ]} />}
    {view === "quarantine" && <Table<Row> size="middle" rowKey="quarantine_id" dataSource={quarantine} pagination={false} locale={{ emptyText: "隔离区为空" }}
      columns={[
        { title: "记录编号", dataIndex: "quarantine_id" },
        { title: "日志类型", dataIndex: "log_type", render: (v: string) => label(LOG_TYPE, v) },
        { title: "来源地址", dataIndex: "source_addr" },
        { title: "字节数", dataIndex: "size_bytes", align: "right" },
        { title: "原因", dataIndex: "reason" },
        { title: "创建时间", dataIndex: "created_at", render: fmtTime },
        { title: "操作", key: "op", render: (_: unknown, qt: Row) => <Button type="link" className="p4-link" onClick={() => void quarantineRetry(qt)}>重新处理</Button> },
      ]} />}
    <Drawer title="清洗规则详情" width={680} open={!!detail} onClose={() => setDetail(null)}>
      {detail && <>
        <Descriptions column={2} size="small" bordered items={[
          { key: "id", label: "规则编号", children: detail.clean_rule_id },
          { key: "name", label: "规则名称", children: detail.rule_name },
          { key: "type", label: "日志类型", children: label(LOG_TYPE, detail.log_type) },
          { key: "parser", label: "解析引擎", children: label(PARSER, detail.parser) },
          { key: "status", label: "状态", children: label(CLEAN_STATUS, detail.status) },
          { key: "order", label: "执行顺序", children: detail.order_no },
        ]} />
        <div className="p4-subtitle">样例日志</div>
        <pre className="p4-pre">{detail.sample}</pre>
        <div className="p4-subtitle">字段映射</div>
        <Table<Row> size="small" rowKey={(m) => m.source + m.target} dataSource={detail.field_map || []} pagination={false}
          columns={[{ title: "来源键", dataIndex: "source" }, { title: "目标字段", dataIndex: "target" }, { title: "处理", dataIndex: "transform", render: (v: string, m: Row) => m.source === "level" ? "原样映射后转大写，缺失留空" : v ?? "原样" }]} />
      </>}
    </Drawer>
    <Modal title={editing ? "编辑清洗规则" : "新建清洗规则"} width={860} open={editing !== undefined} onCancel={() => setEditing(undefined)}
      footer={[<Button key="try" onClick={() => void tryParse()}>试解析</Button>, <Button key="cancel" onClick={() => setEditing(undefined)}>取消</Button>, <Button key="ok" type="primary" onClick={() => void save()}>保存规则</Button>]} destroyOnHidden>
      <Form form={form} layout="vertical">
        <div className="p4-split">
          <div>
            <Form.Item name="rule_name" label="规则名称" rules={[{ required: true, message: "规则名称必填" }]}><Input /></Form.Item>
            <Form.Item name="log_type" label="日志类型" rules={[{ required: true }]}><Select options={options(LOG_TYPE)} onChange={(v) => { if (v === "BASTION" && !editing) form.setFieldValue("field_map_text", JSON.stringify(BASTION_MAP)); }} /></Form.Item>
            <Form.Item name="parser" label="解析引擎" rules={[{ required: true }]}><Radio.Group options={options(PARSER)} /></Form.Item>
            {parser === "DELIMITER" && <>
              <Form.Item name="delimiter" label="分隔符" rules={[{ required: true, message: "分隔符必填" }]}><Input /></Form.Item>
              <Form.Item name="columns_text" label="列名（逗号分隔）" rules={[{ required: true, message: "列名必填" }]}><Input /></Form.Item>
            </>}
            {parser === "REGEX" && <Form.Item name="pattern" label="正则表达式" rules={[{ required: true, message: "正则表达式必填" }]}><Input.TextArea rows={2} /></Form.Item>}
            <Form.Item name="sample" label="样例日志" rules={[{ required: true, message: "样例日志必填" }]}><Input.TextArea rows={5} /></Form.Item>
          </div>
          <div>
            <Form.Item name="field_map_text" label="字段映射（JSON）" rules={[{ required: true, message: "字段映射必填" }]}><Input.TextArea rows={8} /></Form.Item>
            <Form.Item name="order_no" label="执行顺序"><InputNumber min={1} max={999} /></Form.Item>
            <div className="p4-subtitle">试解析结果</div>
            {trial ? (trial.ok ? <pre className="p4-pre">{JSON.stringify(trial.fields, null, 2)}</pre> : <Alert type="error" showIcon message={trial.errors.map((e) => e.msg).join("；")} />) : <pre className="p4-pre">尚未试解析</pre>}
          </div>
        </div>
      </Form>
    </Modal>
  </div>;
}

// ---------------- 脱敏规则 ----------------
function MaskingTab() {
  const canWrite = useRoles().includes("R6");
  const [rules, setRules] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Row | null | undefined>(undefined);
  const [preview, setPreview] = useState<Row | null>(null);
  const [form] = Form.useForm();
  const algorithm = Form.useWatch("algorithm", form);

  const load = useCallback(async () => {
    setError("");
    try { setRules((await api.get<{ items: Row[] }>("/log/mask-rules", { page: 1, page_size: 100 })).items); }
    catch (e) { setError(describeError(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const openEdit = (r: Row | null) => {
    setEditing(r); setPreview(null);
    form.setFieldsValue(r ? { ...r, keep_prefix: r.algo_params?.keep_prefix ?? 3, keep_suffix: r.algo_params?.keep_suffix ?? 4, fixed: r.algo_params?.value ?? "X" }
      : { mask_name: "", log_type: ["APP_ACCESS"], mask_mode: "FIELD", mask_field: "mobile", algorithm: "MASK", keep_prefix: 3, keep_suffix: 4, fixed: "X", timing: "INGEST", status: "ACTIVE", priority: 10 });
  };
  const build = async () => {
    const v = await form.validateFields();
    const algo_params = v.algorithm === "REPLACE" ? { value: v.fixed } : v.algorithm === "MASK" ? { keep_prefix: v.keep_prefix, keep_suffix: v.keep_suffix } : {};
    return { mask_name: v.mask_name, log_type: v.log_type, mask_mode: v.mask_mode, mask_field: v.mask_field, algorithm: v.algorithm, algo_params, timing: v.timing, status: v.status, priority: v.priority };
  };
  const doPreview = async () => {
    try { const b = await build(); setPreview(await api.post("/log/mask-rules/preview", { rule: b, sample: { mobile: "13812345678", account: "appuser" } })); }
    catch (e) { message.error(describeError(e)); }
  };
  const save = async () => {
    try {
      const b = await build();
      if (editing) await api.put("/log/mask-rules/" + editing.mask_no, { ...b, row_version: editing.row_version });
      else await api.post("/log/mask-rules", b);
      message.success("脱敏规则已保存"); setEditing(undefined); await load();
    } catch (e) { message.error(describeError(e)); }
  };
  const toggle = async (r: Row) => {
    try { await api.post("/log/mask-rules/" + r.mask_no + (r.status === "ACTIVE" ? "/disable" : "/enable"), {}); message.success(r.status === "ACTIVE" ? "脱敏规则已停用" : "脱敏规则已生效"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };

  return <div className="wb-surface">
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    <div className="wb-tools">
      <span>共 {rules.length} 条</span>
      {canWrite && <Button type="primary" style={{ marginLeft: "auto" }} onClick={() => openEdit(null)}>新建脱敏规则</Button>}
    </div>
    <Table<Row> size="middle" rowKey="mask_no" dataSource={rules} pagination={false} scroll={{ x: "max-content" }} locale={{ emptyText: "没有符合条件的数据" }}
      columns={[
        { title: "规则编号", dataIndex: "mask_no" },
        { title: "规则名称", dataIndex: "mask_name" },
        { title: "日志类型", dataIndex: "log_type", render: (v: string[]) => (v || []).map((x) => label(LOG_TYPE, x)).join("、") },
        { title: "脱敏字段", dataIndex: "mask_field", render: (v: string | null) => v ?? "全文识别" },
        { title: "脱敏算法", dataIndex: "algorithm", render: (v: string) => label(MASK_ALGO, v) },
        { title: "生效时机", dataIndex: "timing", render: (v: string) => label(MASK_TIMING, v) },
        { title: "优先级", dataIndex: "priority", align: "right" },
        { title: "规则版本", dataIndex: "mask_version", align: "right" },
        { title: "状态", dataIndex: "status", render: (v: string) => label(MASK_STATUS, v) },
        { title: "操作", key: "op", render: (_: unknown, r: Row) => canWrite ? <Space>
          <Button type="link" className="p4-link" onClick={() => openEdit(r)}>修改规则</Button>
          <Button type="link" className="p4-link" onClick={() => void toggle(r)}>{r.status === "ACTIVE" ? "停用规则" : "生效规则"}</Button>
        </Space> : null },
      ]} />
    <Modal title={editing ? "修改脱敏规则" : "新建脱敏规则"} open={editing !== undefined} onCancel={() => setEditing(undefined)}
      footer={[<Button key="p" onClick={() => void doPreview()}>预览效果</Button>, <Button key="c" onClick={() => setEditing(undefined)}>取消</Button>, <Button key="s" type="primary" onClick={() => void save()}>保存规则</Button>]} destroyOnHidden>
      <Form form={form} layout="vertical">
        <Form.Item name="mask_name" label="规则名称" rules={[{ required: true, message: "规则名称必填" }]}><Input /></Form.Item>
        <Form.Item name="log_type" label="日志类型" rules={[{ required: true, message: "日志类型必填" }]}><Select mode="multiple" options={options(LOG_TYPE)} /></Form.Item>
        <Form.Item name="mask_mode" label="脱敏方式"><Radio.Group options={[{ value: "FIELD", label: "指定字段" }, { value: "FULLTEXT", label: "全文识别" }]} /></Form.Item>
        <Form.Item name="mask_field" label="脱敏字段"><Select options={[{ value: "mobile", label: "手机号（mobile）" }, { value: "account", label: "账号（account）" }]} /></Form.Item>
        <Form.Item name="algorithm" label="脱敏算法"><Select options={options(MASK_ALGO)} /></Form.Item>
        {algorithm === "MASK" && <Space>
          <Form.Item name="keep_prefix" label="保留前几位"><InputNumber min={0} max={64} /></Form.Item>
          <Form.Item name="keep_suffix" label="保留后几位"><InputNumber min={0} max={64} /></Form.Item>
        </Space>}
        {algorithm === "REPLACE" && <Form.Item name="fixed" label="固定值"><Input maxLength={32} /></Form.Item>}
        <Form.Item name="timing" label="生效时机"><Radio.Group options={options(MASK_TIMING)} /></Form.Item>
        <Form.Item name="status" label="生效状态"><Radio.Group options={options(MASK_STATUS)} /></Form.Item>
        <Form.Item name="priority" label="优先级"><InputNumber min={1} max={999} /></Form.Item>
        {preview && <Descriptions column={2} size="small" bordered items={[
          { key: "b", label: "处理前", children: String(preview.before?.mobile ?? preview.before?.value ?? "") },
          { key: "a", label: "处理后", children: String(preview.after?.mobile ?? preview.after?.value ?? "") },
        ]} />}
      </Form>
    </Modal>
  </div>;
}

// ---------------- 存储配置 ----------------
function StorageTab() {
  const canWrite = useRoles().includes("R6");
  const [overview, setOverview] = useState<Row | null>(null);
  const [clusters, setClusters] = useState<Row[]>([]);
  const [routes, setRoutes] = useState<Row[]>([]);
  const [tiers, setTiers] = useState<Row[]>([]);
  const [archives, setArchives] = useState<Row[]>([]);
  const [fails, setFails] = useState<Row[]>([]);
  const [jobs, setJobs] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setError("");
    try {
      const [o, c, r, t, a, j] = await Promise.all([
        api.get<Row>("/log/storage/overview"), api.get<{ items: Row[] }>("/log/clusters", { page: 1, page_size: 100 }),
        api.get<{ items: Row[] }>("/log/routes", { page: 1, page_size: 100 }), api.get<{ items: Row[] }>("/log/tier-rules", { page: 1, page_size: 100 }),
        api.get<{ items: Row[] }>("/log/archive-rules", { page: 1, page_size: 100 }), api.get<{ items: Row[] }>("/log/storage-jobs", { page: 1, page_size: 20 }),
      ]);
      setOverview(o); setClusters(c.items); setRoutes(r.items); setTiers(t.items); setArchives(a.items); setJobs(j.items);
      if (canWrite) setFails((await api.get<{ items: Row[] }>("/log/store-failures", { page: 1, page_size: 100 })).items);
    } catch (e) { setError(describeError(e)); }
  }, [canWrite]);
  useEffect(() => { void load(); }, [load]);

  const test = async (c: Row) => {
    try { const r = await api.post<{ status: string; latency_ms: number }>("/log/clusters/test", { endpoint: c.endpoint }); message.success("连接状态：" + label(ENABLE, r.status) + "，耗时 " + r.latency_ms + " 毫秒"); }
    catch (e) { message.error(describeError(e)); }
  };
  const setDefault = async (c: Row) => {
    try { await api.post("/log/clusters/" + c.cluster_id + "/set-default", {}); message.success("已设为默认集群"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const runJob = async (job_type: string) => {
    try { await api.post("/log/storage-jobs", { job_type }); message.success("执行完成"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const retry = async (f: Row, action: "retry" | "ignore") => {
    try { await api.post("/log/store-failures/" + f.store_fail_id + "/" + action, {}); message.success(action === "retry" ? "已重新写入" : "已忽略"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const addCluster = async () => {
    const v = await form.validateFields();
    try { await api.post("/log/clusters", { cluster_name: v.cluster_name, endpoint: v.endpoint, scope: "PUBLIC" }); message.success("存储集群已接入"); setAdding(false); form.resetFields(); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const TIER: Record<string, string> = { HOT: "热", WARM: "温", COLD: "冷", ARCHIVE: "归档" };

  return <div className="wb-surface">
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    {overview && <dl className="wb-counts">{(overview.tiers || []).map((t: Row) => <div key={t.tier}><dt>{TIER[t.tier] ?? t.tier}数据条数</dt><dd>{fmtNum(t.count)}</dd></div>)}</dl>}
    <div className="wb-tools">
      <div className="p4-subtitle" style={{ margin: 0 }}>存储集群</div>
      {canWrite && <Button type="primary" style={{ marginLeft: "auto" }} onClick={() => setAdding(true)}>接入集群</Button>}
    </div>
    <Table<Row> size="middle" rowKey="cluster_id" dataSource={clusters} pagination={false}
      columns={[
        { title: "集群编号", dataIndex: "cluster_id" }, { title: "集群名称", dataIndex: "cluster_name" }, { title: "连接地址", dataIndex: "endpoint" },
        { title: "默认集群", dataIndex: "is_default", render: (v: boolean) => v ? "是" : "否" },
        { title: "连接状态", dataIndex: "status", render: (v: string) => label(ENABLE, v) },
        { title: "操作", key: "op", render: (_: unknown, c: Row) => canWrite ? <Space>
          <Button type="link" className="p4-link" onClick={() => void test(c)}>测试连接</Button>
          {!c.is_default && <Button type="link" className="p4-link" onClick={() => void setDefault(c)}>设为默认</Button>}
        </Space> : null },
      ]} />
    <div className="p4-subtitle">存储路由</div>
    <Table<Row> size="small" rowKey="route_id" dataSource={routes} pagination={false} columns={[
      { title: "路由编号", dataIndex: "route_id" }, { title: "路由名称", dataIndex: "route_name" }, { title: "日志类型", dataIndex: "log_type", render: (v: string) => label(LOG_TYPE, v) },
      { title: "目标集群", dataIndex: "cluster_id" }, { title: "状态", dataIndex: "status", render: (v: string) => label(ENABLE, v) }]} />
    <div className="wb-tools" style={{ marginTop: 16 }}>
      <div className="p4-subtitle" style={{ margin: 0 }}>冷热分层与归档</div>
      {canWrite && <Space style={{ marginLeft: "auto" }}><Button onClick={() => void runJob("TIER")}>执行分层</Button><Button onClick={() => void runJob("ARCHIVE")}>执行归档</Button></Space>}
    </div>
    <Table<Row> size="small" rowKey={(r) => r.tier_no ?? r.archive_no} pagination={false}
      dataSource={[...tiers.map((t) => ({ ...t, kind: "冷热分层", rule: "热 " + t.hot_days + " 天、温 " + t.warm_days + " 天、冷 " + t.cold_days + " 天" })), ...archives.map((a) => ({ ...a, kind: "归档", rule: "满 " + a.archive_after_days + " 天归档，保留 " + a.retain_days + " 天" }))]}
      columns={[{ title: "类型", dataIndex: "kind" }, { title: "规则名称", dataIndex: "rule_name" }, { title: "策略", dataIndex: "rule" }, { title: "状态", dataIndex: "status", render: (v: string) => label(ENABLE, v) }]} />
    <div className="p4-subtitle">执行记录</div>
    <Table<Row> size="small" rowKey="job_id" dataSource={jobs} pagination={false} locale={{ emptyText: "暂无执行记录" }} columns={[
      { title: "任务编号", dataIndex: "job_id" }, { title: "任务类型", dataIndex: "job_type", render: (v: string) => v === "ARCHIVE" ? "归档" : "分层" },
      { title: "处理条数", dataIndex: "processed", align: "right" }, { title: "耗时（毫秒）", dataIndex: "duration_ms", align: "right" }, { title: "结果", dataIndex: "result", render: (v: string) => v === "SUCCESS" ? "成功" : v },
      { title: "执行时间", dataIndex: "created_at", render: fmtTime }]} />
    {canWrite && <>
      <div className="p4-subtitle">存储失败</div>
      <Table<Row> size="small" rowKey="store_fail_id" dataSource={fails} pagination={false} locale={{ emptyText: "暂无存储失败记录" }} columns={[
        { title: "记录编号", dataIndex: "store_fail_id" }, { title: "日志编号", dataIndex: "log_id" }, { title: "日志类型", dataIndex: "log_type", render: (v: string) => label(LOG_TYPE, v) },
        { title: "原因", dataIndex: "reason" }, { title: "状态", dataIndex: "status", render: (v: string) => label(FAIL_STATUS, v) },
        { title: "操作", key: "op", render: (_: unknown, f: Row) => f.status === "PENDING" ? <Space>
          <Button type="link" className="p4-link" onClick={() => void retry(f, "retry")}>重试写入</Button>
          <Button type="link" className="p4-link" onClick={() => void retry(f, "ignore")}>忽略记录</Button>
        </Space> : null }]} />
    </>}
    <Modal title="接入集群" open={adding} onCancel={() => setAdding(false)} onOk={() => void addCluster()} okText="保存集群" destroyOnHidden>
      <Form form={form} layout="vertical">
        <Form.Item name="cluster_name" label="集群名称" rules={[{ required: true, message: "集群名称必填" }]}><Input /></Form.Item>
        <Form.Item name="endpoint" label="连接地址" rules={[{ required: true, message: "连接地址必填" }]}><Input placeholder="http://log-store-03:9200" /></Form.Item>
      </Form>
    </Modal>
  </div>;
}

// ---------------- 日志告警 ----------------
function LogAlertsTab() {
  const canWrite = useRoles().includes("R6");
  const [rules, setRules] = useState<Row[]>([]);
  const [alerts, setAlerts] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [related, setRelated] = useState<{ alert: Row; rows: Row[] } | null>(null);
  const [form] = Form.useForm();
  const mode = Form.useWatch("trigger_mode", form);

  const load = useCallback(async () => {
    setError("");
    try {
      const [r, a] = await Promise.all([api.get<{ items: Row[] }>("/log/monitor-rules", { page: 1, page_size: 100 }), api.get<{ items: Row[] }>("/log/alerts", { page: 1, page_size: 100 })]);
      setRules(r.items); setAlerts(a.items);
    } catch (e) { setError(describeError(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const toggle = async (r: Row) => {
    try { await api.post("/log/monitor-rules/" + r.mon_no + (r.status === "ENABLED" ? "/disable" : "/enable"), {}); message.success(r.status === "ENABLED" ? "日志告警规则已停用" : "日志告警规则已启用"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const create = async () => {
    const v = await form.validateFields();
    const body: Row = { mon_name: v.mon_name, log_type: v.log_type, trigger_mode: v.trigger_mode, level: v.level, status: "ENABLED" };
    if (v.trigger_mode === "KEYWORD") body.condition = { keyword: v.keyword };
    else Object.assign(body, { condition: { field: "result", value: "failed" }, aggregate: "COUNT", operator: v.operator, threshold: Number(v.threshold), window_sec: Number(v.window_sec), group_by: v.group_by ? [v.group_by] : [] });
    try { await api.post("/log/monitor-rules", body); message.success("日志告警规则已保存并启用"); setCreating(false); form.resetFields(); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const openRelated = async (a: Row) => {
    try { const r = await api.get<{ rows: Row[] }>("/alerts/" + a.alert_id + "/logs"); setRelated({ alert: a, rows: r.rows }); }
    catch (e) { message.error(describeError(e)); }
  };

  return <div className="wb-surface">
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    <div className="wb-tools">
      <span>共 {rules.length} 条</span>
      {canWrite && <Button type="primary" style={{ marginLeft: "auto" }} onClick={() => setCreating(true)}>新建告警规则</Button>}
    </div>
    <Table<Row> size="middle" rowKey="mon_no" dataSource={rules} pagination={false} scroll={{ x: "max-content" }} locale={{ emptyText: "没有符合条件的数据" }}
      columns={[
        { title: "规则编号", dataIndex: "mon_no" }, { title: "规则名称", dataIndex: "mon_name" }, { title: "日志类型", dataIndex: "log_type", render: (v: string) => label(LOG_TYPE, v) },
        { title: "触发方式", dataIndex: "trigger_mode", render: (v: string) => label(TRIGGER, v) },
        { title: "条件", key: "cond", render: (_: unknown, r: Row) => r.trigger_mode === "KEYWORD" ? "包含“" + (r.condition?.keyword ?? "") + "”" : "COUNT " + r.operator + " " + r.threshold + "，窗口 " + r.window_sec + " 秒" + ((r.group_by || []).length ? "，按 " + r.group_by.join("、") + " 分组" : "") },
        { title: "告警级别", dataIndex: "level", render: (v: string) => label(LEVEL, v) },
        { title: "24 小时命中", dataIndex: "hits_24h", align: "right" },
        { title: "状态", dataIndex: "status", render: (v: string) => label(ENABLE, v) },
        { title: "操作", key: "op", render: (_: unknown, r: Row) => canWrite ? <Button type="link" className="p4-link" onClick={() => void toggle(r)}>{r.status === "ENABLED" ? "停用规则" : "启用规则"}</Button> : null },
      ]} />
    <div className="p4-subtitle">日志告警</div>
    <Table<Row> size="middle" rowKey="alert_id" dataSource={alerts} pagination={false} scroll={{ x: "max-content" }} locale={{ emptyText: "暂无日志告警" }}
      columns={[
        { title: "告警编号", dataIndex: "alert_id" }, { title: "标题", dataIndex: "title" }, { title: "命中规则", dataIndex: "rule_name" },
        { title: "级别", dataIndex: "level", render: (v: string) => label(LEVEL, v) },
        { title: "关联主机", dataIndex: "host_name", render: (v: string | null, a: Row) => v ?? a.ci_id ?? "—" },
        { title: "责任人", dataIndex: "owner_name", render: (v: string | null) => v ?? "—" },
        { title: "发生时间", dataIndex: "occurred_at", render: fmtTime },
        { title: "操作", key: "op", render: (_: unknown, a: Row) => <Button type="link" className="p4-link" onClick={() => void openRelated(a)}>查看相关日志</Button> },
      ]} />
    <Drawer title={related ? "告警相关日志 " + related.alert.alert_id : ""} width={720} open={!!related} onClose={() => setRelated(null)}>
      {related && <Table<Row> size="small" rowKey="log_id" dataSource={related.rows} pagination={false} columns={[
        { title: "时间", dataIndex: "log_time", render: fmtTime }, { title: "级别", dataIndex: "level" }, { title: "账号", dataIndex: "account" }, { title: "内容", dataIndex: "content", ellipsis: true }]} />}
    </Drawer>
    <Modal title="新建告警规则" open={creating} onCancel={() => setCreating(false)} onOk={() => void create()} okText="保存规则" destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ log_type: "BASTION", trigger_mode: "KEYWORD", level: "MAJOR", operator: ">=", threshold: 5, window_sec: 300, group_by: "account" }}>
        <Form.Item name="mon_name" label="规则名称" rules={[{ required: true, message: "规则名称必填" }]}><Input /></Form.Item>
        <Form.Item name="log_type" label="日志类型"><Select options={options(LOG_TYPE)} /></Form.Item>
        <Form.Item name="trigger_mode" label="触发方式"><Radio.Group options={options(TRIGGER)} /></Form.Item>
        {mode === "KEYWORD" && <Form.Item name="keyword" label="关键字" rules={[{ required: true, message: "关键字必填" }]}><Input /></Form.Item>}
        {mode === "METRIC" && <Space>
          <Form.Item name="operator" label="比较运算"><Select style={{ width: 90 }} options={[">", ">=", "<", "<=", "="].map((v) => ({ value: v, label: v }))} /></Form.Item>
          <Form.Item name="threshold" label="阈值"><InputNumber min={0} /></Form.Item>
          <Form.Item name="window_sec" label="窗口（秒）"><InputNumber min={60} max={86400} /></Form.Item>
          <Form.Item name="group_by" label="分组字段"><Select allowClear style={{ width: 120 }} options={[{ value: "account", label: "账号" }, { value: "src_ip", label: "来源地址" }]} /></Form.Item>
        </Space>}
        <Form.Item name="level" label="告警级别"><Select options={["CRITICAL", "MAJOR", "MINOR", "INFO"].map((v) => ({ value: v, label: label(LEVEL, v) }))} /></Form.Item>
      </Form>
    </Modal>
  </div>;
}
