import { useState } from "react";
import { Alert, Button, Drawer, Form, Image, Input, Modal, Select, Table, Upload } from "antd";
import type { UploadFile } from "antd";
import { api } from "../../api/client";
import { Act, Actions, all, Confirm, download, opts, paginate, time, upload, useLoad, useUser } from "./common";
import type { Row } from "./common";
import { AssetImage, useAssetUrl, biError, useBiAct as useAct } from "./Canvas";

const CATS: Record<string, string> = { BACKGROUND: "背景", ICON: "图标", BORDER: "边框", LOGO: "标志", OTHER: "其他" };
const size = (n: number) => n >= 1024 * 1024 ? (n / 1024 / 1024).toFixed(2) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";

export default function Materials() {
  const { admin } = useUser();
  const [category, setCategory] = useState<string>();
  const [keyword, setKeyword] = useState("");
  const [edit, setEdit] = useState<Row | null>(null);
  const [preview, setPreview] = useState<Row | null>(null);
  const [files, setFiles] = useState<UploadFile[]>([]);
  const [form] = Form.useForm();
  const { run, busy, message } = useAct();
  const list = useLoad(() => admin ? all("/vis/assets") : Promise.resolve([] as Row[]), [admin]);
  if (!admin) return <Alert type="info" showIcon message="当前账号无素材管理权限" />;
  const rows = (list.data || []).filter(a => (!category || a.category === category) && (!keyword.trim() || [a.name, ...(a.tags || [])].join(" ").toLowerCase().includes(keyword.trim().toLowerCase())));
  function start(a: Row) { setFiles([]); setEdit(a); }
  async function save() {
    await run(async () => {
      const v = await form.validateFields();
      if (edit?.asset_id) await api.put("/vis/assets/" + edit.asset_id, { name: v.name.trim(), category: v.category, tags: v.tags || [], row_version: edit.row_version });
      else {
        const actual = files.map(f => f.originFileObj || (f as any)).filter(Boolean) as File[];
        if (!actual.length) { message.error("请选择素材文件"); return; }
        await upload("POST", "/vis/assets", { files: actual }, { category: v.category, tags: v.tags || [], name: actual.length === 1 ? v.name : undefined });
      }
      setEdit(null); await list.reload(); message.success(edit?.asset_id ? "素材已保存" : "素材已上传");
    });
  }
  return <div className="p5-panel">
    <div className="p5-toolbar">
      <Input.Search allowClear placeholder="搜索素材名称或标签" value={keyword} onChange={e => setKeyword(e.target.value)} style={{ width: 280 }} />
      <Select allowClear placeholder="全部分类" value={category} onChange={setCategory} options={opts(CATS)} style={{ width: 150 }} />
      <span className="p5-spacer" />
      <Button type="primary" onClick={() => start({})}>上传素材</Button>
    </div>
    {list.error && <Alert type="error" showIcon message={biError(list.error, "素材数据暂未接入")} />}
    <Table<Row> rowKey="asset_id" size="middle" loading={list.loading} dataSource={rows} pagination={paginate()} scroll={{ x: 950 }} columns={[
      { title: "缩略图", key: "thumb", width: 100, render: (_, a) => <div className="p5-thumb"><AssetImage hash={a.current_sha256} alt={a.name} /></div> },
      { title: "素材名称", dataIndex: "name" },
      { title: "分类", dataIndex: "category", width: 90, render: v => CATS[v] || v },
      { title: "标签", dataIndex: "tags", width: 160, render: v => (v || []).join("、") || "—" },
      { title: "尺寸", key: "dim", width: 120, render: (_, a) => a.blob.width && a.blob.height ? a.blob.width + " × " + a.blob.height : "—" },
      { title: "大小", key: "size", width: 100, align: "right", render: (_, a) => size(a.blob.size) },
      { title: "引用数", dataIndex: "ref_count", width: 85, align: "right" },
      { title: "修改时间", dataIndex: "updated_at", width: 175, render: time },
      { title: "操作", key: "op", width: 270, fixed: "right", render: (_, a) => <Actions>
        <Act onClick={() => setPreview(a)}>预览</Act>
        <Act onClick={() => start(a)}>编辑</Act>
        <Upload accept=".png,.jpg,.jpeg,.gif,.webp,.svg" showUploadList={false} beforeUpload={f => { void run(async () => { await upload("POST", "/vis/assets/" + a.asset_id + "/replace", { file: f }, { row_version: a.row_version }); await list.reload(); }, "素材图片已替换"); return false; }}><Act onClick={() => {}}>替换图片</Act></Upload>
        <Confirm title="删除素材？" description={a.ref_count ? "该素材正在被大屏或模板引用。" : undefined} onConfirm={() => void run(async () => { await api.del("/vis/assets/" + a.asset_id, { row_version: a.row_version }); await list.reload(); }, "素材已删除")} />
      </Actions> },
    ]} />
    <Modal open={!!edit} title={edit?.asset_id ? "编辑素材" : "上传素材"} destroyOnHidden onCancel={() => setEdit(null)} onOk={() => void save()} okText={edit?.asset_id ? "保存素材" : "上传素材"} cancelText="取消" confirmLoading={busy} afterOpenChange={open => { if (open) { form.resetFields(); form.setFieldsValue({ name: edit?.name || "", category: edit?.category || category || "OTHER", tags: edit?.tags || [] }); } }}>
      <Form form={form} layout="vertical" preserve={false} initialValues={{ name: edit?.name || "", category: edit?.category || category || "OTHER", tags: edit?.tags || [] }}>
        {!edit?.asset_id && <Form.Item label="素材文件" required><Upload.Dragger multiple accept=".png,.jpg,.jpeg,.gif,.webp,.svg" fileList={files} beforeUpload={() => false} onChange={e => setFiles(e.fileList.slice(-20))}><p className="p5-upload-text">点击或拖拽图片到此处</p></Upload.Dragger></Form.Item>}
        {(edit?.asset_id || files.length <= 1) && <Form.Item name="name" label="素材名称" rules={edit?.asset_id ? [{ required: true, whitespace: true, message: "请输入素材名称" }, { max: 128 }] : [{ max: 128 }]}><Input placeholder="留空则使用文件名" /></Form.Item>}
        <Form.Item name="category" label="素材分类" rules={[{ required: true }]}><Select options={opts(CATS)} /></Form.Item>
        <Form.Item name="tags" label="标签"><Select mode="tags" tokenSeparators={[",", "，"]} placeholder="输入标签后按回车" /></Form.Item>
      </Form>
    </Modal>
    {preview && <MaterialPreview asset={preview} onClose={() => setPreview(null)} />}
  </div>;
}
function MaterialPreview({ asset, onClose }: { asset: Row; onClose: () => void }) {
  const url = useAssetUrl(asset.current_sha256);
  const { run } = useAct();
  return <Drawer open width={720} title={asset.name} onClose={onClose} extra={<Button onClick={() => void run(() => download("GET", "/vis/asset-blobs/" + asset.current_sha256, asset.name))}>下载素材</Button>}>
    <div className="p5-material-preview">{url && <Image src={url} alt={asset.name} />}</div>
    <div className="p5-section">引用位置</div>
    <Table<Row> size="small" rowKey="id" pagination={false} dataSource={asset.usages || []} columns={[
      { title: "类型", dataIndex: "type", width: 120, render: v => v === "TEMPLATE" ? "大屏模板" : "大屏实例" },
      { title: "名称", dataIndex: "name" },
    ]} />
  </Drawer>;
}
