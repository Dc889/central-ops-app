import { Alert } from "antd";
import Cockpits from "./Cockpits";
import Templates from "./Templates";
import Materials from "./Materials";
import Sources from "./Sources";
import Reports from "./Reports";
import Gateway from "./Gateway";
import GatewayUsage from "./GatewayUsage";
import { ErrorFormatter, useUser } from "./common";
import { runtimeError } from "../workbench/runtimeError";
import "./p5.css";

export default function P5Page({ page, tab }: { page: string; tab: string }) {
  return page === "/bi/screens" ? <ErrorFormatter.Provider value={runtimeError}><PageContent page={page} tab={tab}/></ErrorFormatter.Provider> : <PageContent page={page} tab={tab}/>;
}
function PageContent({ page, tab }: { page: string; tab: string }) {
  const { admin } = useUser();
  if (page === "/bi/screens") {
    if (tab === "templates") return <Templates />;
    if (tab === "materials") return <Materials />;
    if (tab === "sources") return admin ? <Sources kind="vis" /> : <Alert type="info" showIcon message="当前账号无大屏数据源管理权限" />;
    return <Cockpits />;
  }
  if (page === "/bi/reports") {
    if (!admin) return <Alert type="info" showIcon message="当前账号无自助报表权限" />;
    return tab === "sources" ? <Sources kind="rpt" /> : <Reports />;
  }
  return tab === "usage" ? <GatewayUsage /> : <Gateway />;
}
