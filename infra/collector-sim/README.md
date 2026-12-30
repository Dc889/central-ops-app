# 独立采集端

独立采集端默认每 2 秒读取运行环境的真实 CPU、内存和负载均值，并为 `HOST000004`～`HOST000007` 在 CMDB 登记的算力卡（槽位 1～8）生成指标。仅使用 Node.js 22 内置模块。

对应接口：API-M06-027（下发回执）、API-M06-028（指标上报）、API-M06-037（拉取下发指令）。对应验收用例：5-03、5-04、5-06～5-08、5-E4、5-E5。

## 启动

在仓库根目录运行：

```powershell
node infra/collector-sim/collector.mjs --target http://127.0.0.1:8080
```

真实平台上先建立并下发采集任务，使用 dispatch 模式：

```powershell
$env:COLLECTOR_TOKEN = "<采集端服务凭据>"
node infra/collector-sim/collector.mjs --target http://127.0.0.1:8080 --mode dispatch
```

Docker：

```powershell
docker compose -f infra/collector-sim/compose.yml up -d --build
```

容器通过 `host.docker.internal` 访问宿主机后端；控制端口仅发布到宿主机 `127.0.0.1`。

## 运行模式

| 模式 | 行为 |
|---|---|
| `direct`（默认） | 每周期发送全部已配置主机的数据，适用于 Mock、测试接收端或已指定任务编号的固定接入。4 项算力指标以原始名称 `sim_card_temp`、`sim_card_util`、`sim_card_mem`、`sim_card_power` 上报。任务编号由 `COLLECTOR_TASK_ID` 指定。 |
| `dispatch` | 每周期调用 `GET /api/v1/ingest/dispatches?ci_id=...`，通过 `POST /api/v1/ingest/dispatch-acks` 回执，仅按有效下发任务及其周期上报。收到 STOP 后停止该任务。 |

dispatch 模式下，接收端应在下发指令或 `params.metric_map` 中提供插件的指标映射 `[{ "raw_metric": "sim_card_temp", "metric_code": "gpu_temp" }]`。可通过 `params.obj_model` 指定 `CARD` 或 `HOST`。未提供映射时，使用内置插件映射；其余插件默认上报 4 项原始算力指标。

后端下发接口只返回待下发指令和停止指令。对于启动前已经运行的预置任务，可通过 `COLLECTOR_CONFIG` 指定 JSON 文件：

```json
{
  "tasks": [
    {
      "task_id": "TASK000003",
      "ci_id": "HOST000006",
      "dispatch_batch": 1,
      "interval_sec": 2,
      "obj_model": "HOST",
      "metric_map": [
        { "raw_metric": "cpu_usage", "metric_code": "cpu_util" }
      ]
    }
  ]
}
```

`task_id` 和 `dispatch_batch` 须使用后端实际值。Docker Compose 将动态接收的任务保存到数据卷；本机运行时设置 `COLLECTOR_STATE_FILE` 可获得相同的重启恢复能力。

## 配置

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `COLLECTOR_TARGET` | `http://127.0.0.1:8080` | 基础地址自动补全为 `/api/v1/ingest/metrics`；带其他路径时原样上报。命令行 `--target` 优先。 |
| `COLLECTOR_MODE` | `direct` | `direct` 或 `dispatch`，可用 `--mode` 指定。 |
| `COLLECTOR_TOKEN` | 空 | 采集端服务凭据，以 `Authorization: Bearer` 发送。 |
| `COLLECTOR_RESET_EPOCH` | `1` | 演示轮次 `X-Reset-Epoch`。 |
| `COLLECTOR_HOSTS` | `HOST000004,HOST000005,HOST000006,HOST000007` | 逗号分隔的主机列表，可扩展至其他演示主机。 |
| `COLLECTOR_TASK_ID` | `TASK-COLLECTOR-SIM` | direct 模式的任务编号。 |
| `COLLECTOR_DISPATCH_BATCH` | `1` | direct 模式的下发批次。 |
| `COLLECTOR_CMDB_COOKIE` | 空 | 读取 CMDB 主机详情所用的授权会话，仅随卡槽清单请求发送。 |
| `COLLECTOR_CONFIG` | 空 | dispatch 模式的预置任务 JSON 文件。 |
| `COLLECTOR_STATE_FILE` | 空 | dispatch 模式的任务状态文件，所在目录须可写。 |
| `INTERVAL_MS` | `2000` | 采集或轮询周期，毫秒。 |
| `CONTROL_HOST` | `127.0.0.1` | 控制接口监听地址。 |
| `CONTROL_PORT` | `8095` | 控制接口端口。 |
| `COLLECTOR_TIMEOUT_MS` | `3000` | 单次请求超时，最大 4500 毫秒。 |
| `COLLECTOR_RETRY_BASE_MS` | `1000` | 指数退避初始等待时间。 |
| `COLLECTOR_RETRY_MAX_MS` | `30000` | 指数退避最大等待时间。 |
| `COLLECTOR_MAX_RETRIES` | `3` | 同一批次最多重试次数。 |

## 上报数据

请求方法为 `POST`，请求头包含 `X-Request-Id` 和 `X-Reset-Epoch`。报文体包含：

- `points`：协议规定的数据点，每项包含 `task_id`、`dispatch_batch`、`ci_id`、`card_id`、`slot_no`、`metric_code`、`collected_at`、`value`。后端按 `ci_id + slot_no` 匹配算力卡；主机级指标的 `card_id` 为 `-`。
- `system` 和 `hosts[].system`：采集端所在环境的真实 CPU 使用率、内存使用率、内存总量与剩余量、1/5/15 分钟负载均值。Windows 不提供系统负载均值，Node.js 返回 0。
- `hosts[].cards`：每张卡的温度（℃）、利用率（%）、显存使用率（%）和功耗（W）。

预置主机基准温度恒为 60℃。HOST000101～HOST000112 的模拟温度按槽位和采样周期波动。利用率、显存和功耗平滑波动。时间为带 `+08:00` 的 ISO 8601 格式。

网络错误、408、429 和 5xx 会触发指数退避重试，重试使用相同报文和 `X-Request-Id`。重试次数耗尽后丢弃该批次，下一周期采样新数据。其他 4xx 错误会丢弃被拒绝的批次并记录错误。

## 控制接口

默认地址为 `http://127.0.0.1:8095`。带内容的请求使用 `Content-Type: application/json`。

| 接口 | 请求体 | 说明 |
|---|---|---|
| `GET /health` | 无 | 返回运行状态、暂停状态、成功上报批次数、重试信息和各主机温度覆写状态。 |
| `POST /control/temp` | `{"host_id":"HOST000004","card_no":2,"temperature":92}` | 从下一次采样起持续上报指定温度。未指定卡号时为 2，未指定温度时为 92℃。 |
| `POST /control/temp` | `{"host_id":"HOST000004","card_no":2,"reset":true}` | 恢复指定卡的基准温度。只提供 `host_id` 时恢复该主机全部卡；仅提供 `{"reset":true}` 时恢复全部主机。 |
| `POST /control/pause` | 空或 `{}` | 暂停并等待在途请求结束，最长等待 4.5 秒；超时返回 503。暂停时丢弃尚未送达的重试批次。可传 `{"reset":true}` 同时恢复全部基准温度。 |
| `POST /control/resume` | 空或 `{"reset_epoch":2}` | 恢复周期上报。轮次变化时清除温度覆写和旧轮次任务。 |

`/control/temp` 也接受演示控制台字段 `scenario`、`ci_id`、`slot_no` 和 `op`（`HEAT` / `COOL`）。演示复位第 1 步调用暂停接口，第 6 步携带新轮次调用恢复接口。dispatch 模式下，若拉取下发指令的响应头 `X-Reset-Epoch` 或响应内容中的 `reset_epoch` 给出更大的轮次，采集端也会切换到该轮次。

PowerShell 示例：

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8095/control/temp -ContentType 'application/json' -Body '{"host_id":"HOST000004","card_no":2,"temperature":92}'
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8095/control/temp -ContentType 'application/json' -Body '{"host_id":"HOST000004","card_no":2,"reset":true}'
Invoke-RestMethod http://127.0.0.1:8095/health
```

## 时间剧本升温

`POST /control/temp` 接受完整的 `ramp_from`、`ramp_to`、`ramp_sec`，分别为起点温度、终点温度和持续秒数。温度范围为 -40～150℃，持续时间须大于 0 且不超过 86400 秒，可使用小数。曲线从控制请求生效时开始，采样按实际经过时间线性插值，不依赖采样次数。

```powershell
# 60 秒内从 60℃ 升至 96℃，到达后持续保持 96℃。
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8095/control/temp -ContentType 'application/json' -Body '{"host_id":"HOST000004","card_no":2,"ramp_from":60,"ramp_to":96,"ramp_sec":60}'
Invoke-RestMethod http://127.0.0.1:8095/control/status
# 保持阶段结束后发送回落请求，30 秒内从 96℃ 降至 60℃。
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8095/control/temp -ContentType 'application/json' -Body '{"host_id":"HOST000004","card_no":2,"ramp_from":96,"ramp_to":60,"ramp_sec":30}'
```

`GET /control/status` 返回与 `/health` 相同的状态，其中 `overrides` 为以 `host_id:card_no` 为键的瞬时温度覆写，`ramps` 为曲线列表，每项包含 `host_id`、`card_no`、`from`、`to`、`startMs`、`durationMs`。曲线完成后在下次采样或状态查询时清理；终点为 60℃ 时移除覆写并恢复该卡的基准采样，其他终点转换为持续温度覆写。

每张卡独立保存状态。同卡的新曲线替换旧曲线；瞬时温度替换曲线；`reset` 和 `op: COOL` 清除指定范围内的曲线及覆写。曲线字段不能与瞬时温度或复位混用。暂停但不复位时曲线继续按实际时间推进。复位、轮次切换和进程重启清空曲线；dispatch 任务的持久化规则保持有效。

本功能使用采集上报接口 API-M06-027、API-M06-028、API-M06-037，温度控制兼容 TEMP-1～TEMP-6；相关验收场景为 5-06、5-07、5-08。采集器测试验证温度数据与控制行为，告警连续超限及恢复结果须在平台联调验收。

## 测试

```powershell
node --test infra/collector-sim/collector.test.mjs
npm run check:all
```
