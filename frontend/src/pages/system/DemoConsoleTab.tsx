import { Alert, AutoComplete, Button, Divider, Form, Input, InputNumber, Modal, Select, Space, Tag } from "antd";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, currentResetEpoch } from "../../api/client";

const hosts = ["HOST000003", "HOST000004", "HOST000001", "HOST000002", "HOST000005", "HOST000006", "HOST000007"];
const unavailable = "后端该演示接口尚未上线，请联系后端联调后重试";
const needUnlock = "演示控制台未解锁或会话已过期，请先在顶部输入管理员口令解锁控制台";
type Feedback = { type: "error" | "info" | "success"; text: string };

function value(data: unknown, key: string): string | number | undefined {
  if (typeof data !== "object" || data === null || !(key in data)) return undefined;
  const result = Reflect.get(data, key);
  return typeof result === "string" || typeof result === "number" ? result : undefined;
}

export default function DemoConsoleTab() {
  const [host, setHost] = useState(hosts[0]);
  const [slot, setSlot] = useState(1);
  const [temp, setTemp] = useState<number | null>(92);
  const [username, setUsername] = useState("admin01");
  const [password, setPassword] = useState("Mock@2026demo");
  const [unlocked, setUnlocked] = useState<"checking" | "locked" | "unlocked">("checking");
  const [unlockBusy, setUnlockBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const [feedback, setFeedback] = useState<Feedback>();
  const validHost = /^HOST\d{6}$/.test(host);

  useEffect(() => {
    let alive = true;
    api.get<unknown>("/demo/reset/status")
      .then(() => { if (alive) setUnlocked("unlocked"); })
      .catch(() => { if (alive) setUnlocked("locked"); });
    return () => { alive = false; };
  }, []);

  async function unlockConsole() {
    if (unlockBusy || !username.trim() || !password.trim()) return;
    setUnlockBusy(true);
    setFeedback(undefined);
    try {
      await api.post<unknown>("/demo/login", { username: username.trim(), password });
      setUnlocked("unlocked");
      setFeedback({ type: "success", text: "演示控制台已解锁，可执行复位、升温与对账快照" });
    } catch (error) {
      setUnlocked("locked");
      setFeedback({
        type: "error",
        text: error instanceof ApiError && (error.status === 404 || error.status === 405)
          ? unavailable
          : "控制台解锁失败，请核对管理员账号与口令",
      });
    } finally {
      setUnlockBusy(false);
    }
  }

  async function run(path: string, body: object = {}) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setFeedback(undefined);
    const start = performance.now();
    try {
      const data = await api.post<unknown>(`/demo/${path}`, body);
      let text: string;
      if (path === "reset") {
        const elapsed = value(data, "duration_ms") ?? Math.round(performance.now() - start);
        const status = value(data, "status");
        const result = status === "SUCCESS" ? "复位完成" : status === "FAILED" ? "复位失败" : "复位任务已提交";
        text = `${result}；当前轮次 ${value(data, "reset_epoch") ?? currentResetEpoch()}；耗时 ${Number(elapsed).toLocaleString("zh-CN")} 毫秒`;
      } else if (path === "inject/logs") {
        text = `样例日志注入成功，共 ${value(data, "accepted") ?? value(data, "count") ?? value(data, "injected_count") ?? "—"} 条`;
      } else if (path === "reconcile-snapshots") {
        const raw = value(data, "created_at") ?? value(data, "snapshot_time");
        const date = raw === undefined ? undefined : new Date(raw);
        const time = date && !Number.isNaN(date.getTime()) ? date.toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" }) : "—";
        const snapId = value(data, "snapshot_id") ?? value(data, "recon_id") ?? "—";
        const hostCount = value(data, "host_count") ?? "—";
        const cardCount = value(data, "card_count") ?? "—";
        const onsiteCount = value(data, "onsite_count") ?? "—";
        const alertCount = value(data, "active_alert_count") ?? "—";
        const satRaw = value(data, "satisfaction");
        const satText = typeof satRaw === "number" ? `${(satRaw <= 1 ? satRaw * 100 : satRaw).toFixed(1)}%` : "—";
        text = `对账快照生成成功；快照编号 ${snapId}；主机 ${hostCount} 台、算力卡 ${cardCount} 张、在场人员 ${onsiteCount} 人、活动告警 ${alertCount} 条、满意度 ${satText}；时间 ${time}`;
      } else {
        text = path === "temp/inject" ? "升温注入成功" : "温度恢复成功";
      }
      setFeedback({ type: value(data, "status") === "FAILED" ? "error" : "info", text });
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        if (path !== "inject/logs") setUnlocked("locked");
        setFeedback({ type: "error", text: needUnlock });
      } else {
        setFeedback({
          type: "error",
          text: error instanceof SyntaxError || (error instanceof ApiError && (error.status === 404 || error.status === 405))
            ? unavailable
            : "操作失败，请检查权限或网络后重试",
        });
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  function injectSampleLogs() {
    void run("inject/logs", {
      log_type: "BASTION",
      source_addr: "10.0.10.20",
      ci_id: host,
      records: [
        {
          ts: new Date().toISOString(),
          level: "ERROR",
          user: "ops01",
          src_ip: "10.0.20.11",
          dst_host: host,
          cmd: "nvidia-smi --query-gpu=temperature.gpu",
          result: "FAILED",
          msg: "演示堡垒机样例报错日志：显卡温度采样超时",
        },
      ],
    });
  }

  return <div style={{ padding: 24, fontSize: 14 }}>
    <Space direction="vertical" size="middle" style={{ width: "100%" }}>
      {feedback && <Alert type={feedback.type} message={feedback.text} role="status" />}
      <section aria-label="控制台解锁">
        <Space align="center" style={{ marginBottom: 8 }}>
          <h3 style={{ margin: 0 }}>控制台解锁</h3>
          {unlocked === "unlocked"
            ? <Tag color="success">已解锁</Tag>
            : unlocked === "locked"
              ? <Tag color="warning">未解锁</Tag>
              : <Tag>检测中</Tag>}
        </Space>
        <Form layout="inline">
          <Form.Item label="管理员账号">
            <Input aria-label="管理员账号" value={username} onChange={e => setUsername(e.target.value)} disabled={unlockBusy} style={{ width: 150 }} />
          </Form.Item>
          <Form.Item label="控制台口令">
            <Input.Password aria-label="控制台口令" value={password} onChange={e => setPassword(e.target.value)} disabled={unlockBusy} style={{ width: 180 }} />
          </Form.Item>
          <Form.Item>
            <Button type="primary" loading={unlockBusy} disabled={!username.trim() || !password.trim()} onClick={() => void unlockConsole()}>
              {unlocked === "unlocked" ? "重新解锁" : "解锁控制台"}
            </Button>
          </Form.Item>
        </Form>
      </section>
      <Divider style={{ margin: 0 }} />
      <section aria-label="演示复位">
        <h3>演示复位</h3>
        <Button type="primary" disabled={busy} onClick={() => setConfirm(true)}>一键 30 秒复位</Button>
      </section>
      <Divider style={{ margin: 0 }} />
      <section aria-label="故事线温度注入与恢复">
        <h3>故事线温度注入与恢复</h3>
        <Form layout="inline">
          <Form.Item label="主机" validateStatus={validHost ? undefined : "error"} help={validHost ? undefined : "请输入 HOST 加六位数字"}>
            <AutoComplete aria-label="主机" value={host} options={hosts.map(v => ({ value: v }))} onChange={setHost} disabled={busy} style={{ width: 180 }} />
          </Form.Item>
          <Form.Item label="卡槽">
            <Select aria-label="卡槽" value={slot} onChange={setSlot} disabled={busy} options={Array.from({ length: 8 }, (_, i) => ({ value: i + 1, label: String(i + 1) }))} style={{ width: 80 }} />
          </Form.Item>
          <Form.Item label="目标温度（℃）">
            <InputNumber aria-label="目标温度" min={30} max={120} value={temp} onChange={setTemp} disabled={busy} />
          </Form.Item>
        </Form>
        <Space style={{ marginTop: 16 }}>
          <Button disabled={busy || !validHost || temp === null || temp < 30 || temp > 120} onClick={() => void run("temp/inject", { ci_id: host, slot_no: slot, value: temp })}>注入升温</Button>
          <Button disabled={busy || !validHost} onClick={() => void run("temp/recover", { ci_id: host, slot_no: slot, value: 60 })}>恢复正常温度</Button>
        </Space>
      </section>
      <Divider style={{ margin: 0 }} />
      <section aria-label="堡垒机样例日志注入">
        <h3>堡垒机样例日志注入</h3>
        <Button disabled={busy || !validHost} onClick={injectSampleLogs}>注入样例日志</Button>
      </section>
      <Divider style={{ margin: 0 }} />
      <section aria-label="跨模块对账快照">
        <h3>跨模块对账快照</h3>
        <Button disabled={busy} onClick={() => void run("reconcile-snapshots")}>生成对账快照</Button>
      </section>
    </Space>
    <Modal title="确认复位" open={confirm} destroyOnHidden okText="确认复位" cancelText="取消" onCancel={() => setConfirm(false)} onOk={() => { setConfirm(false); void run("reset"); }}>
      <p>复位将恢复演示基线数据并更新演示轮次，确认执行？</p>
    </Modal>
  </div>;
}
