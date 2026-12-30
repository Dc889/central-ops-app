import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Checkbox, Form, Input, InputNumber, Modal, Radio, Select, Space, Table, message } from "antd";
import { api, describeError } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import "../logs/p4.css";

type Row = Record<string, any>;
const useRoles = () => { const { state } = useAuth(); return state.kind === "authenticated" ? state.me.roles : []; };
const fmtTime = (v: unknown) => (typeof v === "string" && v ? v.replace("T", " ").slice(0, 19) : "—");
const DEPLOY: Record<string, string> = { HOSTED: "托管服务", PRIVATE: "私有化部署" };
const MTYPE: Record<string, string> = { CHAT: "对话", EMBED: "向量化", RERANK: "重排序" };
const MSTATUS: Record<string, string> = { AVAILABLE: "可用", UNAVAILABLE: "不可用", DISABLED: "已停用" };
const DLEVEL: Record<string, string> = { PUBLIC: "公开", MASKED: "已脱敏", INTERNAL: "内部" };
const SUBJECT: Record<string, string> = { APP: "App", APP_USER: "App+User" };
const GSTATUS: Record<string, string> = { ACTIVE: "生效", REVOKED: "已撤销", EXPIRED: "已过期" };
const DIM: Record<string, string> = { RPS: "RPS", TXN_TPS: "事务 TPS", TOKEN_RATE: "token/s", TPM: "TPM" };

export default function ModelsPage({ tab }: { tab: string }) {
  if (tab === "grants") return <GrantsTab />;
  if (tab === "limits") return <LimitsTab />;
  return <AccessTab />;
}

function AccessTab() {
  const canWrite = useRoles().includes("R6");
  const [rows, setRows] = useState<Row[]>([]);
  const [keyword, setKeyword] = useState("");
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [trial, setTrial] = useState<Row | null>(null);
  const [trialResult, setTrialResult] = useState("");
  const [apps, setApps] = useState<Row[]>([]);
  const [form] = Form.useForm();
  const [tform] = Form.useForm();
  const deploy = Form.useWatch("deploy_mode", form);

  const load = useCallback(async () => {
    setError("");
    try {
      const [m, a] = await Promise.all([api.get<{ items: Row[] }>("/llm/models", { page: 1, page_size: 100, keyword: keyword || undefined }), api.get<{ items: Row[] }>("/apps", { page: 1, page_size: 100 })]);
      setRows(m.items); setApps(a.items);
    } catch (e) { setError(describeError(e)); }
  }, [keyword]);
  useEffect(() => { void load(); }, [load]);

  const probe = async (r: Row) => {
    try { const p = await api.post<{ status: string; latency_ms: number }>("/llm/models/" + r.model_id + "/probe", {}); message.success("连通探测完成，状态：" + (MSTATUS[p.status] ?? p.status)); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const toggle = async (r: Row) => {
    try { await api.post("/llm/models/" + r.model_id + (r.status === "DISABLED" ? "/enable" : "/disable"), {}); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const create = async () => {
    const v = await form.validateFields();
    try {
      await api.post("/llm/models", { model_id: v.model_id, model_name: v.model_name, deploy_mode: v.deploy_mode, model_type: v.model_type, adapter: v.adapter,
        adapter_params: { base_url: v.base_url, timeout_sec: 60 }, space_scope: ["SPACE-001"], user_scope: { mode: "ALL", user_ids: [], group_ids: [] },
        max_data_level: v.deploy_mode === "HOSTED" ? "MASKED" : v.max_data_level, meter_mode: v.meter_mode, meter_ref: v.meter_mode === "EXACT" ? { kind: "TOKENIZER" } : undefined });
      message.success("模型接入配置已保存，请执行连通探测"); setAdding(false); form.resetFields(); await load();
    } catch (e) { message.error(describeError(e)); }
  };
  const runTrial = async () => {
    if (!trial) return;
    const v = await tform.validateFields();
    try {
      const r = await api.post<{ output: string; usage: Row }>("/llm/models/" + trial.model_id + "/trial", { app_id: v.app_id, input: v.input, declared_safe: !!v.declared_safe });
      setTrialResult(r.output + "（输入 " + r.usage.prompt_tokens + " 词元，输出 " + r.usage.completion_tokens + " 词元）");
    } catch (e) { setTrialResult(""); message.error(describeError(e)); }
  };

  return <div className="wb-surface">
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    <div className="wb-tools">
      <Input.Search allowClear aria-label="关键字" placeholder="搜索模型名称" onSearch={(v) => setKeyword(v.trim())} />
      <span className="wb-total">共 {rows.length} 条</span>
      {canWrite && <Button type="primary" onClick={() => setAdding(true)}>接入模型</Button>}
    </div>
    <Table<Row> size="middle" rowKey="model_id" dataSource={rows} pagination={false} scroll={{ x: "max-content" }} locale={{ emptyText: "没有符合条件的数据" }}
      columns={[
        { title: "模型 ID", dataIndex: "model_id" }, { title: "模型名称", dataIndex: "model_name" },
        { title: "集成方式", dataIndex: "deploy_mode", render: (v: string) => DEPLOY[v] ?? v },
        { title: "类型", dataIndex: "model_type", render: (v: string) => MTYPE[v] ?? v },
        { title: "适配器", dataIndex: "adapter" },
        { title: "可处理数据级别", dataIndex: "max_data_level", render: (v: string) => DLEVEL[v] ?? v },
        { title: "计量能力", dataIndex: "meter_mode" },
        { title: "今日调用", dataIndex: "today_calls", align: "right" },
        { title: "状态", dataIndex: "status", render: (v: string) => <span className={v === "UNAVAILABLE" ? "status-abnormal" : undefined}>{MSTATUS[v] ?? v}</span> },
        { title: "操作", key: "op", render: (_: unknown, r: Row) => canWrite ? <Space>
          <Button type="link" className="p4-link" onClick={() => void probe(r)}>连通探测</Button>
          <Button type="link" className="p4-link" onClick={() => { setTrial(r); setTrialResult(""); }}>试调用</Button>
          <Button type="link" className="p4-link" onClick={() => void toggle(r)}>{r.status === "DISABLED" ? "启用模型" : "停用模型"}</Button>
        </Space> : null },
      ]} />
    <Modal title="接入模型" open={adding} onCancel={() => setAdding(false)} onOk={() => void create()} okText="保存模型" destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ deploy_mode: "PRIVATE", model_type: "CHAT", adapter: "OPENAI_COMPAT", max_data_level: "INTERNAL", meter_mode: "EXACT" }}>
        <Form.Item name="model_id" label="模型 ID" rules={[{ required: true, message: "模型 ID 必填" }, { pattern: /^[A-Za-z0-9._-]+$/, message: "只能包含字母、数字及 - _ ." }]}><Input /></Form.Item>
        <Form.Item name="model_name" label="模型名称" rules={[{ required: true, message: "模型名称必填" }]}><Input /></Form.Item>
        <Form.Item name="deploy_mode" label="集成方式"><Radio.Group options={Object.entries(DEPLOY).map(([value, l]) => ({ value, label: l }))} /></Form.Item>
        <Form.Item name="model_type" label="类型"><Select options={Object.entries(MTYPE).map(([value, l]) => ({ value, label: l }))} /></Form.Item>
        <Form.Item name="adapter" label="适配器"><Select options={["OPENAI_COMPAT", "OLLAMA_NATIVE", "QIANFAN"].map((v) => ({ value: v, label: v }))} /></Form.Item>
        <Form.Item name="base_url" label="服务地址" rules={[{ required: true, message: "服务地址必填" }]}><Input /></Form.Item>
        {deploy !== "HOSTED" && <Form.Item name="max_data_level" label="可处理数据级别"><Select options={Object.entries(DLEVEL).map(([value, l]) => ({ value, label: l }))} /></Form.Item>}
        <Form.Item name="meter_mode" label="精确计量能力"><Radio.Group options={[{ value: "EXACT", label: "EXACT" }, { value: "NONE", label: "NONE" }]} /></Form.Item>
      </Form>
    </Modal>
    <Modal title={trial ? "试调用 " + trial.model_name : ""} open={!!trial} onCancel={() => setTrial(null)} onOk={() => void runTrial()} okText="发起试调用" destroyOnHidden>
      <Form form={tform} layout="vertical" initialValues={{ app_id: "APP000001", input: "请概述高危命令处置要求", declared_safe: true }}>
        <Form.Item name="app_id" label="调用应用" rules={[{ required: true, message: "调用应用必填" }]}><Select options={apps.map((a) => ({ value: a.app_id, label: a.app_name }))} /></Form.Item>
        <Form.Item name="input" label="输入内容" rules={[{ required: true, message: "输入内容必填" }]}><Input.TextArea rows={3} /></Form.Item>
        <Form.Item name="declared_safe" valuePropName="checked"><Checkbox>声明输入为公开或已脱敏</Checkbox></Form.Item>
        {trialResult && <Alert type="success" message={trialResult} />}
      </Form>
    </Modal>
  </div>;
}

function GrantsTab() {
  const canWrite = useRoles().includes("R6");
  const [grants, setGrants] = useState<Row[]>([]);
  const [apps, setApps] = useState<Row[]>([]);
  const [models, setModels] = useState<Row[]>([]);
  const [creds, setCreds] = useState<Row[]>([]);
  const [credApp, setCredApp] = useState<string>("APP000001");
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [appOpen, setAppOpen] = useState(false);
  const [secret, setSecret] = useState<{ title: string; secret: string } | null>(null);
  const [form] = Form.useForm();
  const [aform] = Form.useForm();
  const subject = Form.useWatch("subject_type", form);
  const match = Form.useWatch("match_mode", form);

  const load = useCallback(async () => {
    setError("");
    try {
      const [g, a, m] = await Promise.all([api.get<{ items: Row[] }>("/llm/grants", { page: 1, page_size: 100 }), api.get<{ items: Row[] }>("/apps", { page: 1, page_size: 100 }), api.get<{ items: Row[] }>("/llm/models", { page: 1, page_size: 100 })]);
      setGrants(g.items); setApps(a.items); setModels(m.items);
      if (canWrite && credApp) setCreds((await api.get<{ items: Row[] }>("/apps/" + credApp + "/credentials")).items);
    } catch (e) { setError(describeError(e)); }
  }, [canWrite, credApp]);
  useEffect(() => { void load(); }, [load]);

  const appName = (id: string) => apps.find((a) => a.app_id === id)?.app_name ?? id;
  const create = async () => {
    const v = await form.validateFields();
    try {
      const r = await api.post<Row>("/llm/grants", { subject_type: v.subject_type, app_id: v.app_id, user_ids: v.user_ids, match_mode: v.match_mode, model_ids: v.model_ids, model_pattern: v.model_pattern,
        expire_at: v.expire_at || "2027-03-29T00:00:00.000+08:00" });
      message.success("授权已保存并生效"); setAdding(false); form.resetFields();
      if (r.issued_credential?.secret) setSecret({ title: "应用凭证", secret: r.issued_credential.secret });
      await load();
    } catch (e) { message.error(describeError(e)); }
  };
  const revoke = async (g: Row) => {
    try { await api.post("/llm/grants/" + g.grant_id + "/revoke", {}); message.success("授权已撤销"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const registerApp = async () => {
    const v = await aform.validateFields();
    try { const a = await api.post<Row>("/apps", { app_name: v.app_name, space_id: "SPACE-001", owner_user_id: v.owner_user_id, member_ids: v.member_ids || [] }); message.success("应用已登记，应用编码 " + a.app_id); setAppOpen(false); aform.resetFields(); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const issue = async () => {
    try { const r = await api.post<{ secret: string }>("/apps/" + credApp + "/credentials", {}); setSecret({ title: "应用凭证", secret: r.secret }); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const revokeCred = async (c: Row) => {
    try { await api.post("/credentials/" + c.credential_id + "/revoke", {}); message.success("凭证已吊销"); await load(); }
    catch (e) { message.error(describeError(e)); }
  };

  return <div className="wb-surface">
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    <div className="wb-tools">
      <span>共 {grants.length} 条</span>
      <Space style={{ marginLeft: "auto" }}>
        {canWrite && <Button onClick={() => setAppOpen(true)}>登记应用</Button>}
        {canWrite && <Button type="primary" onClick={() => setAdding(true)}>新建授权</Button>}
      </Space>
    </div>
    <Table<Row> size="middle" rowKey="grant_id" dataSource={grants} pagination={false} scroll={{ x: "max-content" }} locale={{ emptyText: "没有符合条件的数据" }}
      columns={[
        { title: "授权编号", dataIndex: "grant_id" }, { title: "应用", dataIndex: "app_id", render: appName },
        { title: "授权对象", dataIndex: "subject_type", render: (v: string, g: Row) => (SUBJECT[v] ?? v) + (g.user_ids?.length ? "：" + g.user_ids.join("、") : "") },
        { title: "授权模型", key: "m", render: (_: unknown, g: Row) => g.match_mode === "REGEX" ? "正则 " + g.model_pattern : (g.model_ids || []).join("、") },
        { title: "有效期至", dataIndex: "expire_at", render: fmtTime },
        { title: "状态", dataIndex: "status", render: (v: string) => GSTATUS[v] ?? v },
        { title: "操作", key: "op", render: (_: unknown, g: Row) => canWrite && g.status === "ACTIVE" ? <Button type="link" className="p4-link" onClick={() => void revoke(g)}>撤销授权</Button> : null },
      ]} />
    <div className="p4-subtitle">应用与凭证</div>
    <Table<Row> size="small" rowKey="app_id" dataSource={apps} pagination={false} columns={[
      { title: "应用编码", dataIndex: "app_id" }, { title: "应用名称", dataIndex: "app_name" }, { title: "负责人", dataIndex: "owner_user_id" },
      { title: "成员", dataIndex: "member_ids", render: (v: string[]) => (v || []).join("、") },
      { title: "状态", dataIndex: "status", render: (v: string) => v === "ENABLED" ? "启用" : "停用" },
      { title: "操作", key: "op", render: (_: unknown, a: Row) => <Button type="link" className="p4-link" onClick={() => setCredApp(a.app_id)}>查看凭证</Button> }]} />
    {canWrite && <>
      <div className="wb-tools" style={{ marginTop: 12 }}>
        <span>凭证：{appName(credApp)}</span>
        <Button onClick={() => void issue()}>签发凭证</Button>
      </div>
      <Table<Row> size="small" rowKey="credential_id" dataSource={creds} pagination={false} locale={{ emptyText: "暂无凭证" }} columns={[
        { title: "凭证编号", dataIndex: "credential_id" }, { title: "密钥", dataIndex: "secret_masked" },
        { title: "状态", dataIndex: "status", render: (v: string) => v === "ACTIVE" ? "有效" : "已吊销" }, { title: "签发时间", dataIndex: "created_at", render: fmtTime },
        { title: "操作", key: "op", render: (_: unknown, c: Row) => c.status === "ACTIVE" ? <Button type="link" className="p4-link" onClick={() => void revokeCred(c)}>吊销凭证</Button> : null }]} />
    </>}
    <Modal title="新建授权" open={adding} onCancel={() => setAdding(false)} onOk={() => void create()} okText="保存授权" destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ subject_type: "APP_USER", app_id: "APP000001", user_ids: ["sec01", "ops01"], match_mode: "LIST", model_ids: ["llm-private-chat"], expire_at: "2027-03-29T00:00:00.000+08:00" }}>
        <Form.Item name="subject_type" label="授权对象类型"><Radio.Group options={Object.entries(SUBJECT).map(([value, l]) => ({ value, label: l }))} /></Form.Item>
        <Form.Item name="app_id" label="应用" rules={[{ required: true, message: "应用必填" }]}><Select options={apps.map((a) => ({ value: a.app_id, label: a.app_name }))} /></Form.Item>
        {subject === "APP_USER" && <Form.Item name="user_ids" label="用户" rules={[{ required: true, message: "须选择用户" }]}><Select mode="multiple" options={["sec01", "ops01", "admin01"].map((v) => ({ value: v, label: v }))} /></Form.Item>}
        <Form.Item name="match_mode" label="模型匹配方式"><Radio.Group options={[{ value: "LIST", label: "指定模型" }, { value: "REGEX", label: "正则匹配" }]} /></Form.Item>
        {match === "REGEX" ? <Form.Item name="model_pattern" label="模型名称正则" rules={[{ required: true, message: "正则必填" }]}><Input /></Form.Item>
          : <Form.Item name="model_ids" label="授权模型" rules={[{ required: true, message: "须选择模型" }]}><Select mode="multiple" options={models.map((m) => ({ value: m.model_id, label: m.model_name }))} /></Form.Item>}
        <Form.Item name="expire_at" label="有效期至"><Input /></Form.Item>
      </Form>
    </Modal>
    <Modal title="登记应用" open={appOpen} onCancel={() => setAppOpen(false)} onOk={() => void registerApp()} okText="保存应用" destroyOnHidden>
      <Form form={aform} layout="vertical" initialValues={{ owner_user_id: "sec01", member_ids: ["ops01"] }}>
        <Form.Item name="app_name" label="应用名称" rules={[{ required: true, message: "应用名称必填" }]}><Input /></Form.Item>
        <Form.Item name="owner_user_id" label="负责人" rules={[{ required: true }]}><Select options={["sec01", "admin01"].map((v) => ({ value: v, label: v }))} /></Form.Item>
        <Form.Item name="member_ids" label="应用成员"><Select mode="multiple" options={["sec01", "ops01", "admin01"].map((v) => ({ value: v, label: v }))} /></Form.Item>
      </Form>
    </Modal>
    <Modal title={secret?.title} open={!!secret} onCancel={() => setSecret(null)} onOk={() => setSecret(null)} okText="我已保存" cancelButtonProps={{ style: { display: "none" } }}>
      <Alert type="warning" showIcon message="密钥仅本次完整显示，请妥善保存。" style={{ marginBottom: 8 }} />
      <pre className="p4-pre">{secret?.secret}</pre>
    </Modal>
  </div>;
}

function LimitsTab() {
  const canWrite = useRoles().includes("R6");
  const [rows, setRows] = useState<Row[]>([]);
  const [apps, setApps] = useState<Row[]>([]);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [form] = Form.useForm();
  const load = useCallback(async () => {
    setError("");
    try { const [r, a] = await Promise.all([api.get<{ items: Row[] }>("/llm/rate-policies", { page: 1, page_size: 100 }), api.get<{ items: Row[] }>("/apps", { page: 1, page_size: 100 })]); setRows(r.items); setApps(a.items); }
    catch (e) { setError(describeError(e)); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const toggle = async (r: Row) => { try { await api.post("/llm/rate-policies/" + r.policy_id + (r.status === "ENABLED" ? "/disable" : "/enable"), {}); await load(); } catch (e) { message.error(describeError(e)); } };
  const create = async () => {
    const v = await form.validateFields();
    try { await api.post("/llm/rate-policies", { ...v, limit_value: Number(v.limit_value) }); message.success("限流策略已保存"); setAdding(false); form.resetFields(); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  return <div className="wb-surface">
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    <div className="wb-tools">
      <span>共 {rows.length} 条</span>
      {canWrite && <Button type="primary" style={{ marginLeft: "auto" }} onClick={() => setAdding(true)}>新建限流策略</Button>}
    </div>
    <Table<Row> size="middle" rowKey="policy_id" dataSource={rows} pagination={false} columns={[
      { title: "策略编号", dataIndex: "policy_id" }, { title: "策略名称", dataIndex: "policy_name" },
      { title: "应用", dataIndex: "app_id", render: (v: string | null) => apps.find((a) => a.app_id === v)?.app_name ?? v ?? "—" },
      { title: "限流维度", dataIndex: "dimension", render: (v: string) => DIM[v] ?? v }, { title: "限制值", dataIndex: "limit_value", align: "right" },
      { title: "超限措施", dataIndex: "action", render: (v: string) => v === "QUEUE" ? "排队等待" : "直接拒绝" },
      { title: "状态", dataIndex: "status", render: (v: string) => v === "ENABLED" ? "启用" : "停用" },
      { title: "操作", key: "op", render: (_: unknown, r: Row) => canWrite ? <Button type="link" className="p4-link" onClick={() => void toggle(r)}>{r.status === "ENABLED" ? "停用策略" : "启用策略"}</Button> : null }]} />
    <Modal title="新建限流策略" open={adding} onCancel={() => setAdding(false)} onOk={() => void create()} okText="保存策略" destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ app_id: "APP000001", dimension: "RPS", limit_value: 2, action: "REJECT" }}>
        <Form.Item name="policy_name" label="策略名称" rules={[{ required: true, message: "策略名称必填" }]}><Input /></Form.Item>
        <Form.Item name="app_id" label="应用"><Select options={apps.map((a) => ({ value: a.app_id, label: a.app_name }))} /></Form.Item>
        <Form.Item name="dimension" label="限流维度"><Select options={Object.entries(DIM).map(([value, l]) => ({ value, label: l }))} /></Form.Item>
        <Form.Item name="limit_value" label="限制值" rules={[{ required: true }]}><InputNumber min={1} /></Form.Item>
        <Form.Item name="action" label="超限措施"><Radio.Group options={[{ value: "REJECT", label: "直接拒绝" }, { value: "QUEUE", label: "排队等待" }]} /></Form.Item>
      </Form>
    </Modal>
  </div>;
}
