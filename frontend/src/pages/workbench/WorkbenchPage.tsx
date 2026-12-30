import WorkbenchTable from "./WorkbenchTable";
import { Tabs } from "antd";
import { useLocation, useOutletContext, useSearchParams } from "react-router-dom";
import { findWorkbench } from "./workbenches";
import ComputePage from "../monitor/ComputePage";
import AlertsPage from "../monitor/AlertsPage";
import EntryPage from "../service/EntryPage";
import SettingsPage from "../service/SettingsPage";
import SurveyPage from "../service/SurveyPage";
import LogsExplorePage from "../logs/LogsExplorePage";
import LogsGovernancePage from "../logs/LogsGovernancePage";
import ModelsPage from "../ai/ModelsPage";
import KbPage from "../ai/KbPage";
import AgentsPage from "../ai/AgentsPage";
import P5Page from "../bi/P5Page";

export default function WorkbenchPage() {
  const loc = useLocation();
  const ctx = useOutletContext<{ title?: string } | null>();
  const [params, setParams] = useSearchParams();
  const wb = findWorkbench(loc.pathname);
  const tabs = wb?.tabs ?? [];
  const wanted = params.get("tab");
  const activeTab = tabs.find((t) => t.key === wanted) ?? tabs[0];

  return (
    <>
      <div className="page-head">
        <h2 className="page-title">{ctx?.title ?? ""}</h2>
      </div>
      {tabs.length > 0 ? (
        <Tabs
          className="workbench-tabs"
          activeKey={activeTab?.key}
          onChange={(key) => setParams({ tab: key }, { replace: true })}
          items={tabs.map((t) => ({ key: t.key, label: t.label }))}
        />
      ) : null}
      {["/bi/screens", "/bi/reports", "/gateway"].includes(loc.pathname) ? <P5Page key={loc.pathname + ":" + (activeTab?.key ?? "")} page={loc.pathname} tab={activeTab?.key ?? ""}/> : loc.pathname === "/monitor/compute" ? <ComputePage key={activeTab?.key} tab={activeTab?.key ?? "tasks"}/> : loc.pathname === "/monitor/alerts" ? <AlertsPage key={activeTab?.key} tab={activeTab?.key ?? "overview"}/> : loc.pathname === "/service/entry" ? <EntryPage key={activeTab?.key} tab={activeTab?.key ?? "tickets"}/> : loc.pathname === "/service/settings" ? <SettingsPage key={activeTab?.key} tab={activeTab?.key ?? "sla"}/> : loc.pathname === "/service/survey" ? <SurveyPage key={activeTab?.key} tab={activeTab?.key ?? "design"}/> : loc.pathname === "/logs/explore" ? <LogsExplorePage key={activeTab?.key} tab={activeTab?.key ?? "dashboard"}/> : loc.pathname === "/logs/governance" ? <LogsGovernancePage key={activeTab?.key} tab={activeTab?.key ?? "cleaning"}/> : loc.pathname === "/ai/models" ? <ModelsPage key={activeTab?.key} tab={activeTab?.key ?? "access"}/> : loc.pathname === "/ai/kb" ? <KbPage/> : loc.pathname === "/ai/agents" ? <AgentsPage/> : <WorkbenchTable key={loc.pathname + ":" + (activeTab?.key ?? "")} page={loc.pathname} tab={activeTab?.key ?? ""}/>}
    </>
  );
}
