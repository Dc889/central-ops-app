import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Descriptions, Drawer, Input, Select, Space, Table, Tag, type TableProps } from "antd";
import { api, ApiError, type Page } from "../../api/client";
import type { Biz, CiDetail, CiItem, ListCisQuery } from "../../api/types";

// 字典：接口只传编码，中文名由前端渲染（接口契约 1.6）。
const CI_TYPE: Record<string, string> = { HOST: "算力服务器", NETDEV: "网络设备", SERVICE: "进程与服务" };
const RUN_STATUS: Record<string, string> = { ONLINE: "在线", OFFLINE: "离线" };
const DEVICE_MODELS = ["N1", "N2", "G1", "G2"];
const dash = (v: string | null | undefined) => (v === null || v === undefined || v === "" ? "—" : v);

interface Filters { keyword: string; ci_type?: string; biz_id?: string; device_model?: string; run_status?: string }

export default function CmdbLedgerPage() {
  const [filters, setFilters] = useState<Filters>({ keyword: "" });
  const [keywordInput, setKeywordInput] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [sort, setSort] = useState<string | undefined>(undefined);
  const [data, setData] = useState<Page<CiItem> | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [bizList, setBizList] = useState<Biz[]>([]);
  const [detail, setDetail] = useState<CiDetail | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    api.get<Page<Biz>>("/cmdb/biz", { page: 1, page_size: 100 }).then((p) => setBizList(p.items)).catch(() => setBizList([]));
  }, []);

  // 关键字：输入后 300 毫秒自动查询（设计文档 1.10）。
  useEffect(() => {
    const t = setTimeout(() => {
      const k = keywordInput.trim();
      setFilters((prev) => (prev.keyword === k ? prev : { ...prev, keyword: k }));
    }, 300);
    return () => clearTimeout(t);
  }, [keywordInput]);

  // 切换筛选条件后回到第 1 页。
  useEffect(() => { setPage(1); }, [filters]);

  const query: ListCisQuery = useMemo(() => ({
    page, page_size: pageSize, keyword: filters.keyword || undefined, sort,
    ci_type: filters.ci_type, biz_id: filters.biz_id, device_model: filters.device_model, run_status: filters.run_status,
  }), [page, pageSize, filters, sort]);

  const load = useCallback(async () => {
    const id = ++seq.current;
    setLoading(true);
    setFailed(null);
    try {
      const p = await api.get<Page<CiItem>>("/cmdb/cis", { ...query });
      if (id === seq.current) setData(p);
    } catch (e) {
      if (id !== seq.current) return;
      setData(null);
      setFailed(e instanceof ApiError && e.status === 403 ? "您没有权限执行此操作" : "加载失败，请重试");
    } finally {
      if (id === seq.current) setLoading(false);
    }
  }, [query]);

  useEffect(() => { void load(); }, [load]);

  const hasFilter = Boolean(filters.keyword || filters.ci_type || filters.biz_id || filters.device_model || filters.run_status);
  const clearFilters = () => {
    setKeywordInput("");
    setFilters({ keyword: "" });
  };

  const openDetail = async (ci_id: string) => {
    try {
      const d = await api.get<CiDetail>("/cmdb/cis/" + encodeURIComponent(ci_id));
      setDetail(d);
      setDetailOpen(true);
    } catch {
      setDetail(null);
    }
  };

  const onChange: TableProps<CiItem>["onChange"] = (pg, _f, sorter) => {
    setPage(pg.current ?? 1);
    setPageSize(pg.pageSize ?? 20);
    const s = Array.isArray(sorter) ? sorter[0] : sorter;
    if (s && s.order && typeof s.field === "string") setSort(s.field + ":" + (s.order === "ascend" ? "asc" : "desc"));
    else setSort(undefined);
  };

  const columns: TableProps<CiItem>["columns"] = [
    { title: "配置项编号", dataIndex: "ci_id", width: 130, sorter: true },
    { title: "配置项名称", dataIndex: "ci_name", sorter: true },
    { title: "配置项类型", dataIndex: "ci_type", width: 120, render: (v: string) => CI_TYPE[v] ?? v },
    { title: "地址", dataIndex: "ip", width: 140, render: dash },
    { title: "业务编号", dataIndex: "biz_id", width: 110, render: dash },
    { title: "业务名称", dataIndex: "biz_name", render: dash },
    { title: "设备型号", dataIndex: "device_model", width: 100, render: dash },
    {
      title: "运行状态", dataIndex: "run_status", width: 100,
      render: (v: string | null) =>
        v === "OFFLINE" ? <Tag bordered={false} className="offline-text">离线</Tag> : v ? <span className="status-normal">{RUN_STATUS[v] ?? v}</span> : "—",
    },
    { title: "主维护人", dataIndex: "primary_maintainer", width: 110, render: dash },
    { title: "操作", key: "op", width: 80, render: (_, r) => <Button type="link" size="small" onClick={() => openDetail(r.ci_id)}>查看详情</Button> },
  ];

  return (
    <>
      <div className="page-head">
        <h2 className="page-title">CMDB 台账</h2>
      </div>
      <div className="filter-bar">
        <Input.Search
          aria-label="关键字"
          placeholder="配置项名称"
          allowClear
          style={{ width: 220 }}
          value={keywordInput}
          onChange={(e) => setKeywordInput(e.target.value)}
          onSearch={(v) => setFilters((prev) => ({ ...prev, keyword: v.trim() }))}
        />
        <Select aria-label="配置项类型" placeholder="配置项类型" allowClear style={{ width: 140 }} value={filters.ci_type}
          onChange={(v) => setFilters((p) => ({ ...p, ci_type: v }))}
          options={Object.entries(CI_TYPE).map(([value, label]) => ({ value, label }))} />
        <Select aria-label="业务系统" placeholder="业务系统" allowClear style={{ width: 170 }} value={filters.biz_id}
          onChange={(v) => setFilters((p) => ({ ...p, biz_id: v }))}
          options={bizList.map((b) => ({ value: b.biz_id, label: b.biz_name }))} />
        <Select aria-label="设备型号" placeholder="设备型号" allowClear style={{ width: 120 }} value={filters.device_model}
          onChange={(v) => setFilters((p) => ({ ...p, device_model: v }))}
          options={DEVICE_MODELS.map((m) => ({ value: m, label: m }))} />
        <Select aria-label="运行状态" placeholder="运行状态" allowClear style={{ width: 120 }} value={filters.run_status}
          onChange={(v) => setFilters((p) => ({ ...p, run_status: v }))}
          options={Object.entries(RUN_STATUS).map(([value, label]) => ({ value, label }))} />
        <Button onClick={clearFilters} disabled={!hasFilter && !keywordInput}>清空筛选</Button>
      </div>
      <div className="table-panel">
        {failed ? (
          <div style={{ padding: 32, textAlign: "center" }}>
            <Space>
              <span>{failed}</span>
              {failed !== "您没有权限执行此操作" ? <Button onClick={() => void load()}>重试</Button> : null}
            </Space>
          </div>
        ) : (
          <Table<CiItem>
            rowKey="ci_id"
            size="middle"
            loading={loading}
            columns={columns}
            dataSource={data?.items ?? []}
            onChange={onChange}
            locale={{
              emptyText: hasFilter ? (
                <Space><span>没有符合条件的数据</span><Button type="link" onClick={clearFilters}>清空筛选</Button></Space>
              ) : "暂无数据",
            }}
            pagination={{
              current: page,
              pageSize,
              total: data?.total ?? 0,
              showSizeChanger: true,
              pageSizeOptions: [20, 50, 100],
              showTotal: (t) => "共 " + t.toLocaleString("zh-CN") + " 条",
            }}
          />
        )}
      </div>
      <Drawer title="配置项详情" open={detailOpen} onClose={() => setDetailOpen(false)} width={480}>
        {detail ? (
          <Descriptions column={1} size="small" bordered items={[
            { key: "ci_id", label: "配置项编号", children: detail.ci.ci_id },
            { key: "ci_name", label: "配置项名称", children: detail.ci.ci_name },
            { key: "ci_type", label: "配置项类型", children: CI_TYPE[detail.ci.ci_type] ?? detail.ci.ci_type },
            { key: "ip", label: "地址", children: dash(detail.ci.ip) },
            { key: "biz_id", label: "业务编号", children: dash(detail.ci.biz_id) },
            { key: "biz_name", label: "业务名称", children: dash(detail.ci.biz_name) },
            { key: "device_model", label: "设备型号", children: dash(detail.ci.device_model) },
            { key: "run_status", label: "运行状态", children: detail.ci.run_status ? (RUN_STATUS[detail.ci.run_status] ?? detail.ci.run_status) : "—" },
            { key: "primary_maintainer", label: "主维护人", children: dash(detail.ci.primary_maintainer) },
          ]} />
        ) : null}
      </Drawer>
    </>
  );
}
