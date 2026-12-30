import { useCallback, useEffect, useState } from "react";
import { Alert, Button, Drawer, Form, Input, Modal, Popconfirm, Radio, Select, Space, Table, message } from "antd";
import { api, describeError } from "../../api/client";
import { useAuth } from "../../auth/AuthContext";
import "../logs/p4.css";

type Row = Record<string, any>;
const fmtTime = (v: unknown) => (typeof v === "string" && v ? v.replace("T", " ").slice(0, 19) : "—");
const PROCESS: Record<string, string> = { LENGTH: "按长度切分", HEADING: "按标题段落切分", QA: "一问一答", WHOLE: "整篇不切分" };
const VIS: Record<string, string> = { PRIVATE: "私有", SPECIFIED: "指定用户组或空间", PUBLIC: "公开" };

export default function KbPage() {
  const { state } = useAuth();
  const canWrite = state.kind === "authenticated" && state.me.roles.includes("R6");
  const [kbs, setKbs] = useState<Row[]>([]);
  const [current, setCurrent] = useState<Row | null>(null);
  const [docs, setDocs] = useState<Row[]>([]);
  const [chunks, setChunks] = useState<Row[] | null>(null);
  const [hits, setHits] = useState<Row[] | null>(null);
  const [query, setQuery] = useState("高危命令");
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [form] = Form.useForm();
  const [uform] = Form.useForm();

  const loadDocs = useCallback(async (kb: Row) => {
    setDocs((await api.get<{ items: Row[] }>("/kb/" + kb.kb_id + "/docs")).items);
  }, []);
  const load = useCallback(async () => {
    setError("");
    try {
      const list = (await api.get<{ items: Row[] }>("/kb", { page: 1, page_size: 100 })).items;
      setKbs(list);
      const next = current ? list.find((k) => k.kb_id === current.kb_id) ?? list[0] ?? null : list[0] ?? null;
      setCurrent(next);
      if (next) await loadDocs(next);
    } catch (e) { setError(describeError(e)); }
  }, [current, loadDocs]);
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const select = async (kb: Row) => { setCurrent(kb); setHits(null); try { await loadDocs(kb); } catch (e) { message.error(describeError(e)); } };
  const create = async () => {
    const v = await form.validateFields();
    try {
      await api.post("/kb", { kb_name: v.kb_name, process_mode: v.process_mode, chunk_size: 500, overlap: 50, visibility: { mode: v.visibility, group_ids: v.visibility === "SPECIFIED" ? ["研判组"] : [], space_ids: [] }, data_level: "INTERNAL" });
      message.success("知识库已保存"); setAdding(false); form.resetFields(); await load();
    } catch (e) { message.error(describeError(e)); }
  };
  const upload = async () => {
    if (!current) return;
    const v = await uform.validateFields();
    try { const d = await api.post<Row>("/kb/" + current.kb_id + "/docs", { title: v.title, text: v.text }); message.success("文档处理完成，切片 " + d.chunk_count + " 段"); setUploading(false); uform.resetFields(); await loadDocs(current); await load(); }
    catch (e) { message.error(describeError(e)); }
  };
  const showChunks = async (d: Row) => { try { setChunks((await api.get<{ items: Row[] }>("/kb/docs/" + d.doc_id + "/chunks")).items); } catch (e) { message.error(describeError(e)); } };
  const removeDoc = async (d: Row) => { try { await api.del("/kb/docs/" + d.doc_id); message.success("文档已删除"); if (current) await loadDocs(current); } catch (e) { message.error(describeError(e)); } };
  const search = async () => {
    if (!current) return;
    try { setHits((await api.post<{ hits: Row[] }>("/kb/search", { kb_ids: [current.kb_id], query, top_k: 10 })).hits); }
    catch (e) { message.error(describeError(e)); }
  };

  return <div className="wb-surface">
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    <div className="wb-tools">
      <span>共 {kbs.length} 个知识库</span>
      {canWrite && <Button type="primary" style={{ marginLeft: "auto" }} onClick={() => setAdding(true)}>新建知识库</Button>}
    </div>
    <Table<Row> size="middle" rowKey="kb_id" dataSource={kbs} pagination={false} locale={{ emptyText: "暂无知识库" }}
      rowClassName={(k) => (current && k.kb_id === current.kb_id ? "ant-table-row-selected" : "")}
      columns={[
        { title: "知识库编号", dataIndex: "kb_id" },
        { title: "知识库名称", dataIndex: "kb_name", render: (v: string, k: Row) => <Button type="link" className="p4-link" onClick={() => void select(k)}>{v}</Button> },
        { title: "处理方式", dataIndex: "process_mode", render: (v: string) => PROCESS[v] ?? v },
        { title: "公开范围", dataIndex: "visibility", render: (v: Row) => VIS[v?.mode] ?? "—" },
        { title: "文档数", dataIndex: "doc_count", align: "right" },
        { title: "更新时间", dataIndex: "updated_at", render: fmtTime },
      ]} />
    {current && <div className="p4-section">
      <div className="wb-tools">
        <div className="p4-subtitle" style={{ margin: 0 }}>{current.kb_name} · 文档</div>
        {canWrite && <Button style={{ marginLeft: "auto" }} onClick={() => setUploading(true)}>上传文档</Button>}
      </div>
      <Table<Row> size="small" rowKey="doc_id" dataSource={docs} pagination={false} locale={{ emptyText: "暂无文档" }} columns={[
        { title: "文档编号", dataIndex: "doc_id" }, { title: "标题", dataIndex: "title" },
        { title: "切片数", dataIndex: "chunk_count", align: "right" },
        { title: "处理状态", dataIndex: "status", render: (v: string) => v === "READY" ? "处理完成" : v === "FAILED" ? <span className="status-abnormal">处理失败</span> : "处理中" },
        { title: "操作", key: "op", render: (_: unknown, d: Row) => <Space>
          <Button type="link" className="p4-link" onClick={() => void showChunks(d)}>查看切片</Button>
          {canWrite && <Popconfirm title="删除该文档？" onConfirm={() => void removeDoc(d)}><Button type="link" danger className="p4-link">删除文档</Button></Popconfirm>}
        </Space> }]} />
      <div className="p4-subtitle">检索测试</div>
      <div className="wb-tools">
        <Input aria-label="检索语句" value={query} onChange={(e) => setQuery(e.target.value)} onPressEnter={() => void search()} style={{ width: 320 }} />
        <Button onClick={() => void search()}>检索知识</Button>
      </div>
      {hits && <Table<Row> size="small" rowKey="chunk_id" dataSource={hits} pagination={false} locale={{ emptyText: "未检索到内容" }} columns={[
        { title: "切片编号", dataIndex: "chunk_id" }, { title: "来源", dataIndex: "source" }, { title: "内容", dataIndex: "content" }, { title: "相关度", dataIndex: "score", align: "right" }]} />}
    </div>}
    <Drawer title="文档切片" width={640} open={!!chunks} onClose={() => setChunks(null)}>
      <Table<Row> size="small" rowKey="chunk_id" dataSource={chunks ?? []} pagination={false} columns={[{ title: "序号", dataIndex: "seq", width: 64 }, { title: "内容", dataIndex: "content" }]} />
    </Drawer>
    <Modal title="新建知识库" open={adding} onCancel={() => setAdding(false)} onOk={() => void create()} okText="保存知识库" destroyOnHidden>
      <Form form={form} layout="vertical" initialValues={{ process_mode: "HEADING", visibility: "SPECIFIED" }}>
        <Form.Item name="kb_name" label="知识库名称" rules={[{ required: true, message: "知识库名称必填" }]}><Input /></Form.Item>
        <Form.Item name="process_mode" label="知识处理方式"><Select options={Object.entries(PROCESS).map(([value, l]) => ({ value, label: l }))} /></Form.Item>
        <Form.Item name="visibility" label="公开范围"><Radio.Group options={Object.entries(VIS).map(([value, l]) => ({ value, label: l }))} /></Form.Item>
      </Form>
    </Modal>
    <Modal title="上传文档" open={uploading} onCancel={() => setUploading(false)} onOk={() => void upload()} okText="上传文档" destroyOnHidden>
      <Form form={uform} layout="vertical">
        <Form.Item name="title" label="标题" rules={[{ required: true, message: "标题必填" }]}><Input /></Form.Item>
        <Form.Item name="text" label="文档内容" rules={[{ required: true, message: "文档内容必填" }]}><Input.TextArea rows={8} /></Form.Item>
      </Form>
    </Modal>
  </div>;
}
