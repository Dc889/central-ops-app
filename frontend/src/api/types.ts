// 字段名与 docs/architecture/03_前后端接口协议与后端函数清单.md 保持一致。
export interface MenuNode { key: string; label: string; path?: string; children?: MenuNode[] }

// API-M01-001 登录
export interface LoginInput { username: string; password: string }
export interface LoginOutput { user_id: string; roles: string[]; expire_at: string }

// API-M01-003 当前用户与菜单
export interface MeOutput {
  user_id: string;
  person_id: string;
  name: string;
  roles: string[];
  can_handle_entry: boolean;
  menus: MenuNode[];
  perms: string[];
  env: string;
  reset_epoch: number;
}

// API-M02-001 业务系统列表
export interface Biz {
  biz_id: string; biz_name: string; org_id: string | null; project_id: string; supplier_id: string | null;
  owner_user_id: string; ops_owner_user_id: string | null; lifecycle: string; biz_level: string;
  svc_level: string | null; row_version: number; updated_at: string;
}

// API-M02-004 配置项列表
export type CiType = "HOST" | "NETDEV" | "SERVICE";
export interface CiItem {
  cluster_id?: string;
  cluster_name?: string;
  module_id?: string;
  ci_id: string;
  ci_type: CiType;
  ci_name: string;
  ip: string | null;
  biz_id: string | null;
  biz_name: string | null;
  device_model: string | null;
  run_status: string | null;
  primary_maintainer: string | null;
}
export interface ListCisQuery {
  page?: number;
  page_size?: number;
  keyword?: string;
  sort?: string;
  ci_type?: string;
  biz_id?: string;
  device_model?: string;
  run_status?: string;
}

// API-M02-005 配置项详情
export interface CiDetail { ci: CiItem; detail: Record<string, unknown>; cards: unknown[]; ports: unknown[]; maintainers: unknown[] }
