import { ApiError } from "../../api/client";

export function runtimeError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 404 || error.status === 204) return "运行数据暂未接入";
    if (error.status === 401) return "登录状态已失效，请重新登录";
    if (error.status === 403) return "当前账号无查看权限";
    return "运行数据暂不可用，请稍后重新加载";
  }
  return "暂时无法连接服务，请检查网络后重新加载";
}
