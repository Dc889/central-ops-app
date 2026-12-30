import { useState } from "react";
import { Alert, Button, DatePicker, Descriptions, Drawer, Form, Input, InputNumber, Modal, Radio, Select, Space, Switch, Table, Typography } from "antd";
import { api } from "../../api/client";
import { Act, Actions, all, Confirm, num, opts, paginate, Status, time, useAct, useLoad, useUser } from "./common";
import type { Row } from "./common";

const LEVELS: Record<string, string> = { PUBLIC: "公开", APPLY: "需申请", HIGH: "高敏感" };
const REQUESTS: Record<string, string> = { PENDING: "待审批", APPROVED: "已通过", PARTIAL: "部分通过", REJECTED: "已驳回", WITHDRAWN: "已撤回" };
const GRANTS: Record<string, string> = { ACTIVE: "有效", SCHEDULED: "待生效", SUSPENDED: "已暂停", EXPIRED: "已过期", REVOKED: "已撤销" };
const SUBJECTS: Record<string, string> = { APP: "应用", APP_USER: "应用内个人" };

export function gatewayNames(meta: Row | null, apis: Row[] = []) {
  return {
    app: (id: string) => id === "UNKNOWN" ? "未识别" : meta?.apps.find((a: Row) => a.app_id === id)?.app_name || id || "—",
    user: (id: string) => id ? meta?.users.find((u: Row) => u.user_id === id)?.name || id : "—",
    api: (id: string) => apis.find(a => a.api_id === id)?.api_name || id || "—",
    scope: (v: any) => v === "ALL" ? "全部业务" : Array.isArray(v) ? v.map(id => meta?.businesses.find((b: Row) => b.biz_id === id)?.biz_name || id).join("、") : "—",
  };
}

export default function Gateway() {
  const user = useUser();
  const { has, admin } = user;
  const allowed = has("R1", "R4", "R6");
  const [section, setSection] = useState("catalog");
  const [keyword, setKeyword] = useState("");
  const [component, setComponent] = useState<string>();
  const [level, setLevel] = useState<string>();
  const [selected, setSelected] = useState<string[]>([]);
  const [view, setView] = useState(has("R1") ? "TODO" : "MINE");
  const [appFilter, setAppFilter] = useState<string>();
  const [modal, setModal] = useState<Row | null>(null);
  const [request, setRequest] = useState<Row | null>(null);
  const [approval, setApproval] = useState<string | null>(null);
  const [debug, setDebug] = useState<Row | null>(null);
  const [credentialApp, setCredentialApp] = useState<string | null>(null);
  const [form] = Form.useForm();
  const { run, busy, message } = useAct();
  const list = useLoad(async () => {
    if (!allowed) return null;
    const [meta, apis, requests, grants] = await Promise.all([
      api.get<Row>("/gw/meta"), api.get<Row[]>("/gw/apis"),
      all("/gw/requests", { view: has("R1") ? view : "MINE" }), all("/gw/grants"),
    ]);
    return { meta, apis, requests, grants };
  }, [allowed, view, user.uid]);
  if (!allowed) return <Alert type="info" showIcon message="当前账号无网关访问权限" />;
  const meta = list.data?.meta || { apps: [], components: [], businesses: [], users: [] };
  const apis = list.data?.apis || [];
  const names = gatewayNames(meta, apis);
  const reload = () => list.reload();
  const userOptions = meta.users.map((u: Row) => ({ value: u.user_id, label: u.name }));
  const appOptions = meta.apps.map((a: Row) => ({ value: a.app_id, label: a.app_name }));

  function open(kind: string, extra: Row = {}) { setModal({ kind, ...extra }); }
  const catalog = apis.filter(a => (!component || a.component_id === component) && (!level || a.perm_level === level) && (a.api_name + " " + a.path).toLowerCase().includes(keyword.trim().toLowerCase()));
  function startRequest(ids: string[]) {
    const apps = meta.apps.filter((a: Row) => a.is_member && a.status === "ACTIVE");
    setRequest({ ids, app_id: apps[0]?.app_id || "" });
  }

  let initialValues: Row = {};
  if (modal?.kind === "level") initialValues = { perm_level: modal.perm_level || "APPLY" };
  if (modal?.kind === "app") initialValues = { owner_user_id: admin ? user.uid : undefined, member_ids: [] };
  if (modal?.kind === "policy") initialValues = { status: modal.app.status === "ACTIVE", rate_limit: modal.app.rate_limit, ip_allowlist: modal.app.ip_allowlist };
  if (modal?.kind === "revoke") initialValues = { reason: "" };

  async function submit() {
    await run(async () => {
      const v = await form.validateFields();
      if (modal!.kind === "level") {
        const ids = modal!.ids as string[];
        const r: Row = await api.put("/gw/apis/level", { api_ids: ids, perm_level: v.perm_level });
        setSelected([]);
        if (r.affected.suspended || r.affected.rejected || r.affected.revoked) message.warning("权限等级已调整：" + r.affected.suspended + " 项授权暂停，" + r.affected.revoked + " 项授权撤销，" + r.affected.rejected + " 项申请驳回");
      } else if (modal!.kind === "app") {
        await api.post("/gw/apps", { app_name: v.app_name.trim(), owner_user_id: v.owner_user_id, member_ids: v.member_ids || [], biz_id: v.biz_id || null });
      } else if (modal!.kind === "policy") {
        const ips = String(v.ip_allowlist || "").split(/[\s,，]+/).filter(Boolean);
        await api.put("/gw/apps/" + modal!.app.app_id + "/policy", { row_version: modal!.app.row_version, status: v.status ? "ACTIVE" : "DISABLED", rate_limit: v.rate_limit, ip_allowlist: ips });
      } else if (modal!.kind === "revoke") {
        await api.post("/gw/grants/" + modal!.grant.grant_id + "/revoke", { row_version: modal!.grant.row_version, reason: v.reason || "" });
      }
      setModal(null); await reload();
    }, "操作成功");
  }
  return <div className="p5-panel">
    <div className="p5-toolbar">
      <Radio.Group optionType="button" value={section} onChange={e => { setSection(e.target.value); setSelected([]); }} options={[
        { value: "catalog", label: "接口目录" }, { value: "requests", label: "权限申请与审批" },
        { value: "grants", label: "授权记录" }, { value: "apps", label: "应用与凭证" },
      ]} />
      <span className="p5-spacer" />
      {section === "apps" && admin ? <Button type="primary" onClick={() => open("app")}>登记应用</Button> :
        <Button type="primary" disabled={!meta.apps.some((a: Row) => a.is_member && a.status === "ACTIVE")} onClick={() => startRequest(section === "catalog" ? selected : [])}>申请接口权限</Button>}
      <Button onClick={() => void reload()}>刷新</Button>
    </div>
    {list.error && <Alert type="error" showIcon message={list.error} className="p5-mb" />}
    {section === "catalog" && <>
      <div className="p5-toolbar">
        <Input.Search allowClear placeholder="搜索接口名称或路径" value={keyword} onChange={e => setKeyword(e.target.value)} style={{ width: 280 }} />
        <Select allowClear placeholder="全部服务" value={component} onChange={setComponent} style={{ width: 180 }} options={meta.components.map((c: Row) => ({ value: c.component_id, label: c.name }))} />
        <Select allowClear placeholder="全部权限等级" value={level} onChange={setLevel} style={{ width: 160 }} options={opts(LEVELS)} />
        <span className="p5-spacer" />
        {has("R1") && selected.length > 0 && <Button onClick={() => open("level", { ids: selected })}>调整权限等级（{selected.length}）</Button>}
      </div>
      <Table<Row> rowKey="api_id" size="middle" loading={list.loading} dataSource={catalog} pagination={paginate()} scroll={{ x: 850 }}
        rowSelection={{ selectedRowKeys: selected, preserveSelectedRowKeys: true, onChange: ks => setSelected(ks.map(String)) }}
        columns={[
          { title: "接口名称", dataIndex: "api_name", width: 200 },
          { title: "服务", dataIndex: "component_name", width: 140 },
          { title: "方法", dataIndex: "method", width: 80 },
          { title: "接口路径", dataIndex: "path", render: v => <code>{v}</code> },
          { title: "权限等级", dataIndex: "perm_level", width: 110, render: v => <Status map={LEVELS} value={v} bad={["HIGH"]} /> },
          { title: "操作", key: "op", width: 250, render: (_, a) => <Actions>
            {a.perm_level !== "PUBLIC" && <Act onClick={() => startRequest([a.api_id])}>申请权限</Act>}
            <Act onClick={() => setDebug(a)}>调试接口</Act>
            {has("R1") && <Act onClick={() => open("level", { ids: [a.api_id], perm_level: a.perm_level })}>调整等级</Act>}
          </Actions> },
        ]} />
    </>}
    {section === "requests" && <>
      <div className="p5-toolbar"><Radio.Group value={has("R1") ? view : "MINE"} onChange={e => setView(e.target.value)} options={[
        ...(has("R1") ? [{ value: "TODO", label: "待我审批" }, { value: "DONE", label: "已审批" }] : []),
        { value: "MINE", label: "我的申请" },
      ]} /></div>
      <Table<Row> rowKey="request_no" size="middle" loading={list.loading} dataSource={list.data?.requests || []} pagination={paginate()} scroll={{ x: 900 }} columns={[
        { title: "申请编号", dataIndex: "request_no", width: 140 },
        { title: "应用", dataIndex: "app_id", width: 140, render: names.app },
        { title: "申请人", dataIndex: "applicant_id", width: 110, render: names.user },
        { title: "申请接口", dataIndex: "items", render: (v: Row[]) => v.map(i => names.api(i.api_id)).join("、") },
        { title: "期限", dataIndex: "expire_days", width: 80, align: "right", render: v => v + " 天" },
        { title: "状态", dataIndex: "status", width: 100, render: v => <Status map={REQUESTS} value={v} bad={["PENDING", "REJECTED"]} /> },
        { title: "申请时间", dataIndex: "created_at", width: 175, render: time },
        { title: "操作", key: "op", width: 180, render: (_, r) => <Actions>
          <Act onClick={() => setApproval(r.request_no)}>{has("R1") && r.status === "PENDING" && r.applicant_id !== user.uid ? "审批" : "查看详情"}</Act>
          {r.status === "PENDING" && r.applicant_id === user.uid && <Confirm title="撤回申请？" onConfirm={() => void run(async () => { await api.post("/gw/requests/" + r.request_no + "/withdraw", { row_version: r.row_version }); await reload(); }, "申请已撤回")}>撤回申请</Confirm>}
        </Actions> },
      ]} />
    </>}
    {section === "grants" && <>
      <div className="p5-toolbar"><Select allowClear placeholder="全部应用" value={appFilter} onChange={setAppFilter} options={appOptions} style={{ width: 220 }} /></div>
      <Table<Row> rowKey="grant_id" size="middle" loading={list.loading} dataSource={(list.data?.grants || []).filter(g => !appFilter || g.app_id === appFilter)} pagination={paginate()} scroll={{ x: 1000 }} columns={[
        { title: "应用", dataIndex: "app_id", width: 140, render: names.app },
        { title: "授权主体", key: "subject", width: 150, render: (_, g) => g.subject_type === "APP" ? "应用" : names.user(g.user_id) },
        { title: "接口", dataIndex: "api_id", render: names.api },
        { title: "业务范围", dataIndex: "biz_scope", width: 200, render: names.scope },
        { title: "生效时间", dataIndex: "valid_from", width: 175, render: time },
        { title: "到期时间", dataIndex: "valid_to", width: 175, render: time },
        { title: "状态", dataIndex: "status", width: 100, render: v => <Status map={GRANTS} value={v} bad={["SUSPENDED", "EXPIRED"]} /> },
        { title: "操作", key: "op", width: 110, render: (_, g) => has("R1") && ["ACTIVE", "SCHEDULED", "SUSPENDED"].includes(g.status) ? <Act onClick={() => open("revoke", { grant: g })}>撤销授权</Act> : null },
      ]} />
    </>}
    {section === "apps" && <Table<Row> rowKey="app_id" size="middle" loading={list.loading} dataSource={meta.apps} pagination={paginate()} scroll={{ x: 950 }} columns={[
      { title: "应用名称", dataIndex: "app_name" },
      { title: "负责人", dataIndex: "owner_name", width: 110 },
      { title: "成员", dataIndex: "members", render: (v: Row[]) => v.map(m => m.name).join("、") },
      { title: "每秒调用上限", dataIndex: "rate_limit", width: 130, align: "right" },
      { title: "IP 白名单", dataIndex: "ip_allowlist", render: (v: string[]) => v.length ? v.join("、") : "不限制" },
      { title: "状态", dataIndex: "status", width: 90, render: v => v === "ACTIVE" ? "启用" : "停用" },
      { title: "操作", key: "op", width: 250, render: (_, a) => <Actions>
        <Act onClick={() => setCredentialApp(a.app_id)}>凭证管理</Act>
        {admin && <Act onClick={() => open("policy", { app: a })}>访问控制</Act>}
      </Actions> },
    ]} />}

    <Modal open={!!modal} destroyOnClose onCancel={() => setModal(null)} onOk={() => void submit()} confirmLoading={busy} cancelText="取消"
      title={modal?.kind === "level" ? "调整权限等级" : modal?.kind === "app" ? "登记应用" : modal?.kind === "policy" ? "访问控制 - " + modal.app.app_name : "撤销授权"}
      okText={modal?.kind === "revoke" ? "撤销授权" : "保存"} okButtonProps={{ danger: modal?.kind === "revoke" }}>
      <Form form={form} layout="vertical" preserve={false} key={modal ? modal.kind + (modal.app?.app_id || modal.grant?.grant_id || "") : "closed"} initialValues={{ ...initialValues, ...(modal?.kind === "policy" ? { ip_allowlist: initialValues.ip_allowlist.join("\n") } : {}) }}>
        {modal?.kind === "level" && <>
          <Form.Item label="接口">{modal.ids.map((id: string) => names.api(id)).join("、")}</Form.Item>
          <Form.Item name="perm_level" label="权限等级" rules={[{ required: true }]}><Radio.Group options={opts(LEVELS)} /></Form.Item>
        </>}
        {modal?.kind === "app" && <>
          <Form.Item name="app_name" label="应用名称" rules={[{ required: true, whitespace: true, message: "请输入应用名称" }]}><Input maxLength={128} /></Form.Item>
          <Form.Item name="owner_user_id" label="负责人" rules={[{ required: true, message: "请选择负责人" }]}><Select options={userOptions} /></Form.Item>
          <Form.Item name="member_ids" label="应用成员"><Select mode="multiple" options={userOptions} /></Form.Item>
          <Form.Item name="biz_id" label="所属业务"><Select allowClear options={meta.businesses.map((b: Row) => ({ value: b.biz_id, label: b.biz_name }))} /></Form.Item>
        </>}
        {modal?.kind === "policy" && <>
          <Form.Item name="status" label="启用应用" valuePropName="checked"><Switch /></Form.Item>
          <Form.Item name="rate_limit" label="每秒调用上限" rules={[{ required: true, message: "请输入调用上限" }]}><InputNumber min={1} max={1000} precision={0} style={{ width: "100%" }} /></Form.Item>
          <Form.Item name="ip_allowlist" label="IP 白名单" extra="每行一个 IP 地址，留空表示不限制来源。"><Input.TextArea rows={4} /></Form.Item>
        </>}
        {modal?.kind === "revoke" && <>
          <p>{names.app(modal.grant.app_id)} / {names.api(modal.grant.api_id)}：撤销后立即停止调用。</p>
          <Form.Item name="reason" label="撤销原因" rules={[{ required: true, whitespace: true, message: "请输入撤销原因" }, { max: 300 }]}><Input.TextArea rows={3} /></Form.Item>
        </>}
      </Form>
    </Modal>
    {request && <RequestDrawer initial={request} meta={meta} apis={apis} onClose={() => setRequest(null)} onSaved={() => { setRequest(null); setSelected([]); setSection("requests"); setView("MINE"); void reload(); }} />}
    {approval && <Approval id={approval} meta={meta} apis={apis} onClose={() => setApproval(null)} onSaved={() => { setApproval(null); void reload(); }} />}
    {debug && <Debug target={debug} meta={meta} onClose={() => setDebug(null)} />}
    {credentialApp && meta.apps.some((a: Row) => a.app_id === credentialApp) && <Credentials app={meta.apps.find((a: Row) => a.app_id === credentialApp)} meta={meta} onClose={() => setCredentialApp(null)} />}
  </div>;
}

function RequestDrawer({ initial, meta, apis, onClose, onSaved }: { initial: Row; meta: Row; apis: Row[]; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const { uid } = useUser();
  const { run, busy } = useAct();
  const appId = Form.useWatch("app_id", form);
  const scope = Form.useWatch("scope_type", form);
  const ids: string[] = Form.useWatch("api_ids", form) || [];
  const apps: Row[] = meta.apps.filter((a: Row) => a.is_member && a.status === "ACTIVE");
  const app = apps.find(a => a.app_id === (appId || initial.app_id));
  const selected = apis.filter(a => ids.includes(a.api_id));
  const high = selected.some(a => a.perm_level === "HIGH");
  const canLimit = selected.length > 0 && selected.every(a => a.biz_param);
  return <Drawer open width={680} title="申请接口权限" onClose={onClose} maskClosable={false} extra={<Space><Button onClick={onClose}>取消</Button><Button type="primary" loading={busy} onClick={() => void run(async () => {
    const v = await form.validateFields();
    const items = v.api_ids.map((id: string) => {
      const a = apis.find(x => x.api_id === id)!;
      return { api_id: id, allowed_methods: [a.method], biz_scope: v.scope_type === "LIMITED" && a.biz_param ? v.biz_scope : "ALL" };
    });
    await api.post("/gw/requests", { app_id: v.app_id, subject_type: v.subject_type, reason: v.reason.trim(), items, expire_days: v.expire_days, valid_from: v.valid_from ? v.valid_from.toISOString() : null, expect_qps: v.expect_qps ?? null });
    onSaved();
  }, "权限申请已提交")}>提交申请</Button></Space>}>
    {!apps.length && <Alert type="warning" showIcon message="当前账号未加入可申请权限的应用" className="p5-mb" />}
    <Form form={form} layout="vertical" initialValues={{
      app_id: initial.app_id || undefined, subject_type: app && app.owner_user_id === uid ? "APP" : "APP_USER",
      api_ids: initial.ids.filter((id: string) => apis.some(a => a.api_id === id && a.perm_level !== "PUBLIC")),
      scope_type: "ALL", expire_days: 30,
    }} onValuesChange={changed => { if ("app_id" in changed) { const a = apps.find(x => x.app_id === changed.app_id); if (a?.owner_user_id !== uid) form.setFieldValue("subject_type", "APP_USER"); } }}>
      <Form.Item name="app_id" label="调用应用" rules={[{ required: true, message: "请选择调用应用" }]}><Select options={apps.map(a => ({ value: a.app_id, label: a.app_name }))} /></Form.Item>
      <Form.Item name="subject_type" label="授权主体" rules={[{ required: true }]}><Radio.Group options={[{ value: "APP", label: "应用", disabled: app?.owner_user_id !== uid }, { value: "APP_USER", label: "本人" }]} /></Form.Item>
      <Form.Item name="api_ids" label="申请接口" rules={[{ required: true, type: "array", min: 1, message: "请选择申请接口" }]}>
        <Select mode="multiple" optionFilterProp="label" options={apis.filter(a => a.perm_level !== "PUBLIC").map(a => ({ value: a.api_id, label: a.api_name + "（" + LEVELS[a.perm_level] + "）" }))} />
      </Form.Item>
      <Form.Item name="scope_type" label="业务范围" rules={[{ required: true }]}><Radio.Group options={[{ value: "ALL", label: "全部业务" }, { value: "LIMITED", label: "指定业务", disabled: !canLimit }]} /></Form.Item>
      {scope === "LIMITED" && <Form.Item name="biz_scope" label="指定业务" rules={[{ required: true, type: "array", min: 1, message: "请选择业务" }]}><Select mode="multiple" options={meta.businesses.map((b: Row) => ({ value: b.biz_id, label: b.biz_name }))} /></Form.Item>}
      <div className="p5-grid2">
        <Form.Item name="expire_days" label={high ? "使用期限（天，高敏感接口最多 90 天）" : "使用期限（天）"} rules={[{ required: true }, { type: "number", min: 1, max: high ? 90 : 365, message: high ? "使用期限须为 1–90 天" : "使用期限须为 1–365 天" }]}><InputNumber min={1} max={high ? 90 : 365} precision={0} style={{ width: "100%" }} /></Form.Item>
        <Form.Item name="valid_from" label="生效时间"><DatePicker showTime placeholder="审批通过后立即生效" style={{ width: "100%" }} /></Form.Item>
        <Form.Item name="expect_qps" label="预计每秒调用量"><InputNumber min={1} max={100000} precision={0} style={{ width: "100%" }} /></Form.Item>
      </div>
      <Form.Item name="reason" label="申请理由" rules={[{ required: true, whitespace: true, message: "请输入申请理由" }, { min: 10, max: 300, message: "申请理由须为 10–300 个字符" }]}><Input.TextArea rows={4} maxLength={300} showCount /></Form.Item>
    </Form>
  </Drawer>;
}

function Approval({ id, meta, apis, onClose, onSaved }: { id: string; meta: Row; apis: Row[]; onClose: () => void; onSaved: () => void }) {
  const { has, uid } = useUser();
  const detail = useLoad<Row>(() => api.get("/gw/requests/" + id), [id]);
  const [decisions, setDecisions] = useState<Record<string, Row>>({});
  const { run, busy, message } = useAct();
  const n = gatewayNames(meta, apis);
  const r = detail.data?.request;
  const items: Row[] = detail.data?.items || [];
  const canApprove = !!r && has("R1") && r.status === "PENDING" && r.applicant_id !== uid;
  const decision = (it: Row) => decisions[it.api_id] || { decision: "APPROVED", comment: "" };
  const set = (it: Row, p: Row) => setDecisions(d => ({ ...d, [it.api_id]: { ...decision(it), ...p } }));
  return <Drawer open width={850} title={canApprove ? "审批权限申请" : "申请详情"} onClose={onClose} extra={canApprove && <Button type="primary" loading={busy} onClick={() => {
    const ds: Row[] = items.map(it => ({ api_id: it.api_id, ...decision(it) }));
    if (ds.some(d => d.decision === "REJECTED" && !d.comment.trim())) { message.error("驳回时须填写意见"); return; }
    void run(async () => { await api.post("/gw/requests/" + id + "/approve", { row_version: r.row_version, items: ds }); onSaved(); }, "审批结果已提交");
  }}>提交审批结果</Button>}>
    {detail.error && <Alert type="error" showIcon message={detail.error} />}
    {r && <>
      <Descriptions bordered size="small" column={2} items={[
        { key: "no", label: "申请编号", children: r.request_no },
        { key: "status", label: "状态", children: REQUESTS[r.status] || r.status },
        { key: "app", label: "调用应用", children: n.app(r.app_id) },
        { key: "user", label: "申请人", children: n.user(r.applicant_id) },
        { key: "subject", label: "授权主体", children: SUBJECTS[r.subject_type] },
        { key: "days", label: "使用期限", children: r.expire_days + " 天" },
        { key: "from", label: "生效时间", children: r.valid_from ? time(r.valid_from) : "审批通过后立即生效" },
        { key: "qps", label: "预计每秒调用量", children: num(r.expect_qps) },
        { key: "reason", label: "申请理由", children: r.reason, span: 2 },
      ]} />
      {r.status === "PENDING" && r.applicant_id === uid && has("R1") && <Alert className="p5-mt" type="info" showIcon message="不能审批本人提交的申请" />}
      <div className="p5-section">申请接口</div>
      <Table<Row> rowKey="api_id" size="small" pagination={false} dataSource={items} columns={[
        { title: "接口", dataIndex: "api_id", render: (v) => { const a = apis.find(x => x.api_id === v); return <div>{n.api(v)}<div className="p5-muted">{a?.method} {a?.path}</div></div>; } },
        { title: "业务范围", dataIndex: "biz_scope", width: 150, render: n.scope },
        { title: "审批结论", key: "decision", width: 170, render: (_, it) => canApprove ? <Radio.Group value={decision(it).decision} onChange={e => set(it, { decision: e.target.value })} options={[{ value: "APPROVED", label: "通过" }, { value: "REJECTED", label: "驳回" }]} /> : REQUESTS[it.decision] || it.decision },
        { title: "审批意见", key: "comment", width: 220, render: (_, it) => canApprove ? <Input aria-label="审批意见" maxLength={300} value={decision(it).comment} onChange={e => set(it, { comment: e.target.value })} /> : it.comment || "—" },
      ]} />
    </>}
  </Drawer>;
}

function Debug({ target, meta, onClose }: { target: Row; meta: Row; onClose: () => void }) {
  const { uid, has } = useUser();
  const apps: Row[] = meta.apps.filter((a: Row) => a.is_member);
  const [appId, setAppId] = useState<string | undefined>(apps[0]?.app_id);
  const [mode, setMode] = useState("USER");
  const [biz, setBiz] = useState<string | undefined>(meta.businesses[0]?.biz_id);
  const [result, setResult] = useState<Row | null>(null);
  const { run, busy } = useAct();
  const app = apps.find(a => a.app_id === appId);
  const appMode = !!app && (app.owner_user_id === uid || has("R1"));
  return <Drawer open width={720} title={"调试接口 - " + target.api_name} onClose={onClose}>
    {!apps.length ? <Alert type="info" showIcon message="仅应用成员可调试接口" /> : <div className="p5-stack">
      <div><code>{target.method} {target.path}</code></div>
      <label>调用应用<Select value={appId} onChange={v => { setAppId(v); setMode("USER"); setResult(null); }} options={apps.map(a => ({ value: a.app_id, label: a.app_name }))} /></label>
      <label>调用身份<Radio.Group value={mode} onChange={e => setMode(e.target.value)} options={[{ value: "USER", label: "个人" }, { value: "APP", label: "应用", disabled: !appMode }]} /></label>
      {target.biz_param && <label>业务<Select allowClear value={biz} placeholder="全部业务" onChange={setBiz} options={meta.businesses.map((b: Row) => ({ value: b.biz_id, label: b.biz_name }))} /></label>}
      <div><Button type="primary" loading={busy} onClick={() => void run(async () => {
        const start = performance.now();
        const r: Row = await api.post("/gw/debug", { app_id: appId, mode, method: target.method, params: target.biz_param && biz ? { [target.biz_param]: biz } : {} });
        setResult({ ...r, elapsed: Math.round(performance.now() - start) });
      })}>发送请求</Button></div>
      {result && <>
        <Alert type={result.status < 400 ? "success" : "error"} showIcon message={"HTTP " + result.status + "，耗时 " + result.elapsed + " ms"} />
        <pre className="p5-pre">{JSON.stringify(result.body, null, 2)}</pre>
      </>}
    </div>}
  </Drawer>;
}

function Credentials({ app, meta, onClose }: { app: Row; meta: Row; onClose: () => void }) {
  const { admin, has, uid } = useUser();
  const [secret, setSecret] = useState<string | null>(null);
  const [tokenUser, setTokenUser] = useState<string>(app.is_member ? uid : app.member_ids[0]);
  const [days, setDays] = useState<number | null>(30);
  const { run, busy } = useAct();
  const list = useLoad<Row>(() => api.get("/gw/apps/" + app.app_id + "/credentials"), [app.app_id]);
  const n = gatewayNames(meta);
  const rows = [...(list.data?.credentials || []), ...(list.data?.tokens || [])];
  const issue = (path: string, body: Row = {}) => run(async () => {
    const r: Row = await api.post("/gw/apps/" + app.app_id + path, body);
    setSecret(r.secret); await list.reload();
  });
  return <Drawer open width={850} title={"凭证管理 - " + app.app_name} onClose={onClose}>
    {list.error && <Alert type="error" showIcon message={list.error} />}
    {secret && <Alert className="p5-mb" type="warning" showIcon message="新凭证仅显示一次，关闭后无法再次查看" description={<Typography.Text copyable code>{secret}</Typography.Text>} closable onClose={() => setSecret(null)} />}
    {has("R6") && <div className="p5-toolbar">
      {rows.some(c => c.kind === "APP" && c.status === "ACTIVE")
        ? <Confirm title="更换应用凭证？" description="原应用凭证将立即失效。" onConfirm={() => void issue("/credentials")}>更换应用凭证</Confirm>
        : <Button loading={busy} onClick={() => void issue("/credentials")}>签发应用凭证</Button>}
    </div>}
    {(admin || app.is_member) && <div className="p5-toolbar">
      <span>个人令牌</span>
      <Select aria-label="令牌用户" value={tokenUser} onChange={setTokenUser} style={{ width: 160 }} disabled={!admin} options={app.member_ids.filter((id: string) => admin || id === uid).map((id: string) => ({ value: id, label: n.user(id) }))} />
      <Select aria-label="令牌有效期" value={days} onChange={setDays} style={{ width: 120 }} options={[7, 30, 90].map(v => ({ value: v, label: v + " 天" }))} />
      <Button loading={busy} disabled={!tokenUser} onClick={() => void issue("/tokens", { user_id: tokenUser, expire_at: new Date(Date.now() + (days || 30) * 86400000).toISOString() })}>签发个人令牌</Button>
    </div>}
    <Table<Row> rowKey="credential_id" size="small" loading={list.loading} dataSource={rows} pagination={false} columns={[
      { title: "类型", dataIndex: "kind", render: v => v === "APP" ? "应用凭证" : "个人令牌" },
      { title: "用户", dataIndex: "user_id", render: n.user },
      { title: "凭证", dataIndex: "secret_masked", render: v => <code>{v}</code> },
      { title: "签发时间", dataIndex: "created_at", render: time },
      { title: "到期时间", dataIndex: "expire_at", render: v => v ? time(v) : "长期有效" },
      { title: "状态", dataIndex: "status", render: v => <Status map={GRANTS} value={v} /> },
      { title: "操作", key: "op", render: (_, c) => admin && c.status === "ACTIVE" ? <Confirm title="撤销凭证？" description="撤销后使用该凭证的调用将被拒绝。" onConfirm={() => void run(async () => { await api.post("/gw/credentials/" + c.credential_id + "/revoke", {}); await list.reload(); }, "凭证已撤销")}>撤销凭证</Confirm> : null },
    ]} />
  </Drawer>;
}
