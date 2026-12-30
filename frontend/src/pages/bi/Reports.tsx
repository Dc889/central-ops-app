import { useEffect, useState } from "react";
import { Alert, AutoComplete, Button, Checkbox, Drawer, Form, Input, Modal, Radio, Select, Space, Table, Tree } from "antd";
import type { TreeDataNode } from "antd";
import { api } from "../../api/client";
import { Act, Actions, all, Chart, Confirm, DataView, download, num, opts, paginate, time, useLoad, useUser } from "./common";
import type { Row } from "./common";
import { biError, useBiAct as useAct } from "./Canvas";

const OPS: Record<string, string> = { EQ: "等于", NE: "不等于", CONTAINS: "包含", GT: "大于", GTE: "大于等于", LT: "小于", LTE: "小于等于", IN: "属于（逗号分隔）" };
const FT: Record<string, string> = { INTEGER: "整数", DECIMAL: "小数", DATETIME: "日期时间", BOOLEAN: "布尔", STRING: "文本" };
const AGG: Record<string, string> = { SUM: "求和", AVG: "平均值", MIN: "最小值", MAX: "最大值", COUNT: "计数" };

function Filters({ value, onChange, fields }: { value: Row[]; onChange: (v: Row[]) => void; fields: { value: string; label: string }[] }) {
  const change = (i: number, p: Row) => onChange(value.map((f, j) => j === i ? { ...f, ...p } : f));
  return <div className="p5-filters">
    {value.map((f, i) => <Space.Compact key={i}>
      <Select aria-label="筛选字段" placeholder="筛选字段" style={{ width: 170 }} value={f.field || undefined} options={fields} onChange={v => change(i, { field: v })} />
      <Select aria-label="筛选条件" style={{ width: 145 }} value={f.op} options={opts(OPS)} onChange={v => change(i, { op: v })} />
      <Input aria-label="筛选值" placeholder="筛选值" style={{ width: 170 }} value={Array.isArray(f.value) ? f.value.join(",") : f.value ?? ""} onChange={e => change(i, { value: e.target.value })} />
      <Button onClick={() => onChange(value.filter((_, j) => j !== i))}>移除</Button>
    </Space.Compact>)}
    <Button disabled={value.length >= 20 || !fields.length} onClick={() => onChange([...value, { field: fields[0]?.value || "", op: "EQ", value: "" }])}>添加筛选条件</Button>
  </div>;
}

export default function Reports() {
  const { admin, has } = useUser();
  const writable = has("R6");
  const [folder, setFolder] = useState("");
  const [keyword, setKeyword] = useState("");
  const [edit, setEdit] = useState<Row | null>(null);
  const [view, setView] = useState<Row | null>(null);
  const [folderEdit, setFolderEdit] = useState<Row | null>(null);
  const [form] = Form.useForm();
  const { run, busy } = useAct();
  const list = useLoad(async () => {
    if (!admin) return { folders: [] as Row[], datasets: [] as Row[], sources: [] as Row[] };
    const [folders, datasets, sources] = await Promise.all([all("/rpt/folders"), all("/rpt/datasets"), all("/rpt/datasources")]);
    return { folders, datasets, sources };
  }, [admin]);
  if (!admin) return <Alert type="info" showIcon message="当前账号无自助报表权限" />;
  const folders = list.data?.folders || [];
  const currentFolder = folders.find(f => f.folder_id === folder);
  const makeTree = (parent: string | null): TreeDataNode[] => folders.filter(f => (f.parent_id || null) === parent).map(f => ({ key: f.folder_id, title: f.name, children: makeTree(f.folder_id) }));
  const subtree = new Set([folder]);
  for (let i = 0; i < folders.length; i++) for (const f of folders) if (subtree.has(f.parent_id)) subtree.add(f.folder_id);
  const rows = (list.data?.datasets || []).filter(d => (!folder || subtree.has(d.folder_id)) && d.name.toLowerCase().includes(keyword.trim().toLowerCase()));
  return <div className="p5-panel">
    {list.error && <Alert type="error" showIcon message={biError(list.error, "报表数据暂未接入")} />}
    <div className="p5-report-layout">
      <aside className="p5-report-tree">
        <div className="p5-subhead">数据集目录<span className="p5-spacer" />{writable && <Act onClick={() => setFolderEdit({ parent_id: folder || null })}>新建目录</Act>}</div>
        <Button type="text" block className={"p5-tree-all" + (!folder ? " active" : "")} onClick={() => setFolder("")}>全部数据集</Button>
        {folders.length > 0 && <Tree key={folders.map(f => f.folder_id).join(",")} blockNode defaultExpandAll treeData={makeTree(null)} selectedKeys={folder ? [folder] : []} onSelect={k => setFolder(String(k[0] || ""))} />}
        {writable && currentFolder && <div className="p5-tree-actions">
          <Act onClick={() => setFolderEdit({ ...currentFolder })}>编辑目录</Act>
          <Confirm title="删除目录？" onConfirm={() => void run(async () => { await api.del("/rpt/folders/" + currentFolder.folder_id, { row_version: currentFolder.row_version }); setFolder(""); await list.reload(); }, "目录已删除")}>删除目录</Confirm>
        </div>}
      </aside>
      <section className="p5-report-main">
        <div className="p5-toolbar">
          <Input.Search allowClear placeholder="搜索数据集名称" value={keyword} onChange={e => setKeyword(e.target.value)} style={{ width: 260 }} />
          <span className="p5-spacer" />
          {writable && <Button type="primary" onClick={() => setEdit({ name: "", folder_path: currentFolder?.path || folders[0]?.path || "运行报表", mode: "TABLE", fields: [], filters: [], calc: [] })}>新建数据集</Button>}
        </div>
        <Table<Row> rowKey="dataset_id" size="middle" loading={list.loading} dataSource={rows} pagination={paginate()} scroll={{ x: 800 }} columns={[
          { title: "数据集名称", dataIndex: "name", render: (v, d) => <Act onClick={() => setView(d)}>{v}</Act> },
          { title: "目录", dataIndex: "folder_path" },
          { title: "数据源", dataIndex: "source_name" },
          { title: "字段数", key: "fields", width: 90, align: "right", render: (_, d) => d.fields.filter((f: Row) => !f.hidden).length + (d.calc || []).length },
          { title: "创建人", dataIndex: "created_by_name", width: 110 },
          { title: "修改时间", dataIndex: "updated_at", width: 175, render: time },
          { title: "操作", key: "op", width: 230, render: (_, d) => <Actions>
            <Act onClick={() => setView(d)}>查看数据</Act>
            {writable && <Act onClick={() => setEdit({ ...structuredClone(d), folder_path: d.folder_path })}>编辑</Act>}
            {writable && <Confirm title="删除数据集？" onConfirm={() => void run(async () => { await api.del("/rpt/datasets/" + d.dataset_id, { row_version: d.row_version }); await list.reload(); }, "数据集已删除")} />}
          </Actions> },
        ]} />
      </section>
    </div>
    <Modal open={!!folderEdit} title={folderEdit?.folder_id ? "编辑目录" : "新建目录"} destroyOnHidden onCancel={() => setFolderEdit(null)} cancelText="取消" okText="保存目录" confirmLoading={busy}
      onOk={() => void run(async () => {
        const v = await form.validateFields();
        const body = { name: v.name.trim(), parent_id: v.parent_id || null };
        if (folderEdit?.folder_id) await api.put("/rpt/folders/" + folderEdit.folder_id, { ...body, row_version: folderEdit.row_version });
        else await api.post("/rpt/folders", body);
        setFolderEdit(null); await list.reload();
      }, "目录已保存")}>
      <Form key={folderEdit?.folder_id || "new"} form={form} layout="vertical" preserve={false} initialValues={{ name: folderEdit?.name || "", parent_id: folderEdit?.parent_id || undefined }}>
        <Form.Item name="name" label="目录名称" rules={[{ required: true, whitespace: true, message: "请输入目录名称" }, { max: 64 }]}><Input /></Form.Item>
        <Form.Item name="parent_id" label="上级目录"><Select allowClear placeholder="无" options={folders.filter(f => f.folder_id !== folderEdit?.folder_id).map(f => ({ value: f.folder_id, label: f.path }))} /></Form.Item>
      </Form>
    </Modal>
    {edit && <DatasetEditor initial={edit} sources={list.data?.sources || []} folders={folders} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void list.reload(); }} />}
    {view && <DatasetView dataset={view} onClose={() => setView(null)} />}
  </div>;
}

function DatasetEditor({ initial, sources, folders, onClose, onSaved }: { initial: Row; sources: Row[]; folders: Row[]; onClose: () => void; onSaved: () => void }) {
  const [d, setD] = useState<Row>(() => structuredClone(initial));
  const [tables, setTables] = useState<Row[]>([]);
  const [columns, setColumns] = useState<Row[]>([]);
  const [preview, setPreview] = useState<Row | null>(null);
  const [error, setError] = useState("");
  const { run, busy } = useAct();
  useEffect(() => {
    let live = true;
    setTables([]);
    if (d.source_id) api.get<Row>("/rpt/datasources/" + d.source_id + "/tables").then(async r => {
      if (!live) return;
      setTables(r.tables);
      if (initial.dataset_id) {
        const schema = await api.post<Row>("/rpt/datasets/schema", { source_id: initial.source_id, mode: initial.mode, table_name: initial.table_name, query: initial.query });
        if (live) setColumns(schema.columns);
      }
    }).catch(() => { if (live) setError("报表数据暂未接入"); });
    return () => { live = false; };
  }, [d.source_id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadSchema(next: Row) {
    const schema = await api.post<Row>("/rpt/datasets/schema", { source_id: next.source_id, mode: next.mode, table_name: next.table_name, query: next.query });
    setColumns(schema.columns); setPreview(null);
    setD(old => ({ ...old, ...next, fields: schema.columns.map((c: Row) => ({ field_key: c.name, alias: c.label || c.name, field_role: ["INTEGER", "DECIMAL"].includes(c.type) && c.name !== "id" ? "MEASURE" : "DIM", field_type: c.type, hidden: false })), filters: [], calc: [] }));
  }
  const config = () => ({
    source_id: d.source_id, mode: d.mode, table_name: d.mode === "TABLE" ? d.table_name : null, query: d.mode === "SQL" ? d.query : null,
    fields: d.fields.filter((f: Row) => !f._excluded), filters: d.filters || [], calc: d.calc || [],
  });
  const patchField = (key: string, p: Row) => setD(old => ({ ...old, fields: old.fields.map((f: Row) => f.field_key === key ? { ...f, ...p } : f) }));
  const patchCalc = (i: number, p: Row) => setD(old => ({ ...old, calc: old.calc.map((c: Row, j: number) => j === i ? { ...c, ...p } : c) }));
  return <Drawer open width="min(1000px, 96vw)" title={d.dataset_id ? "编辑数据集" : "新建数据集"} onClose={onClose} maskClosable={false}
    extra={<Space><Button onClick={onClose}>取消</Button><Button loading={busy} onClick={() => void run(async () => { setPreview(await api.post("/rpt/datasets/preview", { config: config() })); })}>预览数据</Button>
      <Button type="primary" loading={busy} onClick={() => void run(async () => {
        if (!d.name?.trim()) throw new Error("请输入数据集名称");
        if (!d.source_id) throw new Error("请选择数据源");
        const existing = folders.find(f => f.path === d.folder_path);
        const body = { ...config(), name: d.name.trim(), ...(existing ? { folder_id: existing.folder_id } : { folder_path: d.folder_path }) };
        if (d.dataset_id) await api.put("/rpt/datasets/" + d.dataset_id, { ...body, row_version: d.row_version });
        else await api.post("/rpt/datasets", body);
        onSaved();
      }, "数据集已保存")}>保存数据集</Button></Space>}>
    {error && <Alert type="error" showIcon message={biError(error, "报表数据暂未接入")} className="p5-mb" />}
    <div className="p5-stack">
      <div className="p5-grid2">
        <label>数据集名称<Input value={d.name} maxLength={128} onChange={e => setD({ ...d, name: e.target.value })} /></label>
        <label>所在目录<SelectField value={d.folder_path} folders={folders} onChange={v => setD({ ...d, folder_path: v })} /></label>
        <label>数据源<Select placeholder="选择数据源" value={d.source_id} options={sources.map(s => ({ value: s.source_id, label: s.conn_name + (!s.enabled ? "（已停用）" : s.conn_status !== "SUCCESS" ? "（未连接）" : ""), disabled: !s.enabled || s.conn_status !== "SUCCESS" }))}
          onChange={v => { setError(""); setD({ ...d, source_id: v, table_name: null, query: "", fields: [], filters: [], calc: [] }); setColumns([]); setPreview(null); }} /></label>
        <label>创建方式<Radio.Group value={d.mode} options={[{ value: "TABLE", label: "选择数据表" }, { value: "SQL", label: "自定义查询" }]} onChange={e => {
          const mode = e.target.value;
          const t = tables.find(x => x.name === d.table_name);
          setD({ ...d, mode, query: mode === "SQL" ? d.query || t?.default_query || "" : d.query });
        }} /></label>
      </div>
      {d.mode === "TABLE" ? <label>数据表<Select placeholder="选择数据表" value={d.table_name || undefined} disabled={!d.source_id} options={tables.map(t => ({ value: t.name, label: t.label + "（" + t.name + "）" }))}
        onChange={v => void run(() => loadSchema({ ...d, table_name: v }))} /></label> :
        <><label>查询语句<Input.TextArea className="p5-code" rows={4} value={d.query || ""} placeholder="SELECT * FROM ..." onChange={e => setD({ ...d, query: e.target.value })} /></label>
          <div><Button disabled={!d.source_id || !d.query?.trim()} loading={busy} onClick={() => void run(() => loadSchema(d), "查询字段已解析")}>解析查询字段</Button></div></>}
      <div className="p5-subhead">数据字段</div>
      <Table<Row> size="small" rowKey="field_key" pagination={false} dataSource={d.fields} columns={[
        { title: "使用", key: "use", width: 65, render: (_, f) => <Checkbox aria-label={"使用" + f.field_key} checked={!f._excluded} onChange={e => patchField(f.field_key, { _excluded: !e.target.checked })} /> },
        { title: "字段", dataIndex: "field_key", width: 150 },
        { title: "显示名称", key: "alias", render: (_, f) => <Input aria-label={f.field_key + "显示名称"} value={f.alias} onChange={e => patchField(f.field_key, { alias: e.target.value })} /> },
        { title: "角色", key: "role", width: 110, render: (_, f) => <Select aria-label="字段角色" style={{ width: "100%" }} value={f.field_role} options={[{ value: "DIM", label: "维度" }, { value: "MEASURE", label: "度量" }]} onChange={v => patchField(f.field_key, { field_role: v })} /> },
        { title: "类型", key: "type", width: 120, render: (_, f) => <Select aria-label="字段类型" style={{ width: "100%" }} value={f.field_type || "STRING"} options={opts(FT)} onChange={v => patchField(f.field_key, { field_type: v })} /> },
        { title: "隐藏", key: "hidden", width: 65, render: (_, f) => <Checkbox aria-label={"隐藏" + f.field_key} checked={!!f.hidden} onChange={e => patchField(f.field_key, { hidden: e.target.checked })} /> },
      ]} />
      {!d.dataset_id ? null : <AddFields columns={columns.filter(c => !d.fields.some((f: Row) => f.field_key === c.name))} onAdd={c => setD({ ...d, fields: [...d.fields, { field_key: c.name, alias: c.label || c.name, field_role: "DIM", field_type: c.type, hidden: false }] })} />}
      {!d.dataset_id && columns.some(c => !d.fields.some((f: Row) => f.field_key === c.name)) && <AddFields columns={columns.filter(c => !d.fields.some((f: Row) => f.field_key === c.name))} onAdd={c => setD({ ...d, fields: [...d.fields, { field_key: c.name, alias: c.label || c.name, field_role: "DIM", field_type: c.type, hidden: false }] })} />}
      <div className="p5-subhead">固定筛选条件</div>
      <Filters value={d.filters || []} onChange={filters => setD({ ...d, filters })} fields={columns.map(c => ({ value: c.name, label: c.label || c.name }))} />
      <div className="p5-subhead">计算字段<span className="p5-spacer" /><Button size="small" disabled={!columns.length || (d.calc || []).length >= 20} onClick={() => setD({ ...d, calc: [...(d.calc || []), { field_key: "calc_" + ((d.calc || []).length + 1), alias: "", expression: "" }] })}>添加计算字段</Button></div>
      {(d.calc || []).map((c: Row, i: number) => <div className="p5-toolbar" key={i}>
        <Input aria-label="计算字段标识" placeholder="字段标识" value={c.field_key} onChange={e => patchCalc(i, { field_key: e.target.value })} style={{ width: 160 }} />
        <Input aria-label="计算字段名称" placeholder="显示名称" value={c.alias} onChange={e => patchCalc(i, { alias: e.target.value })} style={{ width: 180 }} />
        <Input aria-label="计算表达式" placeholder="计算表达式，如 a + b" value={c.expression} onChange={e => patchCalc(i, { expression: e.target.value })} style={{ flex: 1 }} />
        <Button onClick={() => setD({ ...d, calc: d.calc.filter((_: Row, j: number) => j !== i) })}>移除</Button>
      </div>)}
      {preview && <><div className="p5-subhead">数据预览（共 {num(preview.total)} 条）</div><DataView data={preview} /></>}
    </div>
  </Drawer>;
}
function AddFields({ columns, onAdd }: { columns: Row[]; onAdd: (c: Row) => void }) {
  if (!columns.length) return null;
  return <Select placeholder="添加其他字段" style={{ width: 240 }} value={null} options={columns.map(c => ({ value: c.name, label: c.label || c.name }))} onChange={v => { const c = columns.find(x => x.name === v); if (c) onAdd(c); }} />;
}
function SelectField({ value, onChange, folders }: { value?: string; onChange: (v: string) => void; folders: Row[] }) {
  return <AutoComplete aria-label="所在目录" value={value || ""} onChange={v => onChange(v)} options={folders.map(f => ({ value: f.path }))} placeholder="选择或输入目录，如：运行报表/算力" filterOption={(input, option) => String(option?.value || "").includes(input)} />;
}

function DatasetView({ dataset, onClose }: { dataset: Row; onClose: () => void }) {
  const [draft, setDraft] = useState<Row[]>([]);
  const [applied, setApplied] = useState<Row[]>([]);
  const [mode, setMode] = useState("TABLE");
  const fields = [
    ...dataset.fields.filter((f: Row) => !f.hidden).map((f: Row) => ({ value: f.field_key as string, label: (f.alias || f.field_key) as string, type: f.field_type as string })),
    ...(dataset.calc || []).map((c: Row) => ({ value: c.field_key as string, label: c.alias as string, type: "DECIMAL" })),
  ];
  const numeric = fields.filter(f => ["INTEGER", "DECIMAL"].includes(f.type));
  const [dim, setDim] = useState<string>(fields.find(f => f.type === "STRING")?.value || fields[0]?.value || "");
  const [measure, setMeasure] = useState<string>(numeric[0]?.value || "*");
  const [aggregation, setAggregation] = useState(numeric.length ? "SUM" : "COUNT");
  const { run, busy, message } = useAct();
  const data = useLoad(async () => {
    const [preview, chart] = await Promise.all([
      api.post<Row>("/rpt/datasets/" + dataset.dataset_id + "/preview", { filters: applied }),
      mode !== "TABLE" && dim ? api.post<Row>("/rpt/datasets/" + dataset.dataset_id + "/chart", { filters: applied, dim, measure, agg: aggregation }) : Promise.resolve(null),
    ]);
    return { preview, chart };
  }, [dataset.dataset_id, applied, mode, dim, measure, aggregation]);
  return <Drawer open width="min(1200px, 96vw)" title={dataset.name} onClose={onClose} extra={<Button loading={busy} onClick={() => void run(async () => {
    const truncated = await download("POST", "/rpt/datasets/" + dataset.dataset_id + "/export", dataset.name + ".csv", { filters: applied });
    message.success(truncated ? "已导出前 50,000 条数据" : "数据已导出");
  })}>导出 CSV</Button>}>
    <Filters value={draft} onChange={setDraft} fields={fields} />
    <div className="p5-toolbar p5-mt">
      <Button type="primary" onClick={() => {
        if (draft.some(f => !f.field || f.value === "" || f.value == null)) { message.error("请填写完整的筛选条件"); return; }
        setApplied(structuredClone(draft));
      }}>查询数据</Button>
      <Button onClick={() => { setDraft([]); setApplied([]); }}>重置条件</Button>
      <span className="p5-spacer" />
      <span className="p5-muted">{applied.length ? "已应用 " + applied.length + " 个筛选条件，" : ""}共 {num(data.data?.preview.total ?? 0)} 条</span>
      <Radio.Group value={mode} onChange={e => setMode(e.target.value)} optionType="button" options={[{ value: "TABLE", label: "明细表" }, { value: "BAR", label: "柱状图" }, { value: "LINE", label: "折线图" }, { value: "PIE", label: "饼图" }]} />
    </div>
    {data.error && <Alert type="error" showIcon message={biError(data.error, "报表数据暂未接入")} className="p5-mb" />}
    {mode === "TABLE" ? <>
      {data.data?.preview.truncated && <div className="p5-muted p5-mb">预览显示前 100 条，导出包含全部筛选结果。</div>}
      <DataView data={data.data?.preview} loading={data.loading} />
    </> : <>
      <div className="p5-toolbar">
        <label className="p5-inline">维度<Select style={{ width: 180 }} value={dim || undefined} options={fields} onChange={setDim} /></label>
        <label className="p5-inline">指标<Select style={{ width: 180 }} value={measure} options={[{ value: "*", label: "全部记录" }, ...numeric]} onChange={v => { setMeasure(v); if (v === "*") setAggregation("COUNT"); }} /></label>
        <label className="p5-inline">聚合方式<Select style={{ width: 130 }} value={aggregation} options={opts(AGG)} onChange={setAggregation} disabled={measure === "*"} /></label>
      </div>
      <div className="p5-report-chart"><Chart series={data.data?.chart?.series || []} type={mode} height={320} /></div>
      <Table<Row> size="small" rowKey="label" dataSource={data.data?.chart?.series || []} loading={data.loading} pagination={paginate()} columns={[
        { title: fields.find(f => f.value === dim)?.label || "维度", dataIndex: "label" },
        { title: (measure === "*" ? "记录数" : fields.find(f => f.value === measure)?.label || "") + "（" + AGG[aggregation] + "）", dataIndex: "value", align: "right", render: v => num(v) },
      ]} />
    </>}
  </Drawer>;
}
