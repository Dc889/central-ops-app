import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Alert, Button, Form, Input } from "antd";
import { useAuth } from "../auth/AuthContext";
import { ApiError } from "../api/client";

export default function LoginPage() {
  const { state, login } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const from = (loc.state as { from?: string } | null)?.from;

  if (state.kind === "authenticated") return <Navigate to={from && from !== "/login" ? from : "/cmdb"} replace />;

  const onFinish = async (v: { username: string; password: string }) => {
    setSubmitting(true);
    setError(null);
    try {
      await login(v.username, v.password);
      nav(from && from !== "/login" ? from : "/cmdb", { replace: true });
    } catch (e) {
      if (e instanceof ApiError && e.code === "LOGIN_FAILED") setError("用户名或口令错误");
      else if (e instanceof ApiError && e.status === 429) setError("登录尝试过于频繁，请稍后再试");
      else setError("登录失败，请重试");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-wrap">
      <div className="login-panel">
        <h1 className="login-title">集中运维数智一体化管理平台</h1>
        {error ? <Alert type="error" message={error} showIcon style={{ marginBottom: 16 }} /> : null}
        <Form layout="vertical" onFinish={onFinish} requiredMark={false}>
          <Form.Item name="username" label="用户名" rules={[{ required: true, message: "请输入用户名" }]}>
            <Input autoComplete="username" />
          </Form.Item>
          <Form.Item name="password" label="口令" rules={[{ required: true, message: "请输入口令" }]}>
            <Input.Password autoComplete="current-password" />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={submitting} disabled={submitting}>登录</Button>
        </Form>
      </div>
    </div>
  );
}
