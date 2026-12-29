import { Table } from "antd";
import { Link } from "react-router-dom";

// 运维总览：标准外围页面，使用与 CMDB 台账一致的虚构演示数据（设计文档 5.5.2），只做浏览与跳转。
const HOSTS = [
  { ci_id: "HOST000001", ci_name: "gpu-a01", device_model: "G1", biz_name: "智能客服推理", run_status: "ONLINE", primary_maintainer: "李明" },
  { ci_id: "HOST000002", ci_name: "gpu-a02", device_model: "G1", biz_name: "智能客服推理", run_status: "ONLINE", primary_maintainer: "赵强" },
  { ci_id: "HOST000003", ci_name: "gpu-a03", device_model: "G1", biz_name: "智能客服推理", run_status: "ONLINE", primary_maintainer: null },
  { ci_id: "HOST000004", ci_name: "gpu-b01", device_model: "N2", biz_name: "智能文档处理", run_status: "ONLINE", primary_maintainer: "孙悦" },
  { ci_id: "HOST000005", ci_name: "gpu-b02", device_model: "N2", biz_name: "智能文档处理", run_status: "ONLINE", primary_maintainer: "孙悦" },
  { ci_id: "HOST000006", ci_name: "gpu-b03", device_model: "N2", biz_name: "智能文档处理", run_status: "ONLINE", primary_maintainer: "孙悦" },
  { ci_id: "HOST000007", ci_name: "gpu-b04", device_model: "N2", biz_name: "智能文档处理", run_status: "ONLINE", primary_maintainer: "孙悦" },
  { ci_id: "HOST000008", ci_name: "gpu-b05", device_model: "N2", biz_name: "智能文档处理", run_status: "OFFLINE", primary_maintainer: "孙悦" },
  { ci_id: "HOST000009", ci_name: "gpu-c01", device_model: "N2", biz_name: "模型训练平台", run_status: "ONLINE", primary_maintainer: "许诺" },
  { ci_id: "HOST000010", ci_name: "gpu-d01", device_model: "G2", biz_name: "内部测试环境", run_status: "ONLINE", primary_maintainer: "陈启明" },
  { ci_id: "HOST000011", ci_name: "gpu-d02", device_model: "N1", biz_name: "内部测试环境", run_status: "ONLINE", primary_maintainer: "陈启明" },
  { ci_id: "HOST000012", ci_name: "gpu-d03", device_model: "N1", biz_name: "内部测试环境", run_status: "ONLINE", primary_maintainer: null },
];

const BIZ_COUNT = 4;
const NETDEV_COUNT = 2;
const SERVICE_COUNT = 8;

export default function OverviewPage() {
  const offline = HOSTS.filter((h) => h.run_status === "OFFLINE");
  const online = HOSTS.length - offline.length;
  const noOwner = HOSTS.filter((h) => !h.primary_maintainer).length;
  const stats = [
    { label: "业务系统", value: BIZ_COUNT, to: "/cmdb" },
    { label: "算力服务器", value: HOSTS.length, to: "/cmdb" },
    { label: "在线服务器", value: online, to: "/cmdb" },
    { label: "离线服务器", value: offline.length, to: "/cmdb", abnormal: offline.length > 0 },
    { label: "网络设备", value: NETDEV_COUNT, to: "/cmdb" },
    { label: "进程与服务", value: SERVICE_COUNT, to: "/cmdb" },
  ];

  return (
    <>
      <div className="page-head">
        <h2 className="page-title">运维总览</h2>
      </div>
      <div className="stat-strip">
        {stats.map((s) => (
          <Link key={s.label} to={s.to} className="stat-item">
            <span className="stat-label">{s.label}</span>
            <span className={"stat-value" + (s.abnormal ? " status-abnormal" : "")}>{s.value}</span>
          </Link>
        ))}
      </div>
      <div className="section-head">
        <h3 className="section-title">离线服务器</h3>
        <span className="section-extra">未指定主维护人：{noOwner} 台</span>
      </div>
      <div className="table-panel">
        <Table
          size="middle"
          rowKey="ci_id"
          pagination={false}
          dataSource={offline}
          locale={{ emptyText: "没有符合条件的数据" }}
          columns={[
            { title: "配置项编号", dataIndex: "ci_id" },
            { title: "配置项名称", dataIndex: "ci_name" },
            { title: "设备型号", dataIndex: "device_model" },
            { title: "所属业务", dataIndex: "biz_name" },
            { title: "运行状态", dataIndex: "run_status", render: () => <span className="status-abnormal">离线</span> },
            { title: "主维护人", dataIndex: "primary_maintainer", render: (v: string | null) => v ?? "—" },
          ]}
        />
      </div>
    </>
  );
}
