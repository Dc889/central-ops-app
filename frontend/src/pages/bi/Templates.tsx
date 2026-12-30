import { runtimeError } from "../workbench/runtimeError";
import { useEffect, useState } from "react";
import { Alert, Button, Drawer, Form, Input, InputNumber, Modal, Select, Space, Table, Upload } from "antd";
import { api } from "../../api/client";
import { Act, Actions, all, Confirm, download, paginate, Status, time, upload, useLoad, useUser } from "./common";
import type { Row } from "./common";
import Canvas, { DATA_WIDGETS, WIDGET_TYPES, biError, useBiAct as useAct } from "./Canvas";

const TS: Record<string, string> = { DRAFT: "草稿", PUBLISHED: "已发布", DISABLED: "已停用" };
const SS: Record<string, string> = { UNBOUND: "待绑定", READY: "可投放", DISABLED: "已停用" };
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

export default function Templates() {
  const { admin } = useUser();
  const [keyword, setKeyword] = useState("");
  const [editor, setEditor] = useState<Row | null>(null);
  const [publish, setPublish] = useState<Row | null>(null);
  const [screenName, setScreenName] = useState("");
  const [view, setView] = useState<Row | null>(null);
  const [bind, setBind] = useState<Row | null>(null);
  const { run, busy, message } = useAct();
  const list = useLoad(async () => ({ templates: await all("/vis/templates"), screens: await all("/vis/screens") }), []);
  const reload = () => list.reload();
  const action = (path: string, body: Row, msg: string) => run(async () => { await api.post(path, body); await reload(); }, msg);
  const filter = (s: string) => s.toLowerCase().includes(keyword.trim().toLowerCase());

  return <div className="p5-panel">
    <div className="p5-toolbar">
      <Input.Search allowClear placeholder="搜索模板或大屏名称" value={keyword} onChange={e => setKeyword(e.target.value)} style={{ width: 280 }} />
      <span className="p5-spacer" />
      {admin && <Upload accept=".zip" showUploadList={false} beforeUpload={f => {
        void run(async () => {
          const r: Row = await upload("POST", "/vis/templates/import", { package: f });
          await reload();
          message.success(r.unbound.length ? "模板已导入，" + r.unbound.length + " 个组件待绑定数据源" : "模板已导入");
        });
        return false;
      }}><Button>导入模板</Button></Upload>}
      {admin && <Button type="primary" onClick={() => setEditor({ name: "", width: 1920, height: 1080, category: "算力运行", background: { color: "#0b1728" }, widgets: [] })}>新建模板</Button>}
    </div>
    {list.error && <Alert type="error" showIcon message={biError(list.error, "模板数据暂未接入")} />}
    <Table<Row> rowKey="template_id" size="middle" loading={list.loading} dataSource={(list.data?.templates || []).filter(t => filter(t.name))} pagination={paginate()} tableLayout="fixed" scroll={{ x: 1025 }} columns={[
      { title: "模板名称", dataIndex: "name", width: 150 },
      { title: "分类", dataIndex: "category", width: 85 },
      { title: "画布", key: "size", width: 95, render: (_, r) => r.width + " × " + r.height },
      { title: "组件数", key: "widgets", width: 65, align: "right", render: (_, r) => r.widgets.length },
      { title: "版本", dataIndex: "template_version", width: 55, render: v => "V" + v },
      { title: "状态", dataIndex: "status", width: 70, render: v => <Status map={TS} value={v} /> },
      { title: "修改时间", dataIndex: "updated_at", width: 155, render: time },
      { title: "操作", key: "op", width: 350, render: (_, r) => <Actions>
        <Act onClick={() => setView({ title: r.name, doc: r, template: true })}>预览</Act>
        {admin && <>
          <Act onClick={() => setEditor(clone(r))}>编辑</Act>
          {r.status === "DRAFT" && <Act onClick={() => void action("/vis/templates/" + r.template_id + "/publish", { row_version: r.row_version }, "模板已发布")}>发布模板</Act>}
          {r.status === "PUBLISHED" && <Act onClick={() => { setPublish(r); setScreenName(r.name); }}>使用此模板</Act>}
          {r.status === "PUBLISHED" && <Act onClick={() => void action("/vis/templates/" + r.template_id + "/disable", { row_version: r.row_version }, "模板已停用")}>停用</Act>}
          {r.status === "DISABLED" && <Act onClick={() => void action("/vis/templates/" + r.template_id + "/enable", { row_version: r.row_version }, "模板已启用")}>启用</Act>}
          <Act onClick={() => void run(() => download("GET", "/vis/templates/" + r.template_id + "/export", r.name + ".zip"))}>导出</Act>
          <Confirm title="删除模板？" description="已投放的大屏保留原有内容。" onConfirm={() => void run(async () => { await api.del("/vis/templates/" + r.template_id, { row_version: r.row_version }); await reload(); }, "模板已删除")} />
        </>}
      </Actions> },
    ]} />

    <div className="p5-section">大屏实例</div>
    <Table<Row> rowKey="screen_id" size="middle" loading={list.loading} dataSource={(list.data?.screens || []).filter(t => filter(t.name))} pagination={paginate()} scroll={{ x: 850 }} columns={[
      { title: "大屏名称", dataIndex: "name" },
      { title: "来源模板", key: "tpl", render: (_, r) => (list.data?.templates.find(t => t.template_id === r.template_id)?.name || "模板已删除") + " / V" + r.source_template_version },
      { title: "状态", dataIndex: "status", width: 100, render: v => <Status map={SS} value={v} bad={["UNBOUND"]} /> },
      { title: "演示舱引用", dataIndex: "cockpit_count", width: 120, align: "right" },
      { title: "操作", key: "op", width: 300, render: (_, r) => <Actions>
        {admin && <Act onClick={() => setView({ title: r.name, doc: r.snapshot, screen_id: r.screen_id })}>预览</Act>}
        {admin && r.status === "UNBOUND" && <Act onClick={() => setBind(r)}>绑定数据源</Act>}
        {admin && r.status === "READY" && <Act onClick={() => void action("/vis/screens/" + r.screen_id + "/disable", { row_version: r.row_version }, "大屏已停用")}>停用</Act>}
        {admin && r.status === "DISABLED" && <Act onClick={() => void action("/vis/screens/" + r.screen_id + "/enable", { row_version: r.row_version }, "大屏已启用")}>启用</Act>}
        {admin && <Confirm title="删除大屏实例？" onConfirm={() => void run(async () => { await api.del("/vis/screens/" + r.screen_id, { row_version: r.row_version }); await reload(); }, "大屏已删除")} />}
      </Actions> },
    ]} />

    <Modal open={!!publish} title="使用此模板" okText="生成大屏" cancelText="取消" destroyOnHidden confirmLoading={busy} onCancel={() => setPublish(null)}
      onOk={() => void run(async () => {
        if (!screenName.trim()) throw new Error("请输入大屏名称");
        await api.post("/vis/templates/" + publish!.template_id + "/screens", { name: screenName.trim() });
        setPublish(null); await reload();
      }, "大屏已生成")}><Form layout="vertical"><Form.Item label="大屏名称" required><Input value={screenName} maxLength={128} onChange={e => setScreenName(e.target.value)} /></Form.Item></Form></Modal>
    {editor && <TemplateEditor initial={editor} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); void reload(); }} />}
    {view && <Preview view={view} onClose={() => setView(null)} />}
    {bind && <Rebind screen={bind} onClose={() => { setBind(null); void reload(); }} />}
  </div>;
}

function useWidgetData(doc: Row, enabled = true) {
  const [data, setData] = useState<Row>({});
  const key = JSON.stringify((doc.widgets || []).filter((w: Row) => DATA_WIDGETS.includes(w.type)).map((w: Row) => [w.component_id, w.binding]));
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const entries = JSON.parse(key) as [string, Row | null][];
    void Promise.all(entries.map(async ([id, b]) => {
      if (!b) return [id, { error: "待绑定数据源" }];
      try { return [id, await api.post("/vis/query/widget-try", { source_id: b.source_id, query: b.query, params: b.params || {} })]; }
      catch (e: any) { return [id, { error: runtimeError(e) }]; }
    })).then(r => { if (live) setData(Object.fromEntries(r)); });
    return () => { live = false; };
  }, [key, enabled]);
  return data;
}
function Preview({ view, onClose }: { view: Row; onClose: () => void }) {
  const { admin } = useUser();
  const data = useWidgetData(view.doc, !!view.template && admin);
  const screen = useLoad<Row>(() => view.screen_id ? api.get("/vis/screens/" + view.screen_id + "/data") : Promise.resolve({ widgets: {} }), [view.screen_id]);
  return <Drawer open title={view.title} width="85%" onClose={onClose} destroyOnHidden>
    {screen.error && <Alert type="error" message={biError(screen.error, "大屏数据暂未接入")} />}
    <div className="p5-preview"><Canvas doc={view.doc} data={view.screen_id ? screen.data?.widgets || {} : data} /></div>
  </Drawer>;
}

function useSources() {
  return useLoad(async () => {
    const sources = await all("/vis/datasources");
    const tables: Record<string, Row[]> = {};
    await Promise.all(sources.map(async s => { tables[s.source_id] = (await api.get<Row>("/vis/datasources/" + s.source_id + "/tables")).tables; }));
    return { sources, tables };
  }, []);
}

function BindingEditor({ binding, onChange, sourceData }: { binding: Row | null; onChange: (b: Row | null) => void; sourceData: { sources: Row[]; tables: Record<string, Row[]> } | null }) {
  const [query, setQuery] = useState(binding?.query || "");
  useEffect(() => setQuery(binding?.query || ""), [binding?.query, binding?.source_id]);
  if (!sourceData) return null;
  const src = sourceData.sources.find(s => s.source_id === binding?.source_id);
  const tables = src ? sourceData.tables[src.source_id] || [] : [];
  const table = tables.find(t => t.default_query === binding?.query) || tables.find(t => binding?.query && binding.query.includes("FROM " + t.name)) || tables[0];
  const cols: Row[] = table?.columns || [];
  const change = (patch: Row) => binding && onChange({ ...binding, ...patch });
  return <div className="p5-stack">
    <label>数据源<Select allowClear placeholder="选择连接成功的数据源" value={binding?.source_id} options={sourceData.sources.filter(s => s.conn_status === "SUCCESS" || s.source_id === binding?.source_id).map(s => ({ value: s.source_id, label: s.name + (s.conn_status === "SUCCESS" ? "" : "（未连接）") }))}
      onChange={id => {
        if (!id) { onChange(null); return; }
        const t = sourceData.tables[id]?.[0];
        const columns: Row[] = t?.columns || [];
        const dim = columns.find(c => !["INTEGER", "DECIMAL"].includes(c.type)) || columns[0];
        const measure = columns.find(c => ["INTEGER", "DECIMAL"].includes(c.type) && c.name !== "id") || columns.find(c => ["INTEGER", "DECIMAL"].includes(c.type));
        const s = sourceData.sources.find(x => x.source_id === id)!;
        onChange({ source_id: id, query: t?.default_query || s.default_query, params: {}, dimension: dim?.name || "", measure: measure?.name || "*", agg: measure ? "SUM" : "COUNT" });
      }} /></label>
    {binding && <>
      <label>数据表<Select value={table?.name} options={tables.map(t => ({ value: t.name, label: t.label + "（" + t.name + "）" }))} onChange={name => {
        const t = tables.find(x => x.name === name)!;
        const dim = t.columns.find((c: Row) => !["INTEGER", "DECIMAL"].includes(c.type)) || t.columns[0];
        const measure = t.columns.find((c: Row) => ["INTEGER", "DECIMAL"].includes(c.type) && c.name !== "id");
        change({ query: t.default_query, dimension: dim?.name || "", measure: measure?.name || "*", agg: measure ? "SUM" : "COUNT" });
      }} /></label>
      <label>查询语句<Input.TextArea className="p5-code" rows={3} value={query} onChange={e => setQuery(e.target.value)} onBlur={() => change({ query })} /></label>
      <label>维度字段<Select allowClear value={binding.dimension || undefined} options={cols.map(c => ({ value: c.name, label: c.label + "（" + c.name + "）" }))} onChange={v => change({ dimension: v || "" })} /></label>
      <label>数值字段<Select allowClear value={binding.measure || undefined} options={[{ value: "*", label: "全部记录" }, ...cols.map(c => ({ value: c.name, label: c.label + "（" + c.name + "）" }))]} onChange={v => change({ measure: v || "" })} /></label>
      <label>聚合方式<Select value={binding.agg || "SUM"} options={[{ value: "SUM", label: "求和" }, { value: "AVG", label: "平均值" }, { value: "MIN", label: "最小值" }, { value: "MAX", label: "最大值" }, { value: "COUNT", label: "计数" }, { value: "NONE", label: "不聚合" }]} onChange={v => change({ agg: v })} /></label>
    </>}
  </div>;
}

function uid() { return "WC-" + crypto.randomUUID(); }

function TemplateEditor({ initial, onClose, onSaved }: { initial: Row; onClose: () => void; onSaved: () => void }) {
  const [doc, setDoc] = useState<Row>(() => clone(initial));
  const [selected, setSelected] = useState<string | null>(initial.widgets?.[0]?.component_id || null);
  const sourceData = useSources();
  const assets = useLoad(() => all("/vis/assets"), []);
  const data = useWidgetData(doc);
  const { run, busy } = useAct();
  const w: Row | undefined = doc.widgets.find((x: Row) => x.component_id === selected);
  const update = (id: string, fn: (w: Row) => Row) => setDoc(d => ({ ...d, widgets: d.widgets.map((x: Row) => x.component_id === id ? fn(x) : x) }));
  const style = (patch: Row) => w && update(w.component_id, x => ({ ...x, style: { ...x.style, ...patch } }));
  const assetOptions = (assets.data || []).map(a => ({ value: a.current_sha256, label: a.name }));
  // 已替换素材的历史版本仍可保留在原组件中。
  for (const h of [doc.background?.sha256, ...doc.widgets.map((x: Row) => x.style?.sha256)]) {
    if (h && !assetOptions.some(o => o.value === h)) assetOptions.push({ value: h, label: "素材历史版本" });
  }
  function add(type: string) {
    const id = uid();
    const small = ["METRIC", "TEXT", "TIME"].includes(type);
    const ww = Math.min(doc.width, small ? 440 : 720), hh = Math.min(doc.height, small ? (type === "TEXT" || type === "TIME" ? 80 : 160) : 400);
    const offset = (doc.widgets.length % 8) * 30;
    const image = assets.data?.[0];
    const widget = { component_id: id, type, binding: null, style: { title: WIDGET_TYPES[type], ...(type === "TEXT" ? { text: "文本内容", fontSize: 32 } : {}), ...(type === "IMAGE" && image ? { sha256: image.current_sha256 } : {}) },
      rect: { x: Math.min(offset, doc.width - ww), y: Math.min(offset, doc.height - hh), w: ww, h: hh } };
    setDoc(d => ({ ...d, widgets: [...d.widgets, widget] }));
    setSelected(id);
  }
  function duplicate() {
    if (!w) return;
    const id = uid();
    const copy = { ...clone(w), component_id: id, rect: { ...w.rect, x: Math.max(0, Math.min(doc.width - w.rect.w, w.rect.x + 20)), y: Math.max(0, Math.min(doc.height - w.rect.h, w.rect.y + 20)) } };
    setDoc(d => ({ ...d, widgets: [...d.widgets, copy] })); setSelected(id);
  }
  function remove() {
    if (!w) return;
    setDoc(d => ({ ...d, widgets: d.widgets.filter((x: Row) => x.component_id !== w.component_id) })); setSelected(null);
  }
  async function save() {
    await run(async () => {
      if (!doc.name?.trim()) throw new Error("请输入模板名称");
      const body: Row = { name: doc.name.trim(), category: doc.category || "", width: doc.width, height: doc.height, background: doc.background || { color: "#0b1728" }, widgets: doc.widgets };
      if (initial.cover !== undefined) body.cover = initial.cover;
      if (doc.template_id) await api.put("/vis/templates/" + doc.template_id, { ...body, row_version: doc.row_version });
      else await api.post("/vis/templates", body);
      onSaved();
    }, "模板已保存");
  }
  return <Drawer open title={doc.template_id ? "编辑模板" : "新建模板"} width="94%" onClose={onClose} maskClosable={false} destroyOnHidden
    extra={<Space><Button onClick={onClose}>取消</Button><Button type="primary" loading={busy} onMouseDown={e => { (document.activeElement as HTMLElement | null)?.blur(); void e; }} onClick={() => setTimeout(() => void save(), 0)}>保存模板</Button></Space>}>
    <div className="p5-toolbar p5-editor-head">
      <Input aria-label="模板名称" placeholder="模板名称" maxLength={128} value={doc.name} onChange={e => setDoc(d => ({ ...d, name: e.target.value }))} style={{ width: 260 }} />
      <Input aria-label="模板分类" placeholder="模板分类" maxLength={64} value={doc.category} onChange={e => setDoc(d => ({ ...d, category: e.target.value }))} style={{ width: 140 }} />
      <Select aria-label="画布尺寸" value={doc.width + "x" + doc.height} style={{ width: 150 }}
        options={Array.from(new Set(["1920x1080", "1280x720", "2560x1080", "3840x2160", doc.width + "x" + doc.height])).map(v => ({ value: v, label: v.replace("x", " × ") }))}
        onChange={v => { const [width, height] = v.split("x").map(Number); setDoc(d => ({ ...d, width, height, widgets: d.widgets.map((x: Row) => ({ ...x, rect: { x: Math.round(x.rect.x * width / d.width), y: Math.round(x.rect.y * height / d.height), w: Math.max(20, Math.floor(x.rect.w * width / d.width)), h: Math.max(20, Math.floor(x.rect.h * height / d.height)) } })) })); }} />
      <label className="p5-inline">背景色<input type="color" value={doc.background?.color || "#0b1728"} onChange={e => setDoc(d => ({ ...d, background: { ...d.background, color: e.target.value } }))} /></label>
      <Select aria-label="背景图片" allowClear placeholder="背景图片" style={{ width: 180 }} value={doc.background?.sha256 || undefined} options={assetOptions}
        onChange={v => setDoc(d => { const background = { ...d.background }; if (v) background.sha256 = v; else delete background.sha256; return { ...d, background }; })} />
      <span className="p5-spacer" />
      <Select aria-label="添加组件" placeholder="添加组件" value={null} style={{ width: 150 }} options={Object.entries(WIDGET_TYPES).map(([value, label]) => ({ value, label }))} onChange={add} />
    </div>
    {(sourceData.error || assets.error) && <Alert type="error" showIcon message={biError(sourceData.error || assets.error, "数据源或素材暂未接入")} />}
    <div className="p5-editor">
      <aside className="p5-layers">
        <div className="p5-subhead">组件列表</div>
        {doc.widgets.map((x: Row) => <button key={x.component_id} type="button" className={x.component_id === selected ? "active" : ""} onClick={() => setSelected(x.component_id)}>{x.style?.title || WIDGET_TYPES[x.type]}<small>{WIDGET_TYPES[x.type]}</small></button>)}
        {!doc.widgets.length && <div className="p5-empty">暂无组件</div>}
      </aside>
      <div className="p5-editor-canvas"><Canvas doc={doc} data={data} selected={selected} onSelect={setSelected} onMove={(id, rect) => update(id, x => ({ ...x, rect }))} /></div>
      <aside className="p5-props">
        {w ? <div className="p5-stack" key={w.component_id}>
          <div className="p5-subhead">{WIDGET_TYPES[w.type]}<span className="p5-spacer" /><Act onClick={duplicate}>复制</Act><Act onClick={remove}>移除</Act></div>
          <label>组件标题<Input value={w.style?.title || ""} onChange={e => style({ title: e.target.value })} /></label>
          <div className="p5-grid2">{(["x", "y", "w", "h"] as const).map((k, i) => <label key={k}>{["横向位置", "纵向位置", "宽度", "高度"][i]}<InputNumber style={{ width: "100%" }} min={k === "w" || k === "h" ? 20 : 0} max={k === "x" || k === "w" ? doc.width : doc.height} value={w.rect[k]} onChange={v => { if (v != null) update(w.component_id, x => ({ ...x, rect: { ...x.rect, [k]: v } })); }} /></label>)}</div>
          {w.type === "TEXT" && <><label>文本内容<Input.TextArea rows={3} value={w.style?.text || ""} onChange={e => style({ text: e.target.value })} /></label><label>字号<InputNumber min={10} max={160} value={w.style?.fontSize || 28} onChange={v => style({ fontSize: v || 28 })} /></label><label className="p5-inline">文字颜色<input type="color" value={w.style?.color || "#ffffff"} onChange={e => style({ color: e.target.value })} /></label></>}
          {w.type === "IMAGE" && <label>图片素材<Select value={w.style?.sha256} options={assetOptions} onChange={v => style({ sha256: v })} /></label>}
          {DATA_WIDGETS.includes(w.type) && <BindingEditor binding={w.binding} sourceData={sourceData.data} onChange={b => update(w.component_id, x => ({ ...x, binding: b }))} />}
        </div> : <div className="p5-empty">请选择组件</div>}
      </aside>
    </div>
  </Drawer>;
}

function Rebind({ screen, onClose }: { screen: Row; onClose: () => void }) {
  const sourceData = useSources();
  const current = useLoad<Row>(() => api.get("/vis/screens/" + screen.screen_id), [screen.screen_id]);
  const [selected, setSelected] = useState("");
  const [binding, setBinding] = useState<Row | null>(null);
  const { run, busy } = useAct();
  const pending: Row[] = (current.data?.snapshot.widgets || []).filter((w: Row) => DATA_WIDGETS.includes(w.type) && !w.binding);
  const active = pending.find(w => w.component_id === selected) || pending[0];
  return <Modal open title={"绑定数据源 - " + screen.name} onCancel={onClose} footer={<><Button onClick={onClose}>关闭</Button><Button type="primary" loading={busy} disabled={!active || !binding} onClick={() => setTimeout(() => void run(async () => {
    await api.put("/vis/bindings", { ...binding, params: binding?.params || {}, owner_type: "SCREEN", owner_id: screen.screen_id, component_id: active.component_id, row_version: current.data!.row_version });
    setBinding(null); setSelected(""); await current.reload();
  }, "数据源已绑定"), 0)}>保存绑定</Button></>}>
    {current.error && <Alert type="error" message={biError(current.error, "大屏数据暂未接入")} />}
    {active ? <div className="p5-stack"><label>待绑定组件<Select style={{ width: "100%" }} value={active.component_id} options={pending.map(w => ({ value: w.component_id, label: w.style?.title || WIDGET_TYPES[w.type] }))} onChange={v => { setSelected(v); setBinding(null); }} /></label>
      <BindingEditor key={active.component_id} binding={binding} onChange={setBinding} sourceData={sourceData.data} /></div> : <div className="p5-empty">全部组件已绑定数据源</div>}
  </Modal>;
}
