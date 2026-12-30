# 功能地图

本表把运维总览、轻量 CMDB 底座、F01–F34 共 34 项必演示功能和系统与权限，逐项对应到所属阶段、系统菜单位置、前端代码、后端模块与接口段、自动验收命令和当前状态。菜单位置以 `docs/architecture/05_招标必演示项与真实菜单对照表.md` 为准，阶段划分以 `docs/architecture/01_总体技术架构与开发协作方案.md` 的 P1–P5 批次为准。

## 状态图例

| 状态 | 含义 |
|---|---|
| 仅骨架 | 页面骨架、列表与详情抽屉就绪，带虚构演示数据，可浏览和筛选 |
| Mock 过关 | 前端与 Mock 模拟服务已通过自动验收 |
| 真后端过关 | 前端已切换到真实 Java 后端并通过自动验收 |
| 待联调 | 真实 Java 后端尚未接入该功能 |

## 功能总表

| 编号 | 功能名称 | 所属阶段 | 系统菜单路径（一级域 → 菜单 → 页内 Tab） | 前端路由与核心文件 | 后端模块 / 接口段 | 自动验收命令 | 当前前端状态 | 真后端状态 |
|---|---|---|---|---|---|---|---|---|
| 外围 | 运维总览 | P1 | 运维总览 | `/overview`；`frontend/src/pages/overview/OverviewPage.tsx` | M01、M02 / `GET /api/v1/workbench/overview` | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| 底座 | 轻量 CMDB 底座 | P1 | 资产中心 → CMDB 台账 | `/cmdb`；`frontend/src/pages/cmdb/CmdbLedgerPage.tsx` | M02 / API-M02-001～022 | `npm run verify:p1`；`npm --prefix frontend run test:e2e` | Mock 过关 | 待联调 |
| F01 | 入场流程配置 | P3 | 服务台 → 入场工单 → 流程配置 | `/service/entry?tab=flows`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M03 / API-M03 流程配置接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F02 | 服务级别 SLA 策略 | P3 | 服务台 → 服务台配置 → SLA 策略 | `/service/settings?tab=sla`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M03 / API-M03 SLA 接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F03 | 邮件服务渠道 | P3 | 服务台 → 服务台配置 → 邮件渠道 | `/service/settings?tab=mail`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M03 / API-M03 邮件渠道接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F04 | 入场服务目录 | P3 | 服务台 → 入场工单 → 服务目录 | `/service/entry?tab=catalog`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M03 / API-M03 服务目录接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F05 | 日志清洗规则 | P4 | 日志中心 → 日志治理 → 清洗规则 | `/logs/governance?tab=cleaning`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M04 / API-M04 清洗规则接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F06 | 日志存储配置 | P4 | 日志中心 → 日志治理 → 存储配置 | `/logs/governance?tab=storage`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M04 / API-M04 存储配置接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F07 | 日志脱敏规则 | P4 | 日志中心 → 日志治理 → 脱敏规则 | `/logs/governance?tab=masking`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M04 / API-M04 脱敏规则接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F08 | 日志告警 | P4 | 日志中心 → 日志治理 → 日志告警 | `/logs/governance?tab=alerts`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M04 / API-M04 日志告警接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F09 | 日志仪表盘 | P4 | 日志中心 → 日志检索与看板 → 日志仪表盘 | `/logs/explore?tab=dashboard`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M04 / API-M04 仪表盘接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F10 | 日志聚类分析 | P4 | 日志中心 → 日志检索与看板 → 聚类分析 | `/logs/explore?tab=clusters`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M04 / API-M04 聚类接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F11 | 大模型接入 | P4 | AI 中心 → 模型服务 → 模型接入 | `/ai/models?tab=access`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M05 / API-M05 模型接入接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F12 | 模型授权 | P4 | AI 中心 → 模型服务 → 授权管理 | `/ai/models?tab=grants`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M05 / API-M05 授权接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F13 | 限流策略 | P4 | AI 中心 → 模型服务 → 限流策略 | `/ai/models?tab=limits`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M05 / API-M05 限流接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F14 | 知识库 | P4 | AI 中心 → 知识库 | `/ai/kb`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M05 / API-M05 知识库接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F15 | 智能体 | P4 | AI 中心 → 智能体 | `/ai/agents`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M05 / API-M05 智能体接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F16 | 算力监控指标 | P2 | 监控告警 → 算力监控 → 监控指标 | `/monitor/compute?tab=metrics`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M06 / API-M06-001～007 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F17 | 算力采集插件 | P2 | 监控告警 → 算力监控 → 采集插件 | `/monitor/compute?tab=plugins`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M06 / API-M06-008～016 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F18 | 算力采集任务 | P2 | 监控告警 → 算力监控 → 采集任务 | `/monitor/compute?tab=tasks`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M06 / API-M06-017～028、API-M06-037 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F19 | 算力监控策略 | P2 | 监控告警 → 算力监控 → 监控策略 | `/monitor/compute?tab=policies`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M06 / API-M06-029～036 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F20 | 告警总览 | P2 | 监控告警 → 告警中心 → 告警总览 | `/monitor/alerts?tab=overview`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M07 / API-M07 告警总览接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F21 | 告警分析 | P2 | 监控告警 → 告警中心 → 告警分析 | `/monitor/alerts?tab=analysis`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M07 / API-M07 告警分析接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F22 | 告警屏蔽规则 | P2 | 监控告警 → 告警中心 → 屏蔽规则 | `/monitor/alerts?tab=shield`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M07 / API-M07-014～021 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F23 | 告警丰富规则 | P2 | 监控告警 → 告警中心 → 丰富规则 | `/monitor/alerts?tab=enrich`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M07 / API-M07 丰富规则接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F24 | 问卷设计 | P3 | 服务台 → 满意度回访 → 问卷设计 | `/service/survey?tab=design`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M08 / API-M08 问卷接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F25 | 问卷触发规则 | P3 | 服务台 → 满意度回访 → 触发规则 | `/service/survey?tab=triggers`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M08 / API-M08 触发规则接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F26 | 回访名单 | P3 | 服务台 → 满意度回访 → 回访名单 | `/service/survey?tab=respondents`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M08 / API-M08 填写人接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F27 | 大屏数据源 | P5 | 数据洞察 → 数据大屏 → 大屏数据源 | `/bi/screens?tab=sources`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M09 / API-M09 大屏数据源接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F28 | 大屏素材库 | P5 | 数据洞察 → 数据大屏 → 素材库 | `/bi/screens?tab=materials`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M09 / API-M09 素材接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F29 | 大屏模板 | P5 | 数据洞察 → 数据大屏 → 大屏模板 | `/bi/screens?tab=templates`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M09 / API-M09 模板接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F30 | 演示舱 | P5 | 数据洞察 → 数据大屏 → 演示舱 | `/bi/screens?tab=cockpits`；`frontend/src/pages/workbench/Cockpit.tsx` | M09 / API-M09 演示舱接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F31 | 报表数据集 | P5 | 数据洞察 → 自助报表 → 数据集 | `/bi/reports?tab=datasets`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M09 / API-M09 数据集接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F32 | 报表数据源 | P5 | 数据洞察 → 自助报表 → 数据源 | `/bi/reports?tab=sources`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M09 / API-M09 报表数据源接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F33 | 网关应用与权限 | P5 | 平台管理 → API 网关 → 应用与权限 | `/gateway?tab=permissions`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M10 / API-M10 应用与权限接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| F34 | 网关调用监控 | P5 | 平台管理 → API 网关 → 调用监控 | `/gateway?tab=usage`；`frontend/src/pages/workbench/WorkbenchPage.tsx` | M10 / API-M10 调用监控接口 | `npm --prefix frontend run test:e2e` | 仅骨架 | 待联调 |
| 外围 | 系统与权限 | P1 | 平台管理 → 系统与权限 → 用户 / 角色 | `/system`；`frontend/src/pages/system/SystemPage.tsx`；登录页 `frontend/src/pages/LoginPage.tsx` | M01 / API-M01-001～036 | `npm run verify:p1`；`npm --prefix frontend run test:e2e` | Mock 过关 | 待联调 |

## 说明

- 登录、会话与角色权限属于 M01 底座，入口为登录页 `/login`，账号与角色的浏览入口为“平台管理 → 系统与权限”。
- 各工作台的页内 Tab 由 `frontend/src/pages/workbench/workbenches.ts` 定义，列表与详情抽屉由 `frontend/src/pages/workbench/WorkbenchTable.tsx` 渲染，演示数据由 `mock/data/tables.mjs` 提供。
- `npm run verify:p1` 默认验收 Mock（`http://127.0.0.1:4010`）；加 `--target=http://127.0.0.1:18080` 验收真实 Java 后端。
- `npm --prefix frontend run test:e2e` 用无头 Chrome 巡检登录、CMDB 台账和全站 16 个工作台及其页内 Tab。
- 接口段的完整编号以 `docs/architecture/03_前后端接口协议与后端函数清单.md` 为准。
