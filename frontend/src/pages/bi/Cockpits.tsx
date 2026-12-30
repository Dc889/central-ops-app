import { useEffect, useState } from "react";
import { Alert, Button, ConfigProvider, DatePicker, Drawer, Form, Input, InputNumber, Select, Space, Spin, Table, theme } from "antd";
import { createPortal } from "react-dom";
import { api } from "../../api/client";
import { runtimeError } from "../workbench/runtimeError";
import ExistingCockpit from "../workbench/Cockpit";
import { Act, Actions, all, Confirm, opts, paginate, Status, time, useAct, useLoad, useUser } from "./common";
import type { Row } from "./common";
import Canvas, { AssetsProvider, DATA_WIDGETS } from "./Canvas";

const LAYOUTS: Record<string, string> = { SINGLE: "单屏轮播", SPLIT: "双屏并列", MAIN_TWO: "三屏组合", GRID4: "四屏宫格" };
const CAPACITY: Record<string, number> = { SINGLE: 1, SPLIT: 2, MAIN_TWO: 3, GRID4: 4 };
const GS: Record<string, string> = { ACTIVE: "有效", EXPIRED: "已过期", REVOKED: "已撤销" };

export default function Cockpits() {
  const { admin, has } = useUser();
  const guest = has("R8");
  const [edit, setEdit] = useState<Row | null>(null);
  const [grantId, setGrantId] = useState<string | null>(null);
  const [play, setPlay] = useState<string | null>(null);
  const [manage, setManage] = useState(false);
  const { run } = useAct(runtimeError);
  const list = useLoad(async () => {
    if (guest) return { playable: [] as Row[], managed: [] as Row[], screens: [] as Row[], subjects: { users: [], groups: [], businesses: [] } as Row };
    const playable = await api.get<Row[]>("/play/cockpits");
    if (!admin) return { playable, managed: [] as Row[], screens: [] as Row[], subjects: { users: [], groups: [], businesses: [] } as Row };
    const [managed, screens, subjects] = await Promise.all([all("/vis/cockpits"), all("/vis/screens"), api.get<Row>("/vis/play-subjects")]);
    return { playable, managed, screens, subjects };
  }, [admin, guest], runtimeError);
  const rows = admin ? list.data?.managed || [] : list.data?.playable || [];
  const allowed = new Set((list.data?.playable || []).map(k => k.cockpit_id));
  const grant = list.data?.managed.find(k => k.cockpit_id === grantId);
  return <div className="p5-panel p5-cockpit-home">
    <div className="p5-toolbar">
      {admin && <Button type="primary" onClick={() => setEdit({})}>新建演示舱</Button>}
      {admin && <Button onClick={() => setManage(v => !v)}>{manage ? "收起演示舱配置" : "展开演示舱配置"}</Button>}
      <span className="p5-spacer" />
      <Button onClick={() => void list.reload()}>刷新列表</Button>
    </div>
    {list.error && list.error !== "运行数据暂未接入" && <Alert type="info" showIcon message={list.error} />}
    {(manage || !admin) ? <Table<Row> className="p5-mb" rowKey="cockpit_id" size="middle" loading={list.loading} dataSource={rows} pagination={paginate()} columns={[
      { title: "演示舱名称", dataIndex: "name" },
      { title: "显示布局", dataIndex: "layout", render: v => LAYOUTS[v] || v },
      { title: "大屏数量", key: "count", align: "right", render: (_, k) => k.items?.length ?? k.screen_count },
      { title: "轮播间隔", dataIndex: "interval_sec", align: "right", render: v => v + " 秒" },
      ...(admin ? [{ title: "授权对象", key: "grants", render: (_: unknown, k: Row) => k.grants.filter((g: Row) => g.status === "ACTIVE").map((g: Row) => g.subject_name).join("、") || "—" }] : []),
      { title: "操作", key: "op", width: 300, render: (_, k) => <Actions>
        {allowed.has(k.cockpit_id) && <Act onClick={() => setPlay(k.cockpit_id)}>进入演示舱</Act>}
        {admin && <><Act onClick={() => setEdit(k)}>编辑</Act><Act onClick={() => setGrantId(k.cockpit_id)}>查看授权</Act>
          <Confirm title="删除演示舱？" onConfirm={() => void run(async () => { await api.del("/vis/cockpits/" + k.cockpit_id, { row_version: k.row_version }); await list.reload(); }, "演示舱已删除")} /></>}
      </Actions> },
    ]} /> :
    <div className="p5-cockpit-list">{rows.map(k => <div key={k.cockpit_id}>
      <strong>{k.name}</strong><span>{LAYOUTS[k.layout]}</span><span>{k.items?.length ?? k.screen_count} 块大屏</span>
      {allowed.has(k.cockpit_id) && <Act onClick={() => setPlay(k.cockpit_id)}>进入演示舱</Act>}
    </div>)}</div>}
    {!(manage && admin) && <ExistingCockpit />}
    {edit && list.data && <CockpitEditor initial={edit} screens={list.data.screens} subjects={list.data.subjects} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); void list.reload(); }} />}
    {grant && list.data && <GrantDrawer cockpit={grant} subjects={list.data.subjects} onClose={() => setGrantId(null)} reload={list.reload} />}
    {play && <Player id={play} onClose={() => { setPlay(null); void list.reload(); }} />}
  </div>;
}

function CockpitEditor({ initial, screens, subjects, onClose, onSaved }: { initial: Row; screens: Row[]; subjects: Row; onClose: () => void; onSaved: () => void }) {
  const [form] = Form.useForm();
  const { run, busy } = useAct(runtimeError);
  const { uid } = useUser();
  const active = (initial.grants || []).filter((g: Row) => g.status === "ACTIVE");
  const initialValues = {
    name: initial.name || "", layout: initial.layout || "SINGLE", interval_sec: initial.interval_sec || 30, transition: initial.transition || "NONE",
    screens: initial.items?.map((i: Row) => i.screen_id) || [],
    grants: initial.cockpit_id ? active.map((g: Row) => g.subject_type + ":" + g.subject_id) : uid ? ["USER:" + uid] : [],
  };
  const subjectOptions = [
    { label: "用户", options: (subjects.users || []).map((u: Row) => ({ value: "USER:" + u.user_id, label: u.name })) },
    { label: "用户组", options: (subjects.groups || []).map((g: Row) => ({ value: "GROUP:" + g.group_id, label: g.name })) },
  ];
  function move(i: number, delta: number) {
    const a = [...(form.getFieldValue("screens") || [])]; const j = i + delta;
    if (j < 0 || j >= a.length) return;
    [a[i], a[j]] = [a[j], a[i]]; form.setFieldValue("screens", a);
  }
  return <Drawer open width={640} title={initial.cockpit_id ? "编辑演示舱" : "新建演示舱"} onClose={onClose} maskClosable={false} extra={<Space><Button onClick={onClose}>取消</Button><Button type="primary" loading={busy} onClick={() => void run(async () => {
    const v = await form.validateFields();
    const grants = v.grants.map((key: string) => {
      const old = active.find((g: Row) => g.subject_type + ":" + g.subject_id === key);
      if (old) return old;
      const i = key.indexOf(":"); return { subject_type: key.slice(0, i), subject_id: key.slice(i + 1), valid_to: null };
    });
    const body = { name: v.name.trim(), layout: v.layout, interval_sec: v.interval_sec, transition: v.transition, items: v.screens.map((id: string) => {
      const old = initial.items?.find((i: Row) => i.screen_id === id);
      return old?.interval_sec ? { screen_id: id, interval_sec: old.interval_sec } : { screen_id: id };
    }), grants };
    if (initial.cockpit_id) await api.put("/vis/cockpits/" + initial.cockpit_id, { ...body, row_version: initial.row_version });
    else await api.post("/vis/cockpits", body);
    onSaved();
  }, "演示舱已保存")}>保存演示舱</Button></Space>}>
    <Form form={form} layout="vertical" initialValues={initialValues}>
      <Form.Item name="name" label="演示舱名称" rules={[{ required: true, whitespace: true, message: "请输入演示舱名称" }]}><Input maxLength={128} /></Form.Item>
      <Form.Item name="layout" label="显示布局" rules={[{ required: true }]}><Select options={opts(LAYOUTS)} /></Form.Item>
      <Form.Item name="interval_sec" label="轮播间隔（秒）" rules={[{ required: true }]}><InputNumber min={5} max={3600} precision={0} style={{ width: "100%" }} /></Form.Item>
      <Form.Item name="transition" label="切换效果" rules={[{ required: true }]}><Select options={[{ value: "NONE", label: "无" }, { value: "FADE", label: "淡入" }]} /></Form.Item>
      <Form.Item name="screens" label="投放画面" rules={[{ required: true, type: "array", min: 1, message: "请选择大屏" }]}><Select mode="multiple" placeholder="选择可投放的大屏" optionFilterProp="label" options={screens.filter(s => s.status === "READY").map(s => ({ value: s.screen_id, label: s.name }))} /></Form.Item>
      <Form.Item noStyle shouldUpdate>{({ getFieldValue }) => <div className="p5-order">{(getFieldValue("screens") || []).map((id: string, i: number, a: string[]) => <div key={id}>
        <span>{i + 1}. {screens.find(s => s.screen_id === id)?.name || id}</span><span className="p5-spacer" />
        <Button type="link" size="small" disabled={i === 0} onClick={() => move(i, -1)}>上移</Button><Button type="link" size="small" disabled={i === a.length - 1} onClick={() => move(i, 1)}>下移</Button>
      </div>)}</div>}</Form.Item>
      <Form.Item name="grants" label="授权对象" rules={[{ required: true, type: "array", min: 1, message: "请选择授权用户或用户组" }]}><Select mode="multiple" optionFilterProp="label" options={subjectOptions} /></Form.Item>
    </Form>
  </Drawer>;
}

function GrantDrawer({ cockpit, subjects, onClose, reload }: { cockpit: Row; subjects: Row; onClose: () => void; reload: () => Promise<void> }) {
  const [form] = Form.useForm();
  const { run, busy } = useAct(runtimeError);
  return <Drawer open width={680} title={"查看授权 - " + cockpit.name} onClose={onClose}>
    <Table<Row> size="small" rowKey="grant_id" pagination={false} dataSource={cockpit.grants} columns={[
      { title: "授权对象", dataIndex: "subject_name" },
      { title: "类型", dataIndex: "subject_type", render: v => v === "USER" ? "用户" : "用户组" },
      { title: "有效期至", dataIndex: "valid_to", render: v => v ? time(v) : "长期有效" },
      { title: "状态", dataIndex: "status", render: v => <Status map={GS} value={v} /> },
      { title: "操作", key: "op", render: (_, g) => g.status === "ACTIVE" ? <Confirm title="撤销该授权？" onConfirm={() => void run(async () => { await api.post("/vis/cockpit-grants/" + g.grant_id + "/revoke", { row_version: g.row_version }); await reload(); }, "授权已撤销")}>撤销授权</Confirm> : null },
    ]} />
    <div className="p5-section">添加授权</div>
    <Form form={form} layout="vertical">
      <Form.Item name="subject" label="授权对象" rules={[{ required: true, message: "请选择授权对象" }]}><Select showSearch optionFilterProp="label" options={[
        ...(subjects.users || []).map((u: Row) => ({ value: "USER:" + u.user_id, label: u.name })),
        ...(subjects.groups || []).map((g: Row) => ({ value: "GROUP:" + g.group_id, label: g.name + "（用户组）" })),
      ]} /></Form.Item>
      <Form.Item name="valid_to" label="有效期至"><DatePicker showTime style={{ width: "100%" }} placeholder="不填则长期有效" /></Form.Item>
      <Button loading={busy} onClick={() => void run(async () => {
        const v = await form.validateFields(); const i = v.subject.indexOf(":");
        await api.post("/vis/cockpits/" + cockpit.cockpit_id + "/grants", { subject_type: v.subject.slice(0, i), subject_id: v.subject.slice(i + 1), valid_to: v.valid_to ? v.valid_to.toISOString() : null });
        form.resetFields(); await reload();
      }, "授权已添加")}>添加授权</Button>
    </Form>
  </Drawer>;
}

function Player({ id, onClose }: { id: string; onClose: () => void }) {
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [cockpit, setCockpit] = useState<Row | null>(null);
  const [index, setIndex] = useState(0);
  const [data, setData] = useState<Row>({});
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState(true);
  const [filter, setFilter] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let live = true;
    api.post<Row>("/play/cockpits/" + id + "/open", {}).then(c => { if (live) setCockpit(c); }).catch(e => { if (live) setError(runtimeError(e)); });
    return () => { live = false; };
  }, [id]);

  const capacity = cockpit ? CAPACITY[cockpit.layout] || 1 : 1;
  const screens: Row[] = cockpit?.screens || [];
  const visible: Row[] = [];
  for (let i = 0; i < Math.min(capacity, screens.length); i++) visible.push(screens[(index + i) % screens.length]);
  const visibleKey = visible.map(s => s.screen_id).join(",");

  useEffect(() => {
    if (!cockpit) return;
    let live = true;
    const components = visible.flatMap(s => s.snapshot.widgets.filter((w: Row) => DATA_WIDGETS.includes(w.type) && w.binding).map((w: Row) => w.component_id as string));
    void Promise.all(components.map(async cid => {
      try { return [cid, await api.post("/play/query", { cockpit_id: id, component_id: cid })]; }
      catch (e: any) {
        if (e?.status === 403 && live) { setError(runtimeError(e)); setCockpit(null); }
        return [cid, { error: runtimeError(e) }];
      }
    })).then(entries => { if (live) setData(d => ({ ...d, ...Object.fromEntries(entries) })); });
    return () => { live = false; };
  }, [cockpit, visibleKey, refresh, id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const t = setInterval(() => setRefresh(v => v + 1), 15000);
    const clock = setInterval(() => setNow(new Date()), 1000);
    const beat = setInterval(() => {
      api.post("/play/cockpits/" + id + "/heartbeat", {}).catch(e => { setError(runtimeError(e)); setCockpit(null); });
    }, 10000);
    return () => { clearInterval(t); clearInterval(clock); clearInterval(beat); };
  }, [id]);

  const step = Math.max(1, capacity);
  const interval = screens[index]?.interval_sec || cockpit?.interval_sec || 30;
  useEffect(() => {
    if (!cockpit || !playing || screens.length <= capacity) return;
    const t = setTimeout(() => setIndex(i => (i + step) % screens.length), interval * 1000);
    return () => clearTimeout(t);
  }, [cockpit, playing, screens.length, capacity, step, interval, index]);

  function close() {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    onClose();
  }
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.fullscreenElement) onClose(); };
    const fs = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener("keydown", esc); document.addEventListener("fullscreenchange", fs);
    const old = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", esc); document.removeEventListener("fullscreenchange", fs); document.body.style.overflow = old; };
  }, [onClose]);

  async function toggle() {
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await root?.requestFullscreen(); }
    catch { setError("全屏切换失败"); }
  }
  const parsed = filter ? JSON.parse(filter) as [string, string] : null;
  return createPortal(<ConfigProvider theme={{ algorithm: theme.darkAlgorithm, token: { colorPrimary: "#4c8fd8" } }}>
    <div className="p5-player" ref={setRoot} role="dialog" aria-modal="true" aria-label={cockpit?.name || "演示舱"}>
      <header className="p5-player-head">
        <h2>{cockpit?.name || "演示舱"}</h2>
        <span className="p5-player-time">{new Date(now.getTime() + 8 * 3600e3).toISOString().slice(0, 19).replace("T", " ")}</span>
        <span className="p5-spacer" />
        {screens.length > 0 && <Select aria-label="选择大屏" value={screens[index]?.screen_id} style={{ width: 200 }} getPopupContainer={() => root || document.body} options={screens.map(s => ({ value: s.screen_id, label: s.name }))} onChange={v => setIndex(screens.findIndex(s => s.screen_id === v))} />}
        {screens.length > capacity && <><Button onClick={() => setIndex(i => (i - step + screens.length) % screens.length)}>上一屏</Button><Button onClick={() => setIndex(i => (i + step) % screens.length)}>下一屏</Button><Button onClick={() => setPlaying(v => !v)}>{playing ? "暂停轮播" : "继续轮播"}</Button></>}
        <Button onClick={() => setRefresh(v => v + 1)}>刷新数据</Button>
        <Button onClick={() => void toggle()}>{fullscreen ? "退出全屏" : "全屏演示"}</Button>
        <Button onClick={close}>关闭演示舱</Button>
      </header>
      {parsed && <div className="p5-player-filter"><span>联动筛选：{parsed[1]}</span><Button size="small" onClick={() => setFilter("")}>清除筛选</Button></div>}
      {error && <Alert type="error" showIcon message={error} closable onClose={() => setError("")} />}
      {!cockpit && !error ? <div className="p5-player-loading"><Spin /></div> :
        <div className={"p5-player-grid p5-layout-" + (cockpit?.layout || "SINGLE").toLowerCase()}>
          {visible.map(s => <section className={"p5-player-screen" + (cockpit?.transition === "FADE" ? " p5-fade" : "")} key={s.screen_id}>
            {screens.length > 0 && capacity > 1 && <div className="p5-player-screen-name">{s.name}</div>}
            <AssetsProvider assets={s.assets || {}}><Canvas doc={s.snapshot} data={data} filter={filter} onFilter={(field, value) => setFilter(JSON.stringify([field, value]))} /></AssetsProvider>
          </section>)}
        </div>}
    </div>
  </ConfigProvider>, document.body);
}
