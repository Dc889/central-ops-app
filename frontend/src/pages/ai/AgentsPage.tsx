import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Descriptions, Drawer, Form, Input, Modal, Select, Space, Table, message } from "antd";
import { api, describeError } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import "../logs/p4.css";

type Row = Record<string, any>;
const fmtTime = (v: unknown) => (typeof v === "string" && v ? v.replace("T", " ").slice(0, 19) : "—");
const VSTATUS: Record<string, string> = { DRAFT: "草稿", PUBLISHED: "已发布", OFFLINE: "已下线" };
const TEMPLATE = "manifest.json\nprompt: 根据日志告警、知识片段和只读工具结果给出研判结论。\nmain.py: def run(ctx):\n    return ctx.conclude()";

export default function AgentsPage() {
  const { state } = useAuth();
  const roles = state.kind === "authenticated" ? state.me.roles : [];
  const canWrite = roles.includes("R6");
  const [agents, setAgents] = useState<Row[]>([]);
  const [runs, setRuns] = useState<Row[]>([]);
  const [alerts, setAlerts] = useState<Row[]>([]);
  const [apps, setApps] = useState<Row[]>([]);
  const [models, setModels] = useState<Row[]>([]);
  const [kbs, setKbs] = useState<Row[]>([]);
  const [tools, setTools] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<{ agent: Row | null; version: Row | null } | null>(null);
  const [debugFor, setDebugFor] = useState<{ plugin_key: string; version: Row } | null>(null);
  const [alertId, setAlertId] = useState<string>();
  const [runDetail, setRunDetail] = useState<Row | null>(null);
  const [feedback, setFeedback] = useState("");
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setError("");
    try {
      const [a, r, al, ap, m, k] = await Promise.all([
        api.get<{ items: Row[] }>("/agents", { page: 1, page_size: 100 }), api.get<{ items: Row[] }>("/agent-runs", { page: 1, page_size: 50 }),
        api.get<{ items: Row[] }>("/log/alerts", { page: 1, page_size: 100 }), api.get<{ items: Row[] }>("/apps", { page: 1, page_size: 100 }),
        api.get<{ items: Row[] }>("/llm/models", { page: 1, page_size: 100 }), api.get<{ items: Row[] }>("/kb", { page: 1, page_size: 100 }),
      ]);
      setAgents(a.items); setRuns(r.items); setAlerts(al.items); setApps(ap.items); setModels(m.items.filter((x) => x.model_type === "CHAT")); setKbs(k.items);
      if (canWrite) setTools((await api.get<{ tools: Row[] }>("/agent-templates")).tools);
    } catch (e) { setError(describeError(e)); }
  }, [canWrite]);
  useEffect(() => { void load(); }, [load]);

  const openNew = () => {
    setEditing({ agent: null, version: null });
    form.setFieldsValue({ plugin_name: "高危命令研判", plugin_key: "high-risk-review", source_files: TEMPLATE, app_id: "APP000001", model_id: "llm-private-chat", kb_ids: ["KB000001"], tool_ids: ["log_query", "alert_query"] });
  };
  const openEdit = async (a: Row, v: Row) => {
    try {
      const d = await api.get<Row>("/agents/" + a.plugin_key + "/versions/" + v.plugin_version);
      setEditing({ agent: a, version: d });
      form.setFieldsValue({ ...d, source_files: typeof d.source_files === "string" ? d.source_files : JSON.stringify(d.source_files, null, 2) });
    } catch (e) { message.error(describeError(e)); }
  };
  const save = async () => {
    if (!editing) return;
    const v = await form.validateFields();
    try {
      if (editing.agent && editing.version) {
        await api.put("/agents/" + editing.agent.plugin_key + "/versions/" + editing.version.plugin_version, { row_version: editing.version.row_version, source_files: v.source_files, app_id: v.app_id, model_id: v.model_id, kb_ids: v.kb_ids, tool_ids: v.tool_ids });
      } else {
        await api.post("/agents", { plugin_name: v.plugin_name, plugin_key: v.plugin_key, dev_mode: "TEMPLATE", source_files: v.source_files, plugin_version: "1.0.0", app_id: v.app_id, model_id: v.model_id, kb_ids: v.kb_ids, tool_ids: v.tool_ids });
      }
      message.success("插件草稿已保存"); setEditing(null); await load();
    } catch (e) { message.error(describeError(e)); }
  };
  const publish = async (a: Row, v: Row) => {
    try { await api.post("/agents/" + a.plugin_key + "/versions/" + v.plugin_version + "/publish", { row_version: v.row_version }); message.success("插件版本已发布"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const offline = async (a: Row, v: Row) => {
    try { await api.post("/agents/" + a.plugin_key + "/versions/" + v.plugin_version + "/offline", { row_version: v.row_version }); message.success("插件版本已下线"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const download = async (a: Row, v: Row) => {
    try {
      const d = await api.get<{ filename: string; content_base64: string }>("/agents/" + a.plugin_key + "/versions/" + v.plugin_version + "/download");
      const bin = atob(d.content_base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/zip" }));
      const link = document.createElement("a");
      link.href = url; link.download = d.filename; link.click();
      URL.revokeObjectURL(url);
      message.success("源码包已下载");
    } catch (e) { message.error(describeError(e)); }
  };
  const runDebug = async () => {
    if (!debugFor) return;
    try {
      const r = await api.post<{ run_id: string }>("/agents/" + debugFor.plugin_key + "/versions/" + debugFor.version.plugin_version + "/runs", alertId ? { alert_id: alertId } : { logs: "login failed" });
      setRunDetail(await api.get<Row>("/agent-runs/" + r.run_id));
      setDebugFor(null); await load();
    } catch (e) { message.error(describeError(e)); }
  };
  const submitFeedback = async () => {
    if (!runDetail) return;
    try { await api.post("/agent-runs/" + runDetail.run_id + "/feedback", { adopted: true, note: feedback }); message.success("处置反馈已保存"); setRunDetail(await api.get<Row>("/agent-runs/" + runDetail.run_id)); }
    catch (e) { message.error(describeError(e)); }
  };

  const rows = agents.flatMap((a) => (a.versions || []).map((v: Row) => ({ ...v, plugin_key: a.plugin_key, plugin_name: a.plugin_name, agent: a })));

  return <div className="wb-surface">
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    <div className="wb-tools">
      <span>共 {rows.length} 个版本</span>
      {canWrite && <Button type="primary" style={{ marginLeft: "auto" }} onClick={openNew}>新建插件</Button>}
    </div>
    <Table<Row> size="middle" rowKey={(r) => r.plugin_key + "@" + r.plugin_version} dataSource={rows} pagination={false} scroll={{ x: "max-content" }} locale={{ emptyText: "暂无智能体插件" }}
      columns={[
        { title: "插件标识", dataIndex: "plugin_key" }, { title: "插件名称", dataIndex: "plugin_name" }, { title: "版本", dataIndex: "plugin_version" },
        { title: "调用应用", dataIndex: "app_id", render: (v: string) => apps.find((a) => a.app_id === v)?.app_name ?? v },
        { title: "使用模型", dataIndex: "model_id", render: (v: string) => models.find((m) => m.model_id === v)?.model_name ?? v },
        { title: "状态", dataIndex: "status", render: (v: string) => VSTATUS[v] ?? v },
        { title: "更新时间", dataIndex: "updated_at", render: fmtTime },
        { title: "操作", key: "op", render: (_: unknown, r: Row) => <Space>
          {canWrite && r.status === "DRAFT" && <Button type="link" className="p4-link" onClick={() => void openEdit(r.agent, r)}>编辑草稿</Button>}
          {(canWrite || r.status === "PUBLISHED") && r.status !== "OFFLINE" && <Button type="link" className="p4-link" onClick={() => { setDebugFor({ plugin_key: r.plugin_key, version: r }); setAlertId(alerts[0]?.alert_id); }}>{r.status === "DRAFT" ? "调试运行" : "运行插件"}</Button>}
          {canWrite && r.status === "DRAFT" && <Button type="link" className="p4-link" onClick={() => void publish(r.agent, r)}>发布版本</Button>}
          {canWrite && r.status === "PUBLISHED" && <Button type="link" className="p4-link" onClick={() => void offline(r.agent, r)}>下线版本</Button>}
          {canWrite && <Button type="link" className="p4-link" onClick={() => void download(r.agent, r)}>下载源码包</Button>}
        </Space> },
      ]} />
    <div className="p4-subtitle">运行记录</div>
    <Table<Row> size="small" rowKey="run_id" dataSource={runs} pagination={false} locale={{ emptyText: "暂无运行记录" }} columns={[
      { title: "运行编号", dataIndex: "run_id" }, { title: "插件", dataIndex: "plugin_key" }, { title: "版本", dataIndex: "plugin_version" },
      { title: "方式", dataIndex: "mode", render: (v: string) => v === "DEBUG" ? "调试" : "运行" }, { title: "应用", dataIndex: "app_id" }, { title: "用户", dataIndex: "user_id" },
      { title: "告警", dataIndex: "alert_id", render: (v: string | null) => v ?? "—" }, { title: "状态", dataIndex: "status", render: (v: string) => v === "SUCCESS" ? "成功" : v },
      { title: "时间", dataIndex: "updated_at", render: fmtTime },
      { title: "操作", key: "op", render: (_: unknown, r: Row) => <Button type="link" className="p4-link" onClick={() => { setFeedback(""); api.get<Row>("/agent-runs/" + r.run_id).then(setRunDetail).catch((e) => message.error(describeError(e))); }}>查看运行</Button> }]} />
    <Modal title={editing?.agent ? "编辑插件草稿" : "新建插件"} width={760} open={!!editing} onCancel={() => setEditing(null)} onOk={() => void save()} okText="保存草稿" destroyOnHidden>
      <Form form={form} layout="vertical">
        <div className="p4-split">
          <Form.Item name="plugin_name" label="插件名称" rules={[{ required: true, message: "插件名称必填" }]}><Input disabled={!!editing?.agent} /></Form.Item>
          <Form.Item name="plugin_key" label="插件标识" rules={[{ required: true, message: "插件标识必填" }]}><Input disabled={!!editing?.agent} /></Form.Item>
        </div>
        <div className="p4-split">
          <Form.Item name="app_id" label="调用应用" rules={[{ required: true, message: "调用应用必填" }]}><Select options={apps.map((a) => ({ value: a.app_id, label: a.app_name }))} /></Form.Item>
          <Form.Item name="model_id" label="使用模型" rules={[{ required: true, message: "使用模型必填" }]}><Select options={models.map((m) => ({ value: m.model_id, label: m.model_name }))} /></Form.Item>
        </div>
        <Form.Item name="kb_ids" label="关联知识库"><Select mode="multiple" options={kbs.map((k) => ({ value: k.kb_id, label: k.kb_name }))} /></Form.Item>
        <Form.Item name="tool_ids" label="可调用工具"><Select mode="multiple" options={(tools.length ? tools : [{ tool_id: "log_query", tool_name: "查日志" }]).map((t) => ({ value: t.tool_id, label: t.tool_name }))} /></Form.Item>
        <Form.Item name="source_files" label="插件代码与配置" rules={[{ required: true, message: "插件代码与配置必填" }]}><Input.TextArea rows={7} /></Form.Item>
      </Form>
    </Modal>
    <Modal title={debugFor?.version.status === "DRAFT" ? "调试运行" : "运行插件"} open={!!debugFor} onCancel={() => setDebugFor(null)} onOk={() => void runDebug()} okText="开始运行" destroyOnHidden>
      <Form layout="vertical">
        <Form.Item label="日志告警"><Select allowClear value={alertId} onChange={setAlertId} options={alerts.map((a) => ({ value: a.alert_id, label: a.alert_id + " " + a.title }))} placeholder="选择日志告警" /></Form.Item>
      </Form>
    </Modal>
    <Drawer title={runDetail ? "运行详情 " + runDetail.run_id : ""} width={680} open={!!runDetail} onClose={() => setRunDetail(null)}>
      {runDetail && <>
        <div className="p4-subtitle" style={{ marginTop: 0 }}>执行轨迹</div>
        <ul className="p4-trace">{(runDetail.trace || []).map((t: Row, i: number) => <li key={i}><span>{i + 1}. {t.step}</span><span>{t.status === "SUCCESS" ? "通过" : t.status}</span></li>)}</ul>
        <div className="p4-subtitle">研判结论</div>
        <Descriptions column={1} size="small" bordered items={[
          { key: "risk", label: "风险等级", children: runDetail.conclusion?.risk ?? "—" },
          { key: "sum", label: "结论", children: runDetail.conclusion?.summary ?? "—" },
          { key: "adv", label: "处置建议", children: runDetail.conclusion?.advice ?? "—" },
        ]} />
        <div className="p4-subtitle">运行信息</div>
        <Descriptions column={2} size="small" bordered items={[
          { key: "app", label: "应用", children: runDetail.app_id }, { key: "user", label: "用户", children: runDetail.user_id },
          { key: "alert", label: "告警", children: runDetail.alert_id ?? "—" }, { key: "model", label: "模型", children: runDetail.model_id },
          { key: "ver", label: "插件版本", children: runDetail.plugin_key + " " + runDetail.plugin_version },
          { key: "chunks", label: "知识片段", children: (runDetail.chunk_ids || []).join("、") || "—" },
        ]} />
        {(roles.includes("R4") || roles.includes("R6")) && <div className="p4-section">
          {runDetail.feedback ? <Descriptions column={1} size="small" bordered items={[{ key: "fb", label: "处置反馈", children: (runDetail.feedback.adopted ? "已采纳：" : "未采纳：") + (runDetail.feedback.note || "—") }]} />
            : <Form layout="vertical">
              <Form.Item label="处置记录"><Input.TextArea rows={2} value={feedback} onChange={(e) => setFeedback(e.target.value)} /></Form.Item>
              <Button onClick={() => void submitFeedback()}>采纳结论</Button>
            </Form>}
        </div>}
      </>}
    </Drawer>
  </div>;
}
