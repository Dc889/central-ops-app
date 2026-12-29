# 土豆姐原版 Skill 清单与 Windows 放置方案

所有 Skill 均保存上游原文件，没有翻译、删改或重命名。本清单是另外写的说明，不会随 Skill 一起装进项目。

## 下载来源与数量

按指定地址拉取，共 **63 个 Skill**：pstack 34 个、noodle 29 个。其中 2 个同名，合并后 **61 个**。

| 来源 | 提交版本 | 提交时间（北京时间） | 本地目录 | Skill 数 |
|---|---|---|---|---|
| [poteto/plugins](https://github.com/poteto/plugins) | 74dd2291e8e3 | 2026-06-07 11:56 | `from-plugins/pstack/` | 34 |
| [poteto/noodle](https://github.com/poteto/noodle) | 82d2921c5237 | 2026-03-19 15:41 | `from-noodle/.agents/skills/` | 29 |
| [cursor/plugins](https://github.com/cursor/plugins) | 21a2ea88a5d7 | 2026-12-29 17:20 | `from-cursor-plugins/pstack/` | 60 |

**版本提醒：** 指定的 `poteto/plugins` 主分支停留在 pstack **0.9.0**。它的插件说明把官方主页和仓库指向 [cursor/plugins 的 pstack](https://github.com/cursor/plugins/tree/main/pstack)，那里现在是 **0.15.51**，有 60 个 Skill，包含旧版全部 34 个名字及 26 个新 Skill。因此另外下载并原样保存了新版。

`ready-to-copy/` 严格按本次指定的两个地址生成。如果希望一开始就用当前维护的原版，建议选 `ready-to-copy-latest/`（60 + 29 − 2 = **87 个**）。两者只能选一个，不要叠加复制。

## 目录结构

```text
/workspace/central-ops-skills-pack/
├── from-plugins/pstack/                  指定来源的完整 pstack，含 README、许可证、插件配置和专属助手
├── from-noodle/                          指定来源的 noodle Skill 和许可证
├── from-cursor-plugins/pstack/           另附：当前维护的完整新版 pstack
├── ready-to-copy/.agents/skills/         指定来源合并包：61 个
├── ready-to-copy-latest/.agents/skills/  新版备选合并包：87 个
├── README.md                            本清单
└── SOURCE-MANIFEST.json                 来源、版本和逐文件校验值
```

两个待复制目录都另附 `THIRD_PARTY_LICENSES/`。以后把项目交给同事或提交版本记录时，请把许可证一并放到项目的 `docs/` 等目录，保留 MIT 许可证声明。

## 同名 Skill 的处理

| 名称 | pstack 0.9.0 | noodle | 主合并包采用 |
|---|---|---|---|
| reflect | 5 个文件，21,293 字节；三个助手并行复盘 | 1 个文件，2,953 字节；复盘并写入 brain/ | pstack，内容更完整 |
| unslop | 1 个文件，6,386 字节 | 1 个文件，4,290 字节 | pstack，内容更完整 |

新版备选包中，这两个 Skill 采用新版 pstack 自己的版本（分别 1,396 和 2,380 字节）。新版是作者精简过的，保留同版本可保证总入口 poteto-mode 与配套 Skill 一致。所有未采用的版本都保留在各自的 `from-…/` 目录。noodle 的 reflect 用于把复盘写进 `brain/`，noodle 的 unslop 用于清理文字中的 AI 腔。

## 指定来源的完整清单

下表根据文件内容判断，**尚未在用户电脑 DC 上实际运行**。“可直接用”表示该 Skill 主要是通用文字指导，Windows 上的 Cursor、Codex，以及从 Orca 启动的这两个工具，都可以读取使用。其余 Skill 也能被发现，但部分步骤依赖额外工具或特定环境。

“点名触发”表示原文件设置了 `disable-model-invocation: true`，Cursor 中要输入 /名称 才会调用；总入口 poteto-mode 在执行时会引用相应 Skill。Codex 用自己的配置控制自动调用，因此在 Codex 中也建议明确点名。

### 一、工作流类（31 个）

| Skill | 来源 | 做什么 | Cursor 触发方式 | Windows + Cursor / Codex / Orca 使用情况 |
|---|---|---|---|---|
| [poteto-mode](ready-to-copy/.agents/skills/poteto-mode/SKILL.md) | pstack | 土豆姐的总入口，按任务选择开发步骤，再调用其他 Skill。 | 点名触发 | 原版保留，用时注意：依赖 Cursor 专属助手 poteto-agent、另一插件 cursor-team-kit 的 deslop、control-cli、control-ui，以及 Cursor 内置的 create-skill、babysit；默认模型写死为 composer-2.5-fast、gpt-5.5-high-fast、claude-opus-4-8-thinking-xhigh 等。它本身没有附带脚本。 |
| [architect](ready-to-copy/.agents/skills/architect/SKILL.md) | pstack | 写代码前先定好数据结构和接口，再跟进开发。 | 点名触发 | 原版保留，用时注意：需要并行助手；默认模型为 claude-opus-4-8-thinking-xhigh、gpt-5.5-high-fast、composer-2.5-fast。 |
| [arena](ready-to-copy/.agents/skills/arena/SKILL.md) | pstack | 让几个 AI 分别做同一件事，再挑最好的部分合起来。 | 点名触发 | 原版保留，用时注意：需要并行助手；默认使用上述 Claude、GPT、Composer 三种模型；备选输出路径 /tmp/arena-… 是 Unix 路径，Windows 下需另指定临时目录。 |
| [interrogate](ready-to-copy/.agents/skills/interrogate/SKILL.md) | pstack | 让多个 AI 从不同角度给改动挑毛病。 | 点名触发 | 原版保留，用时注意：需要并行助手；默认使用上述三种模型，并使用 Cursor 的 Task 调用方式。 |
| [how](ready-to-copy/.agents/skills/how/SKILL.md) | pstack | 讲清楚现有代码怎么运行、某段功能该放在哪里。 | 可自动选用 | 原版保留，用时注意：指定默认模型和 Cursor 的 Task 调用方式；Codex 或 Orca 中可能要改用当前可用的助手。 |
| [why](ready-to-copy/.agents/skills/why/SKILL.md) | pstack | 追查某个设计当初为什么这么做。 | 可自动选用 | 原版保留，用时注意：指定默认模型；部分资料需要连接 Slack、Linear、Sentry 等外部服务，查询 GitHub 可能需要 gh。 |
| [figure-it-out](ready-to-copy/.agents/skills/figure-it-out/SKILL.md) | pstack | 遇到没有现成步骤的复杂任务，先设计一套可检查的做法。 | 点名触发 | 可直接用；它会调用 show-me-your-work，后者的记录脚本有 Windows 限制。 |
| [tdd](ready-to-copy/.agents/skills/tdd/SKILL.md) | pstack | 先写一个能暴露问题的检查，再修复，确认检查通过。 | 点名触发 | 可直接用 |
| [show-me-your-work](ready-to-copy/.agents/skills/show-me-your-work/SKILL.md) | pstack | 把长时间工作中的每个决定、原因和证据记成表格。 | 点名触发 | 原版保留，用时注意：scripts/log.sh 是 Bash 脚本，Windows PowerShell 不能直接运行，可用 Git for Windows 的 Git Bash；结尾核对依赖 Cursor 的对话记录。 |
| [reflect](ready-to-copy/.agents/skills/reflect/SKILL.md) | pstack | 复盘刚才的对话，把经验整理成修改 Skill 的建议。 | 点名触发 | 原版保留，用时注意：依赖 Cursor 对话记录、.cursor/skills/、create-skill 和指定模型；试用期间只记录建议，不要修改原版 Skill。 |
| [setup-pstack](ready-to-copy/.agents/skills/setup-pstack/SKILL.md) | pstack | 给不同工作分配要使用的 AI 模型，并保存配置。 | 可自动选用 | 原版保留，用时注意：写入用户目录下的 .cursor/rules/pstack-models.mdc，主要面向 Cursor；应按实际可用模型和额度配置。 |
| [automate-me](ready-to-copy/.agents/skills/automate-me/SKILL.md) | pstack | 从历史对话中总结用户习惯，生成专属工作方式。 | 点名触发 | 原版保留，用时注意：依赖 Cursor 对话记录和 create-skill，生成到 .cursor/skills/；会创建新 Skill，建议试用原版一段时间后再用。 |
| [adversarial-review](ready-to-copy/.agents/skills/adversarial-review/SKILL.md) | noodle | 强制换一种 AI 来审查当前改动。 | 可自动选用 | 原版保留，用时注意：必须调用 codex exec 或 claude -p；引用 brain/ 笔记，并使用 /tmp/ 和 mktemp 等 Unix 命令。 |
| [ast-grep](ready-to-copy/.agents/skills/ast-grep/SKILL.md) | noodle | 按代码结构查找内容，而不只是查找文字。 | 可自动选用 | 原版保留，用时注意：需要额外安装 ast-grep，示例命令采用 Unix shell 写法。 |
| [brain](ready-to-copy/.agents/skills/brain/SKILL.md) | noodle | 把项目经验保存到 brain/ 笔记目录，供以后继续使用。 | 可自动选用 | 原版保留，用时注意：依赖原 Noodle 项目的 brain/index.md 等笔记，本项目没有这些文件。 |
| [codex](ready-to-copy/.agents/skills/codex/SKILL.md) | noodle | 把一部分工作交给命令行版 Codex 执行。 | 可自动选用 | 原版保留，用时注意：需要安装并登录 Codex 命令行工具；写明 gpt-5.4、gpt-5.3-codex-spark，含 Unix shell 写法；注意 Codex 额度较贵。 |
| [commit](ready-to-copy/.agents/skills/commit/SKILL.md) | noodle | 按统一格式把代码改动保存为版本记录。 | 可自动选用 | 原版保留，用时注意：需要 Git 和项目版本记录；原文允许简单改动直接提交到当前分支（包括 main），应遵守本项目约定。 |
| [debugging](ready-to-copy/.agents/skills/debugging/SKILL.md) | noodle | 先重现问题，再找到真正原因并修复。 | 可自动选用 | 主要排查思路可直接用；原版保留，用时注意：部分引用和排查表针对 Noodle、tmux 环境。 |
| [execute](ready-to-copy/.agents/skills/execute/SKILL.md) | noodle | 拆分开发任务，逐步实现、检查并保存改动。 | 可自动选用 | 原版保留，用时注意：引用 Noodle 流程、brain/、pnpm 和 sh 脚本；原文要求完全自主、不询问用户，对外或不可逆操作仍须先获授权。 |
| [find-skills](ready-to-copy/.agents/skills/find-skills/SKILL.md) | noodle | 搜索并安装网上其他公开的 Skill。 | 可自动选用 | 原版保留，用时注意：需要 pnpm/pnpx；触发范围较宽，试用期间不要自动安装额外 Skill。 |
| [meditate](ready-to-copy/.agents/skills/meditate/SKILL.md) | noodle | 整理和清理项目笔记，检查 Skill 之间的重复内容。 | 可自动选用 | 原版保留，用时注意：依赖 brain/、Claude 记忆目录和 Bash 脚本；可能修改 Skill，试用期间不要用它改原版。 |
| [noodle](ready-to-copy/.agents/skills/noodle/SKILL.md) | noodle | 使用和配置土豆姐自己的 Noodle 多 AI 调度工具。 | 可自动选用 | 原版保留，用时注意：需要另装 Noodle 并配置 .noodle.toml，示例含特定模型名。 |
| [oops](ready-to-copy/.agents/skills/oops/SKILL.md) | noodle | 修复构建失败、测试环境异常等基础环境问题。 | 可自动选用 | 原版保留，用时注意：以 Noodle、Go 和 tmux 环境为主，需让 AI 按本项目实际环境排查。 |
| [plan](ready-to-copy/.agents/skills/plan/SKILL.md) | noodle | 为大一点的任务收集资料并写成阶段计划。 | 可自动选用 | 原版保留，用时注意：计划写入 brain/plans/，查找 Skill 时指向 .claude/skills/，示例含特定模型名。 |
| [refine](ready-to-copy/.agents/skills/refine/SKILL.md) | noodle | 通过提问把含糊的待办事项变成明确任务。 | 可自动选用 | 原版保留，用时注意：依赖 brain/todos.md。 |
| [review](ready-to-copy/.agents/skills/review/SKILL.md) | noodle | 只审查方案或代码，列出问题和取舍，不直接修改。 | 可自动选用 | 原版保留，用时注意：会读取或写入 brain/，查找其他 Skill 时指向 .claude/skills/；审查思路本身可直接参考。 |
| [ruminate](ready-to-copy/.agents/skills/ruminate/SKILL.md) | noodle | 翻查过去的对话，找出还没记录下来的经验和问题。 | 可自动选用 | 原版保留，用时注意：依赖 Python 脚本，而用户电脑没有可用 Python；路径写死为 .claude/skills/…，并依赖 Claude/Codex 历史记录。 |
| [schedule](ready-to-copy/.agents/skills/schedule/SKILL.md) | noodle | 给 Noodle 安排下一批要执行的工作。 | 可自动选用 | 原版保留，用时注意：依赖 Noodle 调度流程、.noodle/ 文件和指定模型名。 |
| [skill-creator](ready-to-copy/.agents/skills/skill-creator/SKILL.md) | noodle | 指导创建或更新一个 Skill。 | 可自动选用 | 原版保留，用时注意：创建、校验和打包脚本需要 Python，部分内容面向 Claude；引用的 FORMS.md 等示例文件在上游包中也不存在。现阶段不要新建 Skill。 |
| [todo](ready-to-copy/.agents/skills/todo/SKILL.md) | noodle | 新增、查看或完成 brain/todos.md 里的待办事项。 | 可自动选用 | 原版保留，用时注意：依赖 brain/todos.md。 |
| [worktree](ready-to-copy/.agents/skills/worktree/SKILL.md) | noodle | 给并行开发的几个 AI 各建独立工作目录，避免互相覆盖。 | 可自动选用 | 原版保留，用时注意：要求使用 noodle worktree，需要另装 Noodle 和 Git；会创建符号链接，Windows 上可能受限。 |

### 二、原则类（20 个）

| Skill | 来源 | 做什么 | Cursor 触发方式 | Windows + Cursor / Codex / Orca 使用情况 |
|---|---|---|---|---|
| [principle-laziness-protocol](ready-to-copy/.agents/skills/principle-laziness-protocol/SKILL.md) | pstack | 优先删掉多余内容，用最少的代码解决问题。 | 点名触发 | 可直接用 |
| [principle-foundational-thinking](ready-to-copy/.agents/skills/principle-foundational-thinking/SKILL.md) | pstack | 写代码前先确定核心数据结构和开发顺序。 | 点名触发 | 可直接用 |
| [principle-redesign-from-first-principles](ready-to-copy/.agents/skills/principle-redesign-from-first-principles/SKILL.md) | pstack | 加入新需求时，像一开始就考虑了它那样重新设计。 | 点名触发 | 可直接用 |
| [principle-subtract-before-you-add](ready-to-copy/.agents/skills/principle-subtract-before-you-add/SKILL.md) | pstack | 新增或重构前，先清掉无用和重复的东西。 | 点名触发 | 可直接用 |
| [principle-minimize-reader-load](ready-to-copy/.agents/skills/principle-minimize-reader-load/SKILL.md) | pstack | 让代码容易读懂，减少绕来绕去的层级和隐藏状态。 | 点名触发 | 可直接用 |
| [principle-outcome-oriented-execution](ready-to-copy/.agents/skills/principle-outcome-oriented-execution/SKILL.md) | pstack | 分阶段改造时，每一步都朝最终目标推进。 | 点名触发 | 可直接用 |
| [principle-experience-first](ready-to-copy/.agents/skills/principle-experience-first/SKILL.md) | pstack | 遇到取舍时，优先考虑用户用起来是否方便。 | 点名触发 | 可直接用 |
| [principle-exhaust-the-design-space](ready-to-copy/.agents/skills/principle-exhaust-the-design-space/SKILL.md) | pstack | 没有先例的设计，先做两三个不同样稿再比较。 | 点名触发 | 可直接用 |
| [principle-build-the-lever](ready-to-copy/.agents/skills/principle-build-the-lever/SKILL.md) | pstack | 做一个工具来完成或验证工作，而不是全靠手工。 | 点名触发 | 可直接用 |
| [principle-boundary-discipline](ready-to-copy/.agents/skills/principle-boundary-discipline/SKILL.md) | pstack | 在外部输入进入系统的地方统一检查，内部逻辑保持简单。 | 点名触发 | 可直接用 |
| [principle-type-system-discipline](ready-to-copy/.agents/skills/principle-type-system-discipline/SKILL.md) | pstack | 用数据类型限制错误情况，让不该发生的状态无法写出。 | 点名触发 | 可直接用 |
| [principle-make-operations-idempotent](ready-to-copy/.agents/skills/principle-make-operations-idempotent/SKILL.md) | pstack | 让操作重复执行也不会出错或产生重复数据。 | 点名触发 | 可直接用 |
| [principle-migrate-callers-then-delete-legacy-apis](ready-to-copy/.agents/skills/principle-migrate-callers-then-delete-legacy-apis/SKILL.md) | pstack | 换成新接口时，把旧调用方全部迁移并删除旧接口。 | 点名触发 | 可直接用 |
| [principle-separate-before-serializing-shared-state](ready-to-copy/.agents/skills/principle-separate-before-serializing-shared-state/SKILL.md) | pstack | 多人并行时尽量各管各的数据，避免同时改同一处。 | 点名触发 | 可直接用 |
| [principle-prove-it-works](ready-to-copy/.agents/skills/principle-prove-it-works/SKILL.md) | pstack | 说完成之前，必须实际运行并检查真实结果。 | 点名触发 | 可直接用 |
| [principle-fix-root-causes](ready-to-copy/.agents/skills/principle-fix-root-causes/SKILL.md) | pstack | 先重现问题，追到根因再修，不只掩盖表面现象。 | 点名触发 | 可直接用 |
| [principle-sequence-verifiable-units](ready-to-copy/.agents/skills/principle-sequence-verifiable-units/SKILL.md) | pstack | 把大任务拆成一小步一小步、每步都能检查的工作。 | 点名触发 | 可直接用 |
| [principle-guard-the-context-window](ready-to-copy/.agents/skills/principle-guard-the-context-window/SKILL.md) | pstack | 大量资料交给其他 AI 助手处理，避免主对话被塞满。 | 点名触发 | 可直接用 |
| [principle-never-block-on-the-human](ready-to-copy/.agents/skills/principle-never-block-on-the-human/SKILL.md) | pstack | 可撤回的事情先做再给用户看，重要决定才停下来询问。 | 点名触发 | 可直接用；发送、删除、合并等不可逆或对外操作仍须取得用户授权。 |
| [principle-encode-lessons-in-structure](ready-to-copy/.agents/skills/principle-encode-lessons-in-structure/SKILL.md) | pstack | 同样的问题反复出现时，把它变成自动检查或固定机制。 | 点名触发 | 可直接用 |

### 三、前端、代码规范与质量类（10 个）

| Skill | 来源 | 做什么 | Cursor 触发方式 | Windows + Cursor / Codex / Orca 使用情况 |
|---|---|---|---|---|
| [frontend-design](ready-to-copy/.agents/skills/frontend-design/SKILL.md) | noodle | 指导制作有鲜明风格、可用于正式产品的前端页面。 | 可自动选用 | 原版保留，用时注意：鼓励鲜明字体、渐变纹理和动画，可能与本项目克制的正式商务界面要求冲突；使用时提醒 AI 以本项目界面要求为准。 |
| [interaction-design](ready-to-copy/.agents/skills/interaction-design/SKILL.md) | noodle | 设计页面上的操作反馈、动画和切换效果。 | 可自动选用 | 原版保留，用时注意：推荐 Framer Motion 等动画库，本项目是正式商务软件，使用时保持克制。 |
| [make-interfaces-feel-better](ready-to-copy/.agents/skills/make-interfaces-feel-better/SKILL.md) | noodle | 打磨页面的字体、对齐、边框和动画等细节。 | 可自动选用 | 可直接用；文中提到的 macOS 只涉及网页字体渲染，不影响 Windows。 |
| [react-best-practices](ready-to-copy/.agents/skills/react-best-practices/SKILL.md) | noodle | 让 React 前端页面运行更快的一组规范。 | 可自动选用 | 可直接用；仅适用于采用 React 的前端。 |
| [quality](ready-to-copy/.agents/skills/quality/SKILL.md) | noodle | 完成后检查工作是否正确、有没有超出范围、是否符合原则。 | 可自动选用 | 原版保留，用时注意：面向 Noodle 自动执行流程，要求读取 brain/principles.md 并输出 stage_message；检查思路可参考。 |
| [typescript-best-practices](ready-to-copy/.agents/skills/typescript-best-practices/SKILL.md) | pstack | 编写和检查 TypeScript 代码的规范。 | 可自动选用 | 可直接用 |
| [ts-best-practices](ready-to-copy/.agents/skills/ts-best-practices/SKILL.md) | noodle | 另一份 TypeScript 类型安全规范，帮助减少数据类型错误。 | 可自动选用 | 可直接用；与 typescript-best-practices 用途相近，但内容不同，两份都保留。 |
| [go-best-practices](ready-to-copy/.agents/skills/go-best-practices/SKILL.md) | noodle | 用 Go 语言编写和检查代码的规范。 | 可自动选用 | 可直接用；仅适用于 Go 代码。 |
| [testing](ready-to-copy/.agents/skills/testing/SKILL.md) | noodle | 指导编写测试、修复测试失败和准备测试数据。 | 可自动选用 | 原版保留，用时注意：使用 Noodle 项目的测试流程，大量依赖 pnpm 和 Noodle 专用脚本；实际验证应运行本项目的检查。 |
| [unslop](ready-to-copy/.agents/skills/unslop/SKILL.md) | pstack | 去掉文字中明显的 AI 腔，让文档和回复更自然。 | 可自动选用 | 可直接用；它处理文字表达，不是专门的前端页面规范。 |

新版其余 34 个同名 Skill 的用途与上面基本一致，但内容已更新。新版 poteto-mode 仍涉及 Cursor 专用插件和助手，并附带脚本；默认模型更新为 opus 5.5、fable 5.2、gemini 4 neon 等。以下新增 Skill 只在 from-cursor-plugins/ 和 ready-to-copy-latest/ 中。

### 附：新版 pstack 新增的 Skill（26 个）

| Skill | 来源 | 做什么 | Cursor 触发方式 | Windows + Cursor / Codex / Orca 使用情况 |
|---|---|---|---|---|
| [benchmark-checklist](ready-to-copy-latest/.agents/skills/benchmark-checklist/SKILL.md) | 新版 pstack | 报告性能提升前，核对测速方法是否可靠。 | 点名触发 | 可直接用 |
| [blast-radius](ready-to-copy-latest/.agents/skills/blast-radius/SKILL.md) | 新版 pstack | 上线前实际运行代码，查清改动还会影响哪些地方。 | 点名触发 | 可直接用 |
| [bro](ready-to-copy-latest/.agents/skills/bro/SKILL.md) | 新版 pstack | 把上一条回复改成没有术语的大白话。 | 点名触发 | 可直接用 |
| [correct](ready-to-copy-latest/.agents/skills/correct/SKILL.md) | 新版 pstack | 找出 AI 反复犯的错，改成架构、类型或自动检查来防止再犯。 | 点名触发 | 可直接用 |
| [create-formal-verification-skill](ready-to-copy-latest/.agents/skills/create-formal-verification-skill/SKILL.md) | 新版 pstack | 为关键代码生成一个用数学方法验证的项目专用 Skill。 | 点名触发 | 原版保留，用时注意：会创建新 Skill，可能需要 TLA+、Lean 等验证工具。 |
| [create-verification-skill](ready-to-copy-latest/.agents/skills/create-verification-skill/SKILL.md) | 新版 pstack | 生成一个像真实用户一样操作和检查应用的项目专用 Skill。 | 点名触发 | 原版保留，用时注意：会创建新 Skill，现阶段先不要运行。 |
| [in-your-own-words](ready-to-copy-latest/.agents/skills/in-your-own-words/SKILL.md) | 新版 pstack | 让 AI 用自己的话复述它理解的用户目标。 | 点名触发 | 可直接用 |
| [ketchup](ready-to-copy-latest/.agents/skills/ketchup/SKILL.md) | 新版 pstack | 用大白话汇总用户离开后发生的变化和待决定事项。 | 点名触发 | 可直接用 |
| [ketchup-video](ready-to-copy-latest/.agents/skills/ketchup-video/SKILL.md) | 新版 pstack | 把进展做成带字幕的简短视频来汇报。 | 点名触发 | 原版保留，用时注意：需要制作视频的环境，使用前确认所需工具。 |
| [maintain-formal-verification-skill](ready-to-copy-latest/.agents/skills/maintain-formal-verification-skill/SKILL.md) | 新版 pstack | 代码变化后，同步更新数学验证内容。 | 点名触发 | 原版保留，用时注意：依赖已有的形式化验证环境和相应工具。 |
| [maintain-verification-skill](ready-to-copy-latest/.agents/skills/maintain-verification-skill/SKILL.md) | 新版 pstack | 定期检查并更新项目的自动验收 Skill。 | 点名触发 | 原版保留，用时注意：依赖已有的项目验证 Skill，可能修改文件。 |
| [make-bot-ui](ready-to-copy-latest/.agents/skills/make-bot-ui/SKILL.md) | 新版 pstack | 制作能通过网络通知唤醒 Grok Bot 的页面或面板。 | 点名触发 | 原版保留，用时注意：针对 Grok Bot 的 Webhook 和 Tailscale，本项目通常用不到。 |
| [no-comments](ready-to-copy-latest/.agents/skills/no-comments/SKILL.md) | 新版 pstack | 派专门的助手清理不必要的代码注释。 | 点名触发 | 原版保留，用时注意：依赖插件附带的 comment-sicko 助手，只复制 Skill 不会注册该助手。 |
| [no-prose](ready-to-copy-latest/.agents/skills/no-prose/SKILL.md) | 新版 pstack | 把给 AI 看的文字规定尽量改成代码和自动检查。 | 点名触发 | 可直接用 |
| [poteto-help](ready-to-copy-latest/.agents/skills/poteto-help/SKILL.md) | 新版 pstack | 帮助选择适合当前任务的 pstack Skill 或步骤。 | 点名触发 | 原版保留，用时注意：部分链接指向插件根目录的 README.md 和 docs/，可到 from-cursor-plugins/pstack/ 查看。 |
| [principle-attack-the-premise](ready-to-copy-latest/.agents/skills/principle-attack-the-premise/SKILL.md) | 新版 pstack | 几次修复因同一个假设失败时，直接验证这个假设。 | 点名触发 | 可直接用 |
| [principle-explain-the-number](ready-to-copy-latest/.agents/skills/principle-explain-the-number/SKILL.md) | 新版 pstack | 相信或汇报一个数字前，先确认它测的确实是目标。 | 点名触发 | 可直接用 |
| [principle-model-the-domain](ready-to-copy-latest/.agents/skills/principle-model-the-domain/SKILL.md) | 新版 pstack | 用清楚的业务数据结构表示系统状态。 | 点名触发 | 可直接用 |
| [principle-test-behavior-not-implementation](ready-to-copy-latest/.agents/skills/principle-test-behavior-not-implementation/SKILL.md) | 新版 pstack | 测试用户能观察到的功能，而不是内部实现细节。 | 点名触发 | 可直接用 |
| [recall](ready-to-copy-latest/.agents/skills/recall/SKILL.md) | 新版 pstack | 根据历史对话和当前状态，恢复之前的工作上下文。 | 点名触发 | 原版保留，用时注意：需要读取历史对话和共享记录，不同工具保存记录的位置可能不同。 |
| [reframe](ready-to-copy-latest/.agents/skills/reframe/SKILL.md) | 新版 pstack | 帮用户找到准确的专业术语，并重新描述需求。 | 点名触发 | 可直接用 |
| [sharpen](ready-to-copy-latest/.agents/skills/sharpen/SKILL.md) | 新版 pstack | 把任务想得更深，并据此改写给 AI 的要求。 | 点名触发 | 可直接用 |
| [statechart](ready-to-copy-latest/.agents/skills/statechart/SKILL.md) | 新版 pstack | 检查系统状态变化的模型，并画出状态图。 | 点名触发 | 原版保留，用时注意：需要 TLA+/TLC 或 Lean 4 等额外工具。 |
| [swarm](ready-to-copy-latest/.agents/skills/swarm/SKILL.md) | 新版 pstack | 让多个 AI 并行工作，最后汇总成一份报告。 | 点名触发 | 原版保留，用时注意：需要并行助手，默认写有 claude-opus-5-5-high-fast。 |
| [teach](ready-to-copy-latest/.agents/skills/teach/SKILL.md) | 新版 pstack | 结合 how 和 why，把一段工作讲到让人真正明白。 | 点名触发 | 可直接用；它调用的 how 和 why 仍有各自的模型和工具依赖。 |
| [technical-writing](ready-to-copy-latest/.agents/skills/technical-writing/SKILL.md) | 新版 pstack | 按分层结构编写清楚的技术文档。 | 点名触发 | 可直接用 |

## Windows 项目目录放置方案

等用户电脑 DC 上的独立方案任务结束后再复制。本次没有操作用户电脑。

1. 从 `ready-to-copy/` 和 `ready-to-copy-latest/` 中选一个。
2. 把所选目录中 `.agents/skills/` 下的各个 Skill 文件夹，完整复制到 `C:\Users\dc948\Project\central-ops-app\.agents\skills\`。
3. 确认最终路径是 `central-ops-app\.agents\skills\architect\SKILL.md`，不要多套一层目录。可直接在文件资源管理器地址栏输入这个路径。
4. 复制前检查目标目录有没有同名 Skill。已有其他 Skill 时只合并新增内容，不要删除或覆盖整个 `.agents`。使用普通复制即可，不需要创建 Windows 符号链接。
5. 后续纳入 Git 时，建议保留原文件的换行格式，避免自动转换导致与下载的原版不一致。

以下 PowerShell 命令假设打包内容已传到 `D:\central-ops-skills-pack\`，请换成实际路径。要用新版时，把路径中的 `ready-to-copy` 换成 `ready-to-copy-latest`。遇到同名目录会停止，不会覆盖。

```powershell
$src = 'D:\central-ops-skills-pack\ready-to-copy\.agents\skills'
$dst = 'C:\Users\dc948\Project\central-ops-app\.agents\skills'
$conflicts = Get-ChildItem -LiteralPath $src -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $dst $_.Name) }
if ($conflicts) {
  throw ('目标目录已有同名 Skill，未复制：' + (($conflicts | ForEach-Object Name) -join ', '))
}
New-Item -ItemType Directory -Force -Path $dst | Out-Null
Get-ChildItem -LiteralPath $src -Directory | ForEach-Object {
  Copy-Item -LiteralPath $_.FullName -Destination $dst -Recurse
}
(Get-ChildItem -LiteralPath $dst -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'SKILL.md') }).Count
```

### Cursor 和 Codex 如何加载

- **Cursor**：自动发现项目内的 `.agents/skills/` 和 `.cursor/skills/`。任务符合描述时会自动选用；也可以在对话中输入 /architect、/poteto-mode 手动调用。见 [Cursor 官方文档](https://cursor.com/docs/skills)。
- **Codex**：从启动目录自动查找 `.agents/skills/`；在 Git 项目中还会向上查到仓库根目录。官方文档没有把 `.cursor/skills/` 列为加载目录。可输入 /skills 查看列表，或输入 $architect、$poteto-mode 点名调用。见 [Codex 官方文档](https://developers.openai.com/codex/skills)。
- **Orca**：Skill 管理支持共享的 `.agents/skills/`。在 Orca 中启动 Cursor 或 Codex 时，让它们以项目目录为工作目录。若 Orca 为任务另开了独立工作目录，要确认那里也带有这些文件。未实测 Antigravity（Gemini）和 Grok 的加载情况。见 [Orca 文档](https://github.com/stablyai/orca/blob/3414917b708cf853b138a197c6ad5b5a1720adb8/docs/site/content/docs/cli/skills.mdx)。

**推荐只放一份到 `.agents/skills/`**，Cursor 和 Codex 共用。`.cursor/skills/` 可作为只给 Cursor 使用的备选位置；不建议两边各放一份，以免重复或版本不一致。复制后重新开启会话，分别查看列表，或让 AI 读取一个简单 Skill，例如：`请读取 .agents/skills/principle-prove-it-works/SKILL.md，用一句话说明它的要求。`

只复制 Skill 不会安装整个 pstack 插件，因此 **poteto-agent 专属助手不会自动注册**。Cursor 可另外用 /add-plugin pstack 安装完整插件，但插件可能是更新的版本，并与项目内同名 Skill 同时出现。要保持这次下载的原版，优先使用当前保存的固定版本。缺少 `cursor-team-kit` 等依赖时，让 AI 先说明缺什么，不要擅自修改原文件。
