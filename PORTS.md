# Vulseek 端口映射

本文档列出各环境的端口分配。约定：开发依赖使用 25432/26379 这类高位端口避开 Windows Hyper-V 动态排除范围；发布环境使用 30000+ 段。

## 🛠 开发环境（裸金属 + Swarm 依赖）

| 服务 | 宿主机端口 | → | 容器端口 | 说明 |
|---|---|---|---|---|
| Vulseek 应用 | 3000 | — | — | `pnpm run vulseek:dev` 直接跑在宿主机 |
| PostgreSQL | 25432 | → | 5432 | swarm 服务 `vulseek-postgres` |
| Redis | 26379 | → | 6379 | swarm 服务 `vulseek-redis` |
| Traefik | 80 / 443 | → | 80 / 443 | 独立容器 `vulseek-traefik`（PaaS 反代，开发时闲置） |

扫描相关：

| 项 | 值 | 说明 |
|---|---|---|
| scan-context 宿主机目录 | `./vulseek-data-dev` | 由 `VULSEEK_SCAN_CONTEXT_HOST_PATH` 配置，绑定进扫描容器 `/scan-context` |
| Runtime API | `http://host.docker.internal:3000` | 扫描容器回连宿主机 dev server（`VULSEEK_RUNTIME_API_URL`） |

## 📦 发布镜像环境（`./run.sh`）

| 服务 | 宿主机端口 | → | 容器端口 | 用途 |
|---|---|---|---|---|
| vulseek-release | 33000 | → | 3000 | 主应用 |
| postgres-release | 35432 | → | 5432 | PostgreSQL |
| redis-release | 36379 | → | 6379 | Redis |
| traefik-release | 30080 / 38080 | → | 80 / 8080 | HTTP 反代 / Dashboard |

## ⚠️ 端口冲突排查（Windows/WSL2）

Windows Hyper-V 的动态端口排除范围会在重启后漂移，可能吞掉固定端口（本机已发生：postgres 5432 → 25432、redis 6379 → 26379）。

```powershell
netsh.exe interface ipv4 show excludedportrange protocol=tcp
```

若目标端口落在排除范围内，换一个范围外端口并在 `apps/vulseek/.env` 同步修改连接串。验证：容器 healthy 但宿主机连不上即中招。
