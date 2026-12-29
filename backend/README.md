# 集中运维后端

Java 21、Spring Boot 3.4、PostgreSQL 16。一个 Maven 工程构建一个可执行 JAR，业务代码按模块分包。以下命令在项目根目录的 PowerShell 执行。

## 本机启动

准备 Java 21 和 Maven 3.9。先在当前终端设置环境变量 `POSTGRES_PASSWORD`，取值与已有 PostgreSQL 服务一致。默认连接本机 5432 端口，库名和用户名均为 `central_ops`。可通过 `POSTGRES_DB`、`POSTGRES_PORT`、`POSTGRES_USER` 覆盖，完整连接地址用 `DB_URL` 覆盖。

```powershell
docker compose up -d postgres
mvn -f backend/pom.xml verify
mvn -f backend/pom.xml spring-boot:run
```

## Docker 启动

只需 Docker。在终端设置同一数据库口令，再执行以下命令。构建阶段运行 Maven verify，包含全部 MockMvc 测试。

```powershell
docker compose up -d postgres
docker build -t central-ops-backend:local backend
$network = docker inspect central-ops-postgres --format '{{range $name, $settings := .NetworkSettings.Networks}}{{$name}}{{end}}'
docker run --rm --name central-ops-backend --network $network -p 127.0.0.1:18080:8080 -e POSTGRES_PASSWORD -e POSTGRES_USER -e POSTGRES_DB -e 'DB_URL=jdbc:postgresql://postgres:5432/central_ops' central-ops-backend:local
```

上例使用 Compose 默认库名，以及 postgres 服务的单一网络。使用自定义库名时同步调整 DB_URL。另开终端执行 `Invoke-RestMethod http://localhost:18080/api/v1/health`，成功返回 `OK` 和 `data.status=UP`。此接口用于进程探活，是骨架新增路径，03 定稿未为它分配接口编号。依赖健康信息见 `/actuator/health`。

## 数据库迁移与验证

应用启动时 Flyway 自动执行 V1 并在 `ops.flyway_schema_history` 记录版本。保持数据库卷并重启应用，历史记录应仍只有一次成功的 V1。部署时迁移账号需有建 schema、表、索引、函数和触发器权限；通过 `SPRING_FLYWAY_USER` 和 `SPRING_FLYWAY_PASSWORD` 单独配置。生产运行账号对 `audit.sys_audit` 仅授予 SELECT、INSERT。

V1 含 M01 全部 23 张、M02 全部 22 张，以及网关应用、应用成员、应用凭证和个人令牌 4 张表。演示控制行在 demo_ctl，审计在 audit，业务与夹具在 ops，filedata 预留给文件导入。脚本只建结构。M03 的 ticket 建表后，下一版迁移需要给 cmdb_person_biz 和 cmdb_maintainer 的 source_ticket_no 补上指向 ticket 的外键及索引。角色互斥、应用负责人和 OWNER 成员同步由后续服务在同一事务校验。

`mvn -f backend/pom.xml test` 可独立运行统一响应及错误码映射测试，无需启动数据库。P1 对应用例为 C01、C03、C04、C05、C08、C09 的底座部分，完整用例还依赖后续业务接口。

## 目录

- `src/main/java/com/centralops/common/` 为统一响应、异常处理、请求上下文和审计记录。
- `sys/` 提供探活入口。其余模块包按人员资产、日志、告警、工单、智能服务、网关和演示控制拆分。
- `src/main/resources/application.yml` 配置数据库与 Flyway。`db/migration/` 存放版本化 SQL。
- `src/test/java/com/centralops/` 为 JUnit 5 和 MockMvc 契约测试。
