# Vulseek 开发环境指南

开发采用**裸金属**形态：应用本体通过 `pnpm vulseek:dev` 直接跑在宿主机，PostgreSQL / Redis / Traefik 三个依赖以 Docker Swarm 服务常驻。

## 🚀 快速开始

```bash
# 1. 安装依赖
pnpm install

# 2. 配置环境（.env 不入库，本机实际端口见下表）
cp apps/vulseek/.env.example apps/vulseek/.env

# 3. 切换 packages/server 到 dev 模式（src 导入）
pnpm run server:script

# 4. 一条命令拉起依赖并启动应用（前台运行）
./dev.sh up
```

访问 http://localhost:3000。

**停止**：`Ctrl+C` 停应用（进程组整体回收，无残留端口）；彻底收工再执行 `./dev.sh stop` 关依赖。

## 🔧 依赖管理（`./dev.sh`）

`./dev.sh` 只管理依赖，不部署应用本体——3000 端口永远留给裸金属 dev server。

```bash
./dev.sh up       # 依赖 + 应用一条命令（前台；Ctrl+C 停应用，3000 被占会拒绝启动）
./dev.sh start    # 只拉依赖（等 healthy 并验证宿主机端口可达）
./dev.sh stop     # 停止依赖（scale=0 + 停 traefik；服务定义与数据卷保留）
./dev.sh status   # 服务/容器/端口/应用进程一览
```

说明：

- 脚本从不执行 `docker service rm`，数据不会丢；要彻底删服务请手动操作（下次需重建）。
- 日常开发可以不关依赖（空载占用很小）：`Ctrl+C` 后下次直接 `./dev.sh up`。
- 重启机器后 Swarm 会按期望状态自动拉起 postgres/redis，traefik 有 restart 策略也会自启——通常 `./dev.sh up` 一条即可。

## 🌐 端口

| 服务 | 宿主机端口 | 说明 |
|---|---|---|
| Vulseek 应用 | 3000 | `pnpm run vulseek:dev`（裸机进程，不在容器里） |
| PostgreSQL | 25432 | swarm 服务 `vulseek-postgres`，数据卷 `vulseek-postgres-database` |
| Redis | 26379 | swarm 服务 `vulseek-redis`，数据卷 `redis-data-volume` |
| Traefik | 80 / 443 | 独立容器 `vulseek-traefik`（PaaS 反代，平时闲置） |

> 25432/26379 是为避开 Windows Hyper-V 动态端口排除范围选定的安全端口。若容器 healthy 但宿主机连不上，运行 `netsh.exe interface ipv4 show excludedportrange protocol=tcp` 检查并换端口。

## 🧹 数据库操作（走 package.json 脚本）

```bash
pnpm --filter=vulseek run migration:run    # 迁移
pnpm --filter=vulseek run db:studio        # Drizzle Studio
pnpm --filter=vulseek run db:push          # 直接推 schema
```

## 🐛 调试

- 结构化日志：dev server 控制台输出 `[scan-pipeline]` JSON 事件（管线派发/结算/预算等）。
- 扫描任务产物：`vulseek-data-dev/projects/<project>/profiles/scan/jobs/<jobId>/`，或在 job 详情页 Files 标签浏览。

## 📦 发布镜像

跑 GHCR 发布镜像（与开发环境隔离，`*-release` 后缀服务，33000/35432/36379 端口）：

```bash
./run.sh start
```

## 🧨 历史说明

2026-11 重构时删除了旧的整栈 Swarm 开发脚本（曾把 vulseek 应用本体也部署进 swarm 并占用 3000 端口，与裸金属开发冲突）及其配套 `Dockerfile.dev` / `env.development.example`。`./dev.sh` 现在只指依赖管理。
