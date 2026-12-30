import { useState } from "react";
import { Alert, Button, DatePicker, Descriptions, Drawer, Select, Table } from "antd";
import dayjs from "dayjs";
import { api } from "../../api/client";
import { Act, Chart, num, opts, paginate, time, useLoad, useUser } from "./common";
import type { Row } from "./common";
import { gatewayNames } from "./Gateway";

const REASONS: Record<string, string> = {
  UPSTREAM_ERROR: "上游服务异常", GRANT_NONE: "未授权", IDENTITY_INVALID: "凭证无效", IP_DENIED: "来源 IP 不在白名单",
  RATE_LIMITED: "超过调用频率限制", APP_DISABLED: "应用已停用", NOT_FOUND: "接口不存在", METHOD_NOT_ALLOWED: "请求方法不支持",
  GRANT_NOT_YET_VALID: "授权尚未生效", GRANT_EXPIRED: "授权已过期", GRANT_REVOKED: "授权已撤销", GRANT_SUSPENDED: "授权已暂停",
  METHOD_DENIED: "请求方法未授权", SCOPE_DENIED: "超出授权业务范围",
};
const pct = (v: number | null | undefined) => v == null ? "—" : (v * 100).toFixed(2) + "%";
const ms = (v: number | null | undefined) => v == null ? "—" : num(v) + " ms";

export default function GatewayUsage() {
  const { has, uid } = useUser();
  const allowed = has("R1", "R4", "R6");
  const [range, setRange] = useState("24");
  const [custom, setCustom] = useState<[string, string] | null>(null);
  const [app, setApp] = useState<string>();
  const [dimension, setDimension] = useState("APP");
  const [availability, setAvailability] = useState("ALL_ERRORS");
  const [status, setStatus] = useState<string>();
  const [apiId, setApiId] = useState<string>();
  const [drill, setDrill] = useState<Row | null>(null);
  const [sort, setSort] = useState("occurred_at:desc");
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [detail, setDetail] = useState<Row | null>(null);
  const meta = useLoad(async () => {
    if (!allowed) return { meta: { apps: [], components: [], businesses: [], users: [] } as Row, apis: [] as Row[] };
    const [m, apis] = await Promise.all([api.get<Row>("/gw/meta"), api.get<Row[]>("/gw/apis")]);
    return { meta: m, apis };
  }, [allowed, uid]);
  const data = useLoad(async () => {
    if (!allowed) return null;
    const now = Date.now();
    const from = range === "custom" && custom ? custom[0] : new Date(now - Number(range === "custom" ? 24 : range) * 3600e3).toISOString();
    const to = range === "custom" && custom ? custom[1] : new Date(now).toISOString();
    const base = { from, to, app, dimension, avail_mode: availability };
    const logQuery: Record<string, string | number | undefined> = { from, to, app, status, api_id: apiId, sort, page, page_size: 20 };
    if (drill) {
      if (drill.dimension === "APP") logQuery.app = drill.key;
      if (drill.dimension === "COMPONENT") logQuery.component = drill.key;
      if (drill.dimension === "PATH") logQuery.path = drill.key;
    }
    const [summary, ranking, logs] = await Promise.all([
      api.get<Row>("/gw/stats/summary", base), api.get<Row[]>("/gw/stats/ranking", base), api.get<Row>("/gw/access-logs", logQuery),
    ]);
    return { summary, ranking, logs };
  }, [allowed, uid, range, custom, app, dimension, availability, status, apiId, drill, sort, page, refresh]);
  if (!allowed) return <Alert type="info" showIcon message="当前账号无网关访问权限" />;
  const m = meta.data?.meta || { apps: [], components: [], businesses: [], users: [] };
  const apis = meta.data?.apis || [];
  const n = gatewayNames(m, apis);
  const s = data.data?.summary;
  const logs = data.data?.logs;
  return <div className="p5-panel">
    <div className="p5-toolbar">
      <Select aria-label="统计时间" value={range} style={{ width: 140 }} onChange={v => { if (v === "custom" && !custom) setCustom([new Date(Date.now() - 86400e3).toISOString(), new Date().toISOString()]); setRange(v); setPage(1); }} options={opts({ "1": "最近 1 小时", "24": "最近 24 小时", "168": "最近 7 天", "720": "最近 30 天", custom: "自定义时间" })} />
      {range === "custom" && <DatePicker.RangePicker showTime allowClear={false} value={custom ? [dayjs(custom[0]), dayjs(custom[1])] : null} onChange={v => { if (v?.[0] && v[1]) { setCustom([v[0].toISOString(), v[1].toISOString()]); setPage(1); } }} />}
      <Select aria-label="调用应用" allowClear placeholder="全部应用" value={app} onChange={v => { setApp(v); setDrill(null); setPage(1); }} style={{ width: 190 }} options={m.apps.map((a: Row) => ({ value: a.app_id, label: a.app_name }))} />
      <Select aria-label="可用率口径" value={availability} onChange={setAvailability} style={{ width: 210 }} options={opts({ ALL_ERRORS: "可用率：所有失败调用", SERVER_ONLY: "可用率：仅服务端错误" })} />
      <span className="p5-spacer" />
      <Button type="primary" loading={data.loading} onClick={() => setRefresh(v => v + 1)}>刷新统计</Button>
    </div>
    {(data.error || meta.error) && <Alert type="error" showIcon message={data.error || meta.error} className="p5-mb" />}
    <dl className="p5-kpis">
      <div><dt>调用总数</dt><dd>{num(s?.total ?? 0)}</dd></div>
      <div><dt>成功调用</dt><dd>{num((s?.total ?? 0) - (s?.errors ?? 0))}</dd></div>
      <div><dt>失败调用</dt><dd className={s?.errors ? "p5-bad" : undefined}>{num(s?.errors ?? 0)}</dd></div>
      <div><dt>可用率</dt><dd>{pct(s?.availability)}</dd></div>
      <div><dt>平均耗时</dt><dd>{ms(s?.latency_avg)}</dd></div>
      <div><dt>P95 耗时</dt><dd>{ms(s?.latency_p95)}</dd></div>
    </dl>
    <div className="p5-usage-charts">
      <section><div className="p5-subhead">调用量趋势</div><div className="p5-usage-chart"><Chart type="LINE" series={(s?.trend || []).map((t: Row) => ({ label: t.time, value: t.total }))} /></div></section>
      <section><div className="p5-subhead">失败调用趋势</div><div className="p5-usage-chart"><Chart type="BAR" series={(s?.trend || []).map((t: Row) => ({ label: t.time, value: t.errors }))} /></div></section>
    </div>
    <div className="p5-section">分类统计</div>
    <div className="p5-toolbar"><Select aria-label="统计维度" value={dimension} onChange={setDimension} style={{ width: 170 }} options={opts({ APP: "按调用应用", COMPONENT: "按提供服务", PATH: "按接口路径" })} /></div>
    <Table<Row> rowKey="key" size="small" loading={data.loading} dataSource={data.data?.ranking || []} pagination={paginate()} columns={[
      { title: { APP: "调用应用", COMPONENT: "提供服务", PATH: "接口路径" }[dimension] || "分类", dataIndex: "label" },
      { title: "调用次数", dataIndex: "total", align: "right", sorter: (a, b) => a.total - b.total, render: v => num(v) },
      { title: "失败次数", dataIndex: "errors", align: "right", sorter: (a, b) => a.errors - b.errors, render: v => <span className={v ? "p5-bad" : undefined}>{num(v)}</span> },
      { title: "可用率", dataIndex: "availability", align: "right", sorter: (a, b) => (a.availability ?? 0) - (b.availability ?? 0), render: pct },
      { title: "平均耗时", dataIndex: "latency_avg", align: "right", sorter: (a, b) => (a.latency_avg ?? 0) - (b.latency_avg ?? 0), render: ms },
      { title: "P95 耗时", dataIndex: "latency_p95", align: "right", sorter: (a, b) => (a.latency_p95 ?? 0) - (b.latency_p95 ?? 0), render: ms },
      { title: "操作", key: "op", width: 120, render: (_, r) => <Act onClick={() => { setDrill({ dimension, key: r.key, label: r.label }); setPage(1); }}>查看流水</Act> },
    ]} />
    <div className="p5-section">调用流水</div>
    <div className="p5-toolbar">
      <Select aria-label="调用结果" allowClear placeholder="全部调用结果" value={status} onChange={v => { setStatus(v); setPage(1); }} style={{ width: 180 }} options={opts({ SUCCESS: "成功", ERROR: "失败", "4XX": "客户端错误 4XX", "5XX": "服务端错误 5XX" })} />
      <Select aria-label="调用接口" allowClear showSearch optionFilterProp="label" placeholder="全部接口" value={apiId} onChange={v => { setApiId(v); setPage(1); }} style={{ width: 220 }} options={apis.map(a => ({ value: a.api_id, label: a.api_name }))} />
      <Select aria-label="流水排序" value={sort} onChange={v => { setSort(v); setPage(1); }} style={{ width: 170 }} options={opts({ "occurred_at:desc": "时间从新到旧", "occurred_at:asc": "时间从旧到新", "latency_ms:desc": "耗时从高到低", "latency_ms:asc": "耗时从低到高" })} />
      {drill && <><span>筛选对象：{drill.label}</span><Button onClick={() => { setDrill(null); setPage(1); }}>清除筛选</Button></>}
    </div>
    <Table<Row> rowKey="request_id" size="middle" loading={data.loading} dataSource={logs?.items || []} scroll={{ x: 1000 }}
      pagination={{ current: page, pageSize: 20, total: logs?.total || 0, showSizeChanger: false, onChange: setPage, showTotal: t => "共 " + t + " 条" }}
      columns={[
        { title: "调用时间", dataIndex: "occurred_at", width: 175, render: time },
        { title: "调用应用", dataIndex: "app_id", width: 140, render: n.app },
        { title: "接口", key: "api", render: (_, l) => <span><code>{l.method}</code> {l.api_id ? n.api(l.api_id) : l.path}</span> },
        { title: "结果", dataIndex: "status", width: 110, render: v => <span className={v >= 400 ? "p5-bad" : undefined}>{v < 400 ? "成功" : "失败"} {v}</span> },
        { title: "失败原因", dataIndex: "deny_reason", width: 170, render: v => v ? REASONS[v] || v : "—" },
        { title: "耗时", dataIndex: "latency_ms", width: 100, align: "right", sorter: false, render: ms },
        { title: "操作", key: "op", width: 90, fixed: "right", render: (_, l) => <Act onClick={() => setDetail(l)}>查看详情</Act> },
      ]} />
    {detail && <Drawer open width={640} title="调用流水详情" onClose={() => setDetail(null)}>
      <Descriptions bordered column={1} size="small" items={[
        { key: "id", label: "请求编号", children: detail.request_id },
        { key: "time", label: "调用时间", children: time(detail.occurred_at) },
        { key: "app", label: "调用应用", children: n.app(detail.app_id) },
        { key: "user", label: "调用用户", children: n.user(detail.user_id) },
        { key: "path", label: "请求接口", children: detail.method + " " + detail.path },
        { key: "mode", label: "凭证类型", children: detail.cred_mode === "APP" ? "应用凭证" : detail.cred_mode === "USER" ? "个人令牌" : "未识别" },
        { key: "ip", label: "来源 IP", children: detail.client_ip || "—" },
        { key: "status", label: "调用结果", children: <span className={detail.status >= 400 ? "p5-bad" : undefined}>HTTP {detail.status}</span> },
        { key: "reason", label: "失败原因", children: detail.deny_reason ? REASONS[detail.deny_reason] || detail.deny_reason : "—" },
        { key: "latency", label: "耗时", children: ms(detail.latency_ms) },
      ]} />
      <div className="p5-section">请求参数</div>
      <pre className="p5-pre">{JSON.stringify(detail.params_masked || {}, null, 2)}</pre>
    </Drawer>}
  </div>;
}
