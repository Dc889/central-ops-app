import { runtimeError } from "../workbench/runtimeError";
import { useEffect, useState } from "react";
import { Alert, Button, Drawer, Form, Input, InputNumber, Select, Space, Table, Upload } from "antd";
import { api } from "../../api/client";
import { Act, Actions, all, CONN, CONN_ERR, Confirm, DataView, download, num, paginate, Status, time, TYPES, upload, useLoad, useUser } from "./common";
import type { Row } from "./common";
import { biError, useBiAct as useAct } from "./Canvas";

const PORTS: Record<string, number> = { MYSQL: 3306, MARIADB: 3306, INFLUXDB: 8086, DORIS: 9030, ORACLE: 1521, HIVE: 10000 };
const FIELD_TYPES = { INTEGER: "整数", DECIMAL: "小数", DATETIME: "日期时间", BOOLEAN: "布尔", STRING: "文本" };
type Kind = "vis" | "rpt";

export default function Sources({ kind }: { kind: Kind }) {
  const base = "/" + kind + "/datasources";
  const { admin, has } = useUser();
  const writable = kind === "vis" ? admin : has("R6");
  const [keyword, setKeyword] = useState("");
  const [editing, setEditing] = useState<Row | null>(null);
  const [preview, setPreview] = useState<Row | null>(null);
  const { run, message, busy } = useAct();
  const list = useLoad(() => all(base), [base]);

  async function test(r: Row) {
    await run(async () => {
      const t: Row = await api.post(base + "/test", { source_id: r.source_id });
      if (t.conn_status === "SUCCESS") message.success("连接成功，耗时 " + num(t.latency_ms) + " 毫秒");
      else message.error("连接失败：" + (CONN_ERR[t.conn_error] || "连接异常"));
      await list.reload();
    });
  }
  async function action(r: Row, act: "enable" | "disable") {
    await run(async () => { await api.post(base + "/" + r.source_id + "/" + act, { row_version: r.row_version }); await list.reload(); }, act === "enable" ? "数据源已启用" : "数据源已停用");
  }
  const rows = (list.data || []).filter(r => String(r.name || r.conn_name).toLowerCase().includes(keyword.trim().toLowerCase()));
  if (!admin) return <Alert type="warning" showIcon message="您没有权限查看数据源" />;
  return <div className="p5-panel">
    <div className="p5-toolbar">
      <Input.Search allowClear placeholder="搜索数据源名称" value={keyword} onChange={e => setKeyword(e.target.value)} style={{ width: 280 }} />
      <span className="p5-spacer" />
      <Button onClick={() => void list.reload()}>刷新列表</Button>
      {writable && <Button type="primary" onClick={() => setEditing({})}>新建数据源</Button>}
    </div>
    {list.error && <Alert type="error" showIcon message={biError(list.error, "数据源暂未接入")} />}
    <Table<Row> rowKey="source_id" size="middle" loading={list.loading} dataSource={rows} pagination={paginate()} scroll={{ x: 1000 }} columns={[
      { title: kind === "vis" ? "数据源名称" : "连接名称", dataIndex: kind === "vis" ? "name" : "conn_name" },
      { title: "类型", dataIndex: "source_type", width: 110, render: v => TYPES[v] || v },
      { title: "连接地址", key: "addr", render: (_, r) => r.source_type === "API" ? r.url : ["EXCEL", "CSV"].includes(r.source_type) ? "导入文件" : r.host + ":" + r.port + "/" + (r.database || r.db_name) },
      { title: "连接状态", dataIndex: "conn_status", width: 150, render: (v, r) => <><Status map={CONN} value={v} bad={["FAILED"]} />{r.conn_error ? "（" + (CONN_ERR[r.conn_error] || "连接异常") + "）" : ""}</> },
      ...(kind === "rpt" ? [{ title: "使用状态", dataIndex: "enabled", width: 90, render: (v: boolean) => v ? "启用" : "停用" }] : []),
      { title: "最近测试", dataIndex: "last_test_at", width: 175, render: time },
      { title: kind === "vis" ? "引用数" : "数据集数", key: "refs", width: 90, align: "right", render: (_, r) => num(kind === "vis" ? r.ref_count : r.dataset_count) },
      { title: "操作", key: "op", width: 330, fixed: "right", render: (_, r) => <Actions>
        <Act onClick={() => setPreview(r)}>预览数据</Act>
        {writable && <Act onClick={() => void test(r)}>测试连接</Act>}
        {writable && <Act onClick={() => setEditing(r)}>编辑</Act>}
        {writable && kind === "rpt" && <Act onClick={() => void action(r, r.enabled ? "disable" : "enable")}>{r.enabled ? "停用" : "启用"}</Act>}
        {writable && <Confirm title="删除数据源？" onConfirm={() => void run(async () => { await api.del(base + "/" + r.source_id, { row_version: r.row_version }); await list.reload(); }, "数据源已删除")} />}
      </Actions> },
    ]} />
    {editing && <SourceEditor kind={kind} row={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void list.reload(); message.success("数据源已保存"); }} />}
    {preview && <SourcePreview kind={kind} source={preview} onClose={() => setPreview(null)} />}
    {busy && <span hidden />}
  </div>;
}

function SourceEditor({ kind, row, onClose, onSaved }: { kind: Kind; row: Row; onClose: () => void; onSaved: () => void }) {
  const editing = !!row.source_id;
  const base = "/" + kind + "/datasources";
  const [form] = Form.useForm();
  const types = kind === "vis" ? ["API", "MYSQL", "MARIADB", "INFLUXDB", "EXCEL", "CSV"] : ["MYSQL", "MARIADB", "DORIS", "ORACLE", "HIVE", "EXCEL"];
  const [type, setType] = useState<string>(row.source_type || (kind === "vis" ? "API" : "MYSQL"));
  const [drivers, setDrivers] = useState<Row[]>([]);
  const [test, setTest] = useState<Row | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [imported, setImported] = useState<Row | null>(null);
  const [encoding, setEncoding] = useState("UTF-8");
  const { run, busy, message } = useAct();
  const auth = Form.useWatch("auth_mode", form);
  useEffect(() => {
    if (kind === "rpt") void api.get<{ drivers: Row[] }>("/rpt/drivers").then(d => setDrivers(d.drivers));
  }, [kind]);

  const initial: Row = {
    ...row, source_type: type,
    port: row.port || PORTS[type], url: row.url || "", method: "GET", data_path: row.data_path ?? "rows",
    cache_sec: row.cache_sec ?? 2, auth_mode: row.auth_mode || "LDAP",
    headerList: Object.entries(row.headers || {}).map(([key, value]) => ({ key, value })),
    paramList: Object.entries(row.jdbc_params || {}).map(([key, value]) => ({ key, value })),
  };

  function config(): Row {
    const v = form.getFieldsValue(true);
    const out: Row = kind === "vis" ? { name: v.name?.trim(), source_type: type, cache_sec: v.cache_sec ?? 2 } : { conn_name: v.conn_name?.trim(), source_type: type, description: v.description || "" };
    if (kind === "vis" && v.logic_key) out.logic_key = v.logic_key;
    if (["EXCEL", "CSV"].includes(type)) out.file_table_id = imported?.file_table_id || row.file_table_id;
    else if (type === "API") {
      out.url = v.url; out.method = "GET"; out.data_path = v.data_path ?? "";
      out.headers = Object.fromEntries((v.headerList || []).filter((x: Row) => x?.key).map((x: Row) => [x.key, x.value ?? ""]));
    } else {
      out.host = v.host; out.port = v.port; out.username = v.username || "";
      if (kind === "vis") { out.database = v.database; if (v.secret) out.secret = v.secret; }
      else {
        out.db_name = v.db_name;
        out.driver = drivers.find(d => d.source_type === type)?.driver || (row.source_type === type ? row.driver : undefined);
        out.jdbc_params = Object.fromEntries((v.paramList || []).filter((x: Row) => x?.key).map((x: Row) => [x.key, String(x.value ?? "")]));
        if (type === "HIVE") out.auth_mode = v.auth_mode || "LDAP";
        if (v.password) out.password = v.password;
      }
    }
    return out;
  }
  async function parse(f: File, fields: Row = {}) {
    const body: Row = { encoding, ...(type === "EXCEL" || type === "CSV" ? {} : {}), ...fields };
    if (imported?.columns && !fields.reset && fields.override) {
      body.types = Object.fromEntries(imported.columns.map((c: Row) => [c.name, c.type]));
    }
    delete body.reset; delete body.override;
    await run(async () => {
      const r = await upload("POST", base + "/import-file", { file: f }, body);
      setImported(r); setFile(f); setTest(null);
    });
  }
  async function applyImport() {
    if (!file || !imported) return;
    await run(async () => {
      const renames = imported.columns.map((c: Row) => c.name);
      const types = file && imported.columns.map((c: Row) => c.type);
      // 类型按修正后的字段名传递，避免重命名后失效。
      const typeMap = Object.fromEntries(imported.columns.map((c: Row) => [c.name, c.type]));
      void types;
      const r = await upload("POST", base + "/import-file", { file }, { encoding, sheet: imported.sheet, header_row: imported.header_row, renames, types: typeMap });
      setImported(r); message.success("文件解析完成");
    }, undefined);
  }
  async function testConn() {
    try { await form.validateFields(); } catch { return; }
    await run(async () => {
      const t: Row = await api.post(base + "/test", { ...(editing ? { source_id: row.source_id } : {}), config: config() });
      setTest(t);
    });
  }
  async function save() {
    try { await form.validateFields(); } catch { return; }
    const cfg = config();
    if (["EXCEL", "CSV"].includes(type) && !cfg.file_table_id) { message.error("请先导入文件"); return; }
    await run(async () => {
      const body = { ...cfg, ...(test?.conn_status === "SUCCESS" ? { test_id: test.test_id } : {}), ...(editing ? { row_version: row.row_version } : {}) };
      if (editing) await api.put(base + "/" + row.source_id, body); else await api.post(base, body);
      onSaved();
    });
  }
  const driver = drivers.find(d => d.source_type === type);
  const jdbcFields = Form.useWatch([], form) || {};
  const jdbc = driver ? driver.prefix + (jdbcFields.host || "") + ":" + (jdbcFields.port || "") + "/" + (jdbcFields.db_name || "") : "";

  return <Drawer open title={editing ? "编辑数据源" : "新建数据源"} width={640} onClose={onClose} destroyOnHidden
    extra={<Space><Button onClick={onClose}>取消</Button><Button loading={busy} onClick={() => void testConn()}>测试连接</Button><Button type="primary" loading={busy} onClick={() => void save()}>保存数据源</Button></Space>}>
    <Form form={form} layout="vertical" initialValues={initial} onValuesChange={() => setTest(null)}>
      <Form.Item label="数据源类型" required>
        <Select value={type} options={types.map(t => ({ value: t, label: TYPES[t] }))} onChange={t => {
          setType(t); setTest(null); setImported(null); setFile(null);
          form.setFieldsValue({ port: PORTS[t], paramList: [], headerList: [] });
        }} />
      </Form.Item>
      <Form.Item name={kind === "vis" ? "name" : "conn_name"} label={kind === "vis" ? "数据源名称" : "连接名称"} rules={[{ required: true, whitespace: true, max: 128, message: "请输入名称，最多 128 个字符" }]}><Input /></Form.Item>
      {kind === "rpt" && <Form.Item name="description" label="描述"><Input.TextArea rows={2} maxLength={500} /></Form.Item>}
      {["EXCEL", "CSV"].includes(type) && (
        <>
        <Space align="start" style={{ marginBottom: 12 }}>
          <Upload accept={type === "CSV" ? ".csv" : ".xlsx"} showUploadList={false} beforeUpload={f => { void parse(f, { reset: true }); return false; }}><Button loading={busy}>选择文件</Button></Upload>
          {type === "CSV" && <Select value={encoding} options={[{ value: "UTF-8", label: "UTF-8" }, { value: "GBK", label: "GBK" }]} onChange={v => { setEncoding(v); if (file) void parse(file, { encoding: v }); }} />}
          {file && <span>{file.name}</span>}
          {!file && editing && <span>保留当前导入文件</span>}
        </Space>
        {imported && <>
          <Space wrap style={{ marginBottom: 12 }}>
            <span>工作表</span><Select style={{ width: 160 }} value={imported.sheet} options={imported.sheets.map((s: string) => ({ value: s, label: s }))} onChange={v => file && void parse(file, { sheet: v })} />
            {type === "EXCEL" && <><span>表头行</span><InputNumber min={1} value={imported.header_row} onChange={v => file && v && void parse(file, { sheet: imported.sheet, header_row: v })} /></>}
          </Space>
          <Table<Row> size="small" pagination={false} rowKey="_i" dataSource={imported.columns.map((c: Row, i: number) => ({ ...c, _i: i }))} columns={[
            { title: "字段名", dataIndex: "name", render: (v, c) => <Input size="small" value={v} onChange={e => setImported({ ...imported, columns: imported.columns.map((x: Row, i: number) => i === c._i ? { ...x, name: e.target.value, label: e.target.value } : x) })} /> },
            { title: "类型", dataIndex: "type", width: 150, render: (v, c) => <Select size="small" style={{ width: 120 }} value={v} options={Object.entries(FIELD_TYPES).map(([value, label]) => ({ value, label }))} onChange={t => setImported({ ...imported, columns: imported.columns.map((x: Row, i: number) => i === c._i ? { ...x, type: t } : x) })} /> },
          ]} />
          <div style={{ margin: "12px 0" }}><Button size="small" onClick={() => void applyImport()}>应用字段设置</Button><span className="p5-muted">　共 {num(imported.total)} 行</span></div>
          <DataView data={imported} />
        </>}
      </>
      )}
      {type === "API" && <>
        <Form.Item name="url" label="接口地址（GET）" rules={[{ required: true, message: "请输入接口地址" }]}><Input placeholder="http://10.10.8.30:8080/api/alerts" /></Form.Item>
        <Form.Item name="data_path" label="数据路径"><Input /></Form.Item>
        <KeyValues name="headerList" label="请求头" />
      </>}
      {!["API", "EXCEL", "CSV"].includes(type) && <>
        <div className="p5-form-grid">
          <Form.Item name="host" label="数据库地址" rules={[{ required: true, message: "请输入数据库地址" }]}><Input /></Form.Item>
          <Form.Item name="port" label="端口" rules={[{ required: true, message: "请输入端口" }]}><InputNumber min={1} max={65535} precision={0} style={{ width: "100%" }} /></Form.Item>
          <Form.Item name={kind === "vis" ? "database" : "db_name"} label={type === "INFLUXDB" ? "Bucket" : type === "ORACLE" ? "服务名" : "数据库名"} rules={[{ required: true, message: "请输入数据库名" }]}><Input /></Form.Item>
          {type === "HIVE" && <Form.Item name="auth_mode" label="认证方式"><Select options={[{ value: "LDAP", label: "LDAP" }, { value: "NONE", label: "无认证" }]} /></Form.Item>}
        </div>
        {!(type === "HIVE" && auth === "NONE") && <div className="p5-form-grid">
          <Form.Item name="username" label={type === "INFLUXDB" ? "组织" : "用户名"} rules={[{ required: true, message: "请输入用户名" }]}><Input autoComplete="off" /></Form.Item>
          <Form.Item name={kind === "vis" ? "secret" : "password"} label={type === "INFLUXDB" ? "只读令牌" : "密码"} rules={[{ required: !editing || row.source_type !== type, message: "请输入密码或只读令牌" }]}><Input.Password autoComplete="new-password" placeholder={editing ? "留空表示不变" : ""} /></Form.Item>
        </div>}
        {kind === "rpt" && <>
          <Form.Item label="数据库驱动"><Input readOnly value={driver?.driver || ""} /></Form.Item>
          <KeyValues name="paramList" label="JDBC 连接参数" choices={driver?.params || []} />
          <Form.Item label="JDBC 连接串"><Input readOnly value={jdbc} /></Form.Item>
        </>}
      </>}
      {kind === "vis" && <div className="p5-form-grid">
        <Form.Item name="cache_sec" label="刷新间隔（秒）"><InputNumber min={0} max={2} precision={0} style={{ width: "100%" }} /></Form.Item>
        <Form.Item name="logic_key" label="逻辑标识"><Input placeholder="留空则自动生成" /></Form.Item>
      </div>}
      {test && <Alert showIcon type={test.conn_status === "SUCCESS" ? "success" : "error"} message={test.conn_status === "SUCCESS" ? "连接成功，耗时 " + num(test.latency_ms) + " 毫秒" : "连接失败：" + (CONN_ERR[test.conn_error] || "连接异常")} />}
      {!!row.references?.length && <div style={{ marginTop: 16 }}><div className="p5-section">引用位置</div>{row.references.map((r: Row) => <div key={r.type + r.id}>{r.name}</div>)}</div>}
    </Form>
  </Drawer>;
}

function KeyValues({ name, label, choices }: { name: string; label: string; choices?: string[] }) {
  return <Form.Item label={label}>
    <Form.List name={name}>{(fields, { add, remove }) => <>
      {fields.map(f => <Space key={f.key} align="baseline" style={{ display: "flex", marginBottom: 4 }}>
        <Form.Item name={[f.name, "key"]} noStyle>{choices ? <Select style={{ width: 220 }} placeholder="参数" options={choices.map(value => ({ value, label: value }))} /> : <Input style={{ width: 220 }} placeholder="名称" />}</Form.Item>
        <Form.Item name={[f.name, "value"]} noStyle><Input style={{ width: 240 }} placeholder="值" /></Form.Item>
        <Button type="link" onClick={() => remove(f.name)}>移除</Button>
      </Space>)}
      <Button size="small" onClick={() => add({ key: "", value: "" })}>添加{label}</Button>
    </>}</Form.List>
  </Form.Item>;
}

function SourcePreview({ kind, source, onClose }: { kind: Kind; source: Row; onClose: () => void }) {
  const [query, setQuery] = useState(source.default_query || "");
  const [data, setData] = useState<Row | null>(null);
  const [error, setError] = useState("");
  const { run } = useAct();
  const { has } = useUser();
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        if (kind === "vis") {
          const r: Row = await api.post("/vis/query/preview", { source_id: source.source_id, query: source.default_query, params: {} });
          if (live) setData(r);
        } else {
          const r: Row = await api.get("/rpt/datasources/" + source.source_id + "/tables");
          if (!live) return;
          const t = r.tables[0];
          if (t && has("R6")) {
            const config = { source_id: source.source_id, mode: "TABLE", table_name: t.name, fields: t.columns.map((c: Row) => ({ field_key: c.name, alias: c.label, field_role: "DIM", field_type: c.type, hidden: false })) };
            const p: Row = await api.post("/rpt/datasets/preview", { config });
            if (live) setData({ ...p, rows: p.rows.slice(0, 20), tables: r.tables });
          } else if (live) setData({ tables: r.tables, columns: [], rows: [] });
        }
      } catch (e: any) {
        if (live) setError(kind === "rpt" ? (e?.errors?.[0]?.msg || e?.message || "请求失败") : runtimeError(e));
      }
    })();
    return () => { live = false; };
  }, [kind, source]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Drawer open title={"数据预览：" + (source.name || source.conn_name)} width={800} onClose={onClose} destroyOnHidden
    extra={kind === "vis" && <Space>
      <Button onClick={() => void run(async () => { const r: Row = await api.post("/vis/query/preview", { source_id: source.source_id, query, params: {} }); setData(r); setError(""); })}>查询数据</Button>
      <Button onClick={() => void run(() => download("POST", "/vis/query/export", (source.name || "数据源") + ".csv", { source_id: source.source_id, query, params: {} }))}>导出预览结果</Button>
    </Space>}>
    {kind === "vis" && <Input.TextArea aria-label="查询语句" value={query} onChange={e => setQuery(e.target.value)} rows={3} className="p5-code" style={{ marginBottom: 16 }} />}
    {error && <Alert type="error" showIcon message={biError(error, "数据源暂未接入")} style={{ marginBottom: 12 }} />}
    {(kind === "vis" || !has("R6") === false) && <DataView data={data} />}
    {kind === "rpt" && data?.tables && <>
      <div className="p5-section">数据表</div>
      <Table<Row> size="small" rowKey="name" pagination={false} dataSource={data.tables} columns={[
        { title: "数据表", dataIndex: "name" }, { title: "说明", dataIndex: "label" },
        { title: "字段", dataIndex: "columns", render: (v: Row[]) => v.map(c => c.name).join("、") },
      ]} />
    </>}
    <div className="p5-section">引用位置</div>
    {source.references?.length ? source.references.map((r: Row) => <div key={r.type + r.id}>{r.name}</div>) : <span className="p5-muted">无</span>}
  </Drawer>;
}
