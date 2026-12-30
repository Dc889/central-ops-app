// 接口只传编码，中文名由前端字典渲染（接口契约 1.6、1.7）。
export const LOG_TYPE: Record<string, string> = { BASTION: "堡垒机", APP_ACCESS: "应用系统访问", DEVICE: "设备", EVENT: "事件", NGINX: "Nginx", TOMCAT: "Tomcat", MYSQL: "Mysql", KAFKA: "Kafka" };
export const PARSER: Record<string, string> = { JSON: "JSON", DELIMITER: "分隔符", REGEX: "正则表达式" };
export const CLEAN_STATUS: Record<string, string> = { DRAFT: "草稿", ENABLED: "启用", DISABLED: "停用" };
export const MASK_STATUS: Record<string, string> = { ACTIVE: "生效", INACTIVE: "未生效" };
export const MASK_ALGO: Record<string, string> = { MASK: "掩码", REPLACE: "替换为固定值", HASH: "哈希", TRUNCATE: "截断", NULLIFY: "置空" };
export const MASK_TIMING: Record<string, string> = { INGEST: "入库时", QUERY: "查询与出口" };
export const FAIL_STATUS: Record<string, string> = { PENDING: "未处理", REPROCESSED: "已重新处理", IGNORED: "已忽略", RETRIED: "已重试" };
export const LEVEL: Record<string, string> = { CRITICAL: "紧急", MAJOR: "重要", MINOR: "一般", INFO: "提示", ERROR: "ERROR", WARN: "WARN" };
export const ENABLE: Record<string, string> = { ENABLED: "启用", DISABLED: "停用", AVAILABLE: "可用", UNAVAILABLE: "不可用", NORMAL: "正常" };
export const TRIGGER: Record<string, string> = { KEYWORD: "关键字即时触发", METRIC: "指标统计触发" };
export const label = (dict: Record<string, string>, v: unknown) => (v === null || v === undefined || v === "" ? "—" : dict[String(v)] ?? String(v));
export const options = (dict: Record<string, string>) => Object.entries(dict).map(([value, l]) => ({ value, label: l }));
export const fmtTime = (v: unknown) => (typeof v === "string" && v ? v.replace("T", " ").slice(0, 19) : "—");
export const fmtNum = (v: unknown) => (typeof v === "number" ? v.toLocaleString("zh-CN") : "—");
