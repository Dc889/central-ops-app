# 演示数据馈送服务

用 Node.js 22 或更高版本启动，不需要安装依赖。在仓库根目录运行：

```powershell
node infra/demo-feed/index.mjs
```

服务每 10 分钟循环一次。默认加载 compute、logs、service、gateway、ai 五个模块。当前五个模块均为占位实现，只由调度器记录调用次数，不产生业务数据；接入真实实现后才会向对应服务发送数据。

只跑一轮，10 分钟后退出：

```powershell
node infra/demo-feed/index.mjs --once
```

选择模块和服务地址：

```powershell
node infra/demo-feed/index.mjs --loop --feeds=compute,logs,service,gateway,ai --base=http://127.0.0.1:18080 --gateway=http://127.0.0.1:18081 --control=http://127.0.0.1:8095
```

指定起点并保存进度，重启时使用完全相同的命令：

```powershell
node infra/demo-feed/index.mjs --start-at=2026-12-30T12:00:00Z --state=infra/demo-feed/.runtime/state.json
```

`--start-at` 接受带时区的 ISO 时间或 Unix 毫秒时间戳；默认是当前时间。起点在未来时等待，在过去时按顺序补跑到期事件。`--state` 是可选的进度文件，路径相对于运行命令的目录。更换剧本、模块列表、循环方式或起点时使用新的进度文件。同一个进度文件只供一个进程使用。不加 `--state` 时只在当前进程内去重。

浏览器打开以下地址即可查看：

- `http://127.0.0.1:8096/health`：服务是否响应，以及调度是否运行。
- `http://127.0.0.1:8096/status`：当前循环编号、循环内秒数、最近 50 个事件、各模块累计事件数、tick 数和错误数。

状态接口只监听本机。按 Ctrl+C 停止。模块执行失败时进程退出并返回非零退出码；带进度文件重新启动后，从未完成的调用继续。参数、端口或进度异常时查看终端提示。

## 时间剧本

`timeline.json` 使用 `duration_sec`、`tick_sec`、`events`。每个事件包含唯一 `id`、`minute`、`at_sec`、`kind`、`params` 和 `duration_sec`；minute 是 at_sec 除以 60。

| 时间 | 事件 |
| --- | --- |
| 0 秒 | clock.reset，仅标记逻辑循环起点 |
| 30—120 秒 | background，低量正常数据 |
| 120—240 秒 | compute.ramp，HOST000001 的槽位 2 从 60 升到 92 |
| 240—330 秒 | compute.hold、logs.error_burst，同一演示账号的 BASTION 失败日志 6 条 |
| 330—390 秒 | gateway.mixed、ai.agent_run |
| 390—450 秒 | service.ticket_flow、service.survey_submit，仅有待评价记录时提交 |
| 450—540 秒 | compute.cool，从 92 降到 60 |
| 540—600 秒 | status.snapshot，空闲阶段 |

事件起点调用一次 runEvent。从第 30 秒起，每 10 秒向所有启用模块发送 tick；模块根据 ctx.activeEvents 判断当前阶段，空闲阶段不发送业务数据。同秒按剧本顺序执行事件，再发 tick；所有调用串行，执行较慢时按墙钟顺序追赶。duration_sec 是给模块的持续时长，模块用 tick 推进，不应在 runEvent 内等待整个持续时长。

## 模块接入约定

每个 `feeds/<名称>.mjs` 提供两个异步入口：

```js
export async function runEvent(ctx, event) {}
export async function tick(ctx, t) {}
```

`t` 是循环内秒数。background 的 runEvent 广播给全部启用模块；带模块前缀的事件只发给该模块。clock.reset 和 status.snapshot 只记在调度状态中，不调用后端。事件返回值不参与调度；模块抛错表示本次调用失败。

ctx 提供以下字段：

- base、gateway、control：服务地址。
- auth：按需调用 `await ctx.auth.login()` 或 `await ctx.auth.loginConsole()`；默认虚构账号 admin01，口令 Mock@2026demo。仅加载模块不会触发登录。
- http、gatewayHttp、controlHttp：相互独立的 JSON 客户端，使用 `request(path, {method, body, idempotencyKey})`，返回完整响应 JSON。
- cycleId、eventId、idempotencyKey：本次调用的循环、事件和稳定幂等键。tick 的事件编号为 tick:秒数，最终幂等键还包含模块名。
- t、activeEvents、demo_feed：当前秒数、当前持续事件列表和演示标识。
- counts：调度器拥有的计数，模块只读；调用成功后由调度器累加，模块不要重复计数。

需要写请求安全字段时调用 `ctx.http.setSecurity({csrfToken, resetEpoch})`。客户端也会接收响应头中的 X-CSRF-Token、X-Reset-Epoch。普通与控制台 Cookie 分开保存，控制台 Cookie 仅发往 `/api/v1/demo/`。网关、采集控制地址使用独立客户端，不携带后端登录 Cookie。

同一循环同一模块同一事件成功后跳过重复调用。状态文件通过临时文件加重命名保存，支持重启恢复。外部写入成功与本地进度落盘之间仍存在中断窗口；真实模块必须向支持幂等的下游传递 ctx.idempotencyKey，或通过查询已有数据再写入来避免重复。一个事件包含多个写操作时，使用该键加操作标识派生不同子键。调度器不保证下游具备幂等能力。

演示数据带 demo_feed:true，日志账号使用 demo_feed_account，固定来源地址使用 198.51.100.20。日志模块必须保留 level 到 level 的大写映射，缺失留空，不根据 result 推断。clock.reset 不执行数据复位；HTTP 客户端拒绝写入演示复位接口。

## 验证

在仓库根目录运行：

```powershell
node --test infra/demo-feed/*.test.mjs
```

测试覆盖剧本正常与拒绝、墙钟顺序、循环去重、状态文件恢复、失败重试、Cookie 分离、HTTP 拒绝、模块加载、状态接口和命令行参数，无需真实后端。

接口关联：普通登录 API-M01-001，控制台登录 `/api/v1/demo/login`。本目录测试属于馈送器单测，不代表 223 条业务验收用例通过；业务接口编号及用例证据由各模块接入通道补充。
