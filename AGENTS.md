# 集中运维数智一体化管理平台 · 开发与验收铁律

适用于 Cursor、Codex、Orca 及所有在本仓库工作的 AI 和开发者。负责人是非技术背景：用日常中文汇报，先说结论。

## 1. 锁定技术栈

- 架构：模块化单体，Docker Compose 一键启动。
- 后端：Java 21 + Spring Boot 3 + PostgreSQL 16（Flyway）；日志检索 Elasticsearch 8。
- 插件：独立的 Python 3.11 Docker 容器。宿主机（Windows，24GB）没有 Python 和 JDK，不得依赖宿主机 Python。
- 前端：React + TypeScript + Vite + Ant Design。
- 更换技术栈须经负责人批准。

## 2. 权威文档

- `docs/design-doc.md`：产品设计定稿，第 5 章 K1–K5 最高优先。
- `docs/acceptance-checklist.md`：223 条过关表。
- `docs/requirements-list.md`：需求清单，本期只做 34 项必演示功能。
- `docs/architecture/`：唯一有效的架构、数据表（180 张）、接口（503 个）与移交定稿。
- `docs/codex-proposal/` 仅为存档，不作实现依据。
- 冲突顺序：K1–K5 ＞ 设计文档细则与过关表 ＞ `docs/architecture/`。发现冲突停下来报告，不自行猜测。

## 3. 两条红线

1. **0 敏感词。** 代码、数据、文案、文件名、截图和导出中不得出现真实地域、行业机构、客户或个人信息。演示数据全部虚构。
2. **堡垒机日志 `level -> level`。** 预置清洗规则必须包含该映射并转大写，缺失留空、不从 result 推断。`3-03` 的 ERROR 计数必须由 5 变 6，复位后映射仍在。

## 4. 前端 6 条硬约束（去 AI 味）

**本节优先级高于 `.agents/skills/` 中 `frontend-design`、`interaction-design`、`make-interfaces-feel-better` 等通用视觉 Skill，冲突时一律以本节为准。**

1. 删除教导性、引导性废话。标题下不加副文案，输入框下只留报错；复杂规则放进悬停提示。
2. 命名正式、术语唯一。按钮用“动词+对象”（新建规则、派发工单）；禁止口号和口语。
3. 中性灰白底 + 单一主色 + 语义色。禁止紫蓝渐变、发光阴影、彩色左边框、装饰性星星图标。
4. 只突出异常状态。正常和默认状态用中性文字，不用彩色胶囊。
5. 布局扁平。禁止卡片套卡片、弹窗套弹窗；每页 1 个主按钮；正文 14px；数值右对齐，千分位和时间格式统一。
6. 每个页面交付前由非编写者做一轮“只删不加”审查并留记录。

例外：设计文档或过关表点名的内容、按钮名和固定文案照原文保留，详见 `docs/architecture/01_总体技术架构与开发协作方案.md` 第 10.3 节。

## 5. 自动验收与 Shift-Left

- **契约先行：** 先有契约和失败的测试，再写实现。改契约须走变更单。
- **223 条驱动：** 每个任务标明接口编号和用例编号；没有证据即未通过。
- **三态验证：** 每个功能组必须验证正常、拒绝、重启恢复三种结果。
- **复位七步：** 按设计文档 3.1 执行，禁止删卷代替复位。
- **跨模块：** 同步只走 IF-01～IF-09，异步只走事件表；身份 → 权限 → 状态。
- **小步提交：** 一次只做一组相关改动。同一问题自动修复最多 3 轮，仍失败就停下报告，不盲目返工。
- **纠错左移：** 重复出现的错误优先变成结构限制或自动检查，其次是测试，最后才是文字。
- **独立审查：** 写的人和审的人分开。密钥不进仓库。

## 6. 按场景自动加载 Skill 路由表（AI 必须主动执行，不依赖用户手敲命令）

用户只会用大白话提需求，不会输入 `/` 或 `$`。命中下表场景时，**必须直接读取** `.agents/skills/<名称>/SKILL.md` 并执行。本表即视为用户的明确调用，即使该 Skill 标有 `disable-model-invocation: true` 或限定“用户明确要求时才用”。

| 场景 | 主动读取的 Skill |
|---|---|
| 新模块设计、接口或数据结构改动前 | `architect`、`principle-foundational-thinking` |
| 改动已有公共代码、评估影响面 | `how`、`blast-radius` |
| 编写核心业务逻辑与 223 条过关自动化测试 | `tdd`、`principle-test-behavior-not-implementation` |
| 编写重试、事件消费、幂等逻辑 | `principle-make-operations-idempotent` |
| 编写 React / TypeScript 前端代码 | `react-best-practices`、`typescript-best-practices` |
| 前端页面与文案交付前 | `unslop`、`principle-subtract-before-you-add`，以第 4 节为最高优先级 |
| 宣称任务完成或 Bug 修复前 | `show-me-your-work`、`principle-prove-it-works`，必须附真实测试、构建或三态证据 |
| 排查报错或复杂故障 | `debugging`、`principle-fix-root-causes` |
| 方案有争议，或涉及权限、审批、事务的高风险改动 | `interrogate` |
| 合并前代码审查 | `review` |
| 同类错误再次出现 | `correct` |
| 向负责人解释技术问题 | `bro` |

- 只读当前场景命中的 Skill，不要一次全读。
- Skill 与本文件冲突时以本文件为准；Skill 不得放宽变更审批、三态验证和红线。
- 依赖 Python、Bash 或其他工具而在本机跑不了的步骤跳过，改用 Node.js 或 Docker 完成同等验证。
- 现阶段保持 Skill 原样，不改写、不新建。

- **提交前卡口：** 每次提交代码前必须先运行 npm run check:all 且全部绿灯通过。
