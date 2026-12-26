# Docker

> 后端面试的 Docker：容器原理（Namespace / Cgroups / 联合文件系统）、镜像分层与构建缓存、Dockerfile 指令、网络与数据卷、Compose 编排、生产实践与常见排查。

## Docker 是什么？和虚拟机有什么区别？

- Docker 是一个容器化平台：把应用和它的依赖打包成**镜像**，在任何支持 Docker 的机器上以**容器**方式运行。
- 容器 vs 虚拟机：

| | 虚拟机 | 容器 |
| --- | --- | --- |
| 虚拟化层次 | 虚拟硬件，每个 VM 有完整 Guest OS | 复用宿主机内核，只隔离进程 |
| 隔离手段 | Hypervisor | Namespace（隔离）+ Cgroups（资源限制） |
| 启动速度 | 分钟级 | 秒级 |
| 体积 | GB 级 | MB ~ 百 MB 级 |
| 隔离程度 | 强（独立内核） | 相对弱（共享内核，内核漏洞影响面大） |
| 适用 | 强隔离、异构系统 | 微服务、快速部署、CI/CD |

## 容器隔离和资源限制的原理是什么？

- **Namespace（命名空间）**：让进程“看到”独立的视图——`pid`（进程号）、`net`（网络栈、IP、端口）、`mnt`（文件系统挂载）、`uts`（主机名）、`ipc`（进程间通信）、`user`（用户 / UID 映射）、`cgroup`。
- **Cgroups（控制组）**：限制和统计资源使用——CPU、内存、磁盘 IO、进程数（`--cpus`、`--memory`、`--pids-limit`）。
- **UnionFS（联合文件系统，如 OverlayFS）**：镜像由多层只读层叠加，容器启动时在最上面加一层可写层，写时复制（Copy-on-Write）。
- 一句话：**Namespace 负责“看不见别人”，Cgroups 负责“用不了太多”，UnionFS 负责“分层复用”。**

## 镜像、容器、仓库、Dockerfile 是什么关系？

- **镜像（Image）**：只读的应用模板，由多层组成（`docker history` 可看），每一层是一个文件系统的增量。
- **容器（Container）**：镜像的运行实例 = 镜像只读层 + 一个可写层。容器删掉，可写层也就没了。
- **仓库（Registry）**：存放镜像的地方（Docker Hub、阿里云 ACR、Harbor 私有仓库）。`docker pull` / `docker push` / `docker tag`。
- **Dockerfile**：构建镜像的“配方”，每条指令生成一层（或修改元数据）。

## Dockerfile 常用指令有哪些？`CMD` 和 `ENTRYPOINT` 有什么区别？

```dockerfile
FROM python:3.12-slim AS builder
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN pip install uv && uv sync --frozen --no-dev

FROM python:3.12-slim
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
COPY --from=builder /app/.venv /app/.venv
COPY . .
ENV PATH="/app/.venv/bin:$PATH"
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s CMD curl -f http://localhost:8000/health || exit 1
USER appuser
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

| 指令 | 作用 |
| --- | --- |
| `FROM` | 基础镜像（多阶段构建可用多个 `FROM`） |
| `WORKDIR` | 工作目录 |
| `COPY` / `ADD` | 复制文件；`ADD` 额外支持自动解压和 URL（推荐用 `COPY`） |
| `RUN` | 构建时执行命令（生成镜像层） |
| `ENV` / `ARG` | 环境变量（构建和运行时都生效）/ 构建参数（只在构建期有效） |
| `EXPOSE` | 声明端口（仅文档作用，实际映射靠 `-p`） |
| `CMD` | 容器启动的默认命令，**会被 `docker run` 后面的命令覆盖** |
| `ENTRYPOINT` | 入口程序，不被 `docker run` 后面的参数覆盖（作为参数追加） |
| `USER` | 运行用户（生产不要用 root） |
| `VOLUME` | 声明匿名数据卷 |
| `HEALTHCHECK` | 健康检查命令 |

- `CMD` 和 `ENTRYPOINT` 都推荐用 **exec 形式**（`["uvicorn", ...]`），这样进程是 PID 1，能直接收到 `SIGTERM` 做优雅退出；shell 形式会多一层 `/bin/sh -c`，信号可能传不到。
- 需要动态参数时：`ENTRYPOINT ["gunicorn"]` + `CMD ["-c", "gunicorn.conf.py"]`。

## 镜像分层和构建缓存是怎么回事？怎么减小镜像体积？

- 每条指令生成一层，**某一层的变化会让它后面的所有层缓存失效**。
- 最佳实践：
  1. 先 `COPY` 依赖清单（`package.json` / `pyproject.toml` / `uv.lock`）并安装依赖，再 `COPY . .`——代码改动不会让依赖层重建。
  2. 合并 `RUN` 命令，同一层里装依赖、清缓存（`rm -rf /var/cache/apt /root/.cache`）。
  3. **多阶段构建**：构建阶段装编译工具，运行阶段只拷贝产物（如 `.venv`、`dist`）。
  4. 用 `.dockerignore` 排除 `node_modules`、`.git`、`__pycache__`、`.env`。
  5. 选精简基础镜像：`python:3.12-slim`、`alpine`（注意 musl 兼容性）、`distroless`。
- 查看体积：`docker images`、`docker history <image>`、`docker image inspect`。

## 容器网络有哪些模式？

- **bridge（默认）**：容器有独立网络命名空间，通过虚拟网桥 `docker0` 和 NAT 上网；访问容器要 `-p 宿主端口:容器端口`（`-p 8080:80`，`-p 127.0.0.1:8080:80` 只绑本机）。
- **host**：容器直接用宿主机网络栈，性能好、端口直接暴露（Linux 有效，macOS / Windows Docker Desktop 上行为不同）。
- **none**：无网络，只有 loopback。
- **`container:<name>`**：共享另一个容器的网络命名空间。
- **自定义 bridge 网络**：同一网络内容器可以通过**容器名 / 服务名互相解析**（内置 DNS），这是 Compose 里服务之间用服务名通信的基础：

```bash
docker network create app-net
docker run -d --name db --network app-net postgres:16
docker run -d --name api --network app-net -e DATABASE_URL=postgresql://user:pass@db:5432/app my-api
```

- 容器访问宿主机：Docker Desktop（macOS / Windows）用 `host.docker.internal`；Linux 用网桥网关 IP（通常是 `172.17.0.1`）或 `--add-host=host.docker.internal:host-gateway`。

## 数据卷（Volume）有哪几种？数据库数据怎么持久化？

- **命名卷（volume）**：Docker 管理，存于 `/var/lib/docker/volumes`，`-v db_data:/var/lib/postgresql/data`；生命周期独立于容器，推荐用于数据库。
- **绑定挂载（bind mount）**：`-v /host/path:/container/path`，宿主机路径直接映射，开发时代码热更新用。
- **tmpfs**：内存文件系统，不落盘，敏感临时数据用。
- 容器删除时，**可写层的数据会丢失**；数据库、上传文件必须挂卷或写对象存储。
- 查看卷：`docker volume ls`、`docker volume inspect`、`docker volume rm`。

## 常用 Docker 命令有哪些？

```bash
# 镜像
docker pull postgres:16
docker build -t my-api:1.0 .
docker tag my-api:1.0 registry.example.com/team/my-api:1.0
docker push registry.example.com/team/my-api:1.0
docker images / docker rmi <image> / docker history <image>

# 容器
docker run -d --name api -p 8000:8000 --env-file .env -v data:/app/data my-api:1.0
docker ps -a
docker logs -f --tail 100 api
docker exec -it api bash
docker inspect api              # 查看配置、IP、挂载、健康状态
docker stats                   # 实时 CPU / 内存
docker stop api / docker restart api / docker rm -f api

# 清理
docker system df
docker system prune -a
```

- 常用 `run` 参数：`-d` 后台、`--name` 命名、`-p` 端口、`-e` / `--env-file` 环境变量、`-v` 挂载、`--restart unless-stopped | always | on-failure` 重启策略、`--network` 网络、`--cpus` / `--memory` 资源限制、`--health-cmd` 健康检查。
- 容器启动后立刻退出：`docker ps -a` 看退出码，`docker logs <container>` 看原因（命令写错、前台进程不存在、依赖没起来）。

## Docker Compose 怎么用？`depends_on` 和健康检查怎么配？

```yaml
services:
  db:
    image: postgres:16
    environment:
      POSTGRES_USER: app
      POSTGRES_PASSWORD: secret
      POSTGRES_DB: app
    volumes:
      - pgdata:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U app -d app"]
      interval: 5s
      timeout: 3s
      retries: 10

  redis:
    image: redis:7-alpine
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      retries: 5

  api:
    build: .
    env_file: .env
    ports:
      - "8000:8000"
    depends_on:
      db:
        condition: service_healthy
      redis:
        condition: service_healthy
    restart: unless-stopped

volumes:
  pgdata:
```

- 常用命令：`docker compose up -d`、`docker compose build`、`docker compose ps`、`docker compose logs -f api`、`docker compose down`（`-v` 连卷一起删，慎用）、`docker compose exec api bash`。
- **`depends_on` 默认只保证启动顺序，不保证服务“可用”**；要等依赖就绪，配 `condition: service_healthy` + `healthcheck`，或者让应用自己做重试连接。
- 同一 Compose 项目内的服务默认在同一个自定义网络里，用服务名（`db`、`redis`）当主机名访问。
- Compose 是**单机**多容器编排；集群 / 多节点编排是 Kubernetes 的领域。

## Docker 生产实践要注意什么？

- **多阶段构建 + 镜像瘦身**；`.dockerignore` 别把 `.env`、密钥、`.git` 打进镜像。
- **非 root 用户运行**：`RUN useradd -m appuser && USER appuser`；K8s 里还能配 `securityContext.readOnlyRootFilesystem`。
- **日志**：应用日志打到 stdout / stderr，由 `docker logs` 或日志采集（ELK / Loki）收集；不要只写文件在容器里。
- **健康检查**：`HEALTHCHECK` 指向应用的 `/health`；K8s 用 liveness / readiness 探针。
- **资源限制**：`--cpus`、`--memory`，避免单个容器把宿主机吃满。
- **配置外置**：镜像一次构建、多环境运行，用环境变量注入配置（12-Factor）。
- **时区**：容器默认 UTC，日志 / 定时任务需要 `TZ=Asia/Shanghai`。
- **镜像仓库与标签**：用语义化版本 + git sha，别只用 `latest`；生产拉取用私有仓库 + 凭证。
- **安全**：基础镜像定期更新、最小权限、不要把 Docker socket 挂进容器、限制容器能力（`--cap-drop`）。

## Docker 和 Kubernetes 有什么区别？

- Docker：镜像格式 + 容器运行时 + 单机构建 / 运行 / Compose 编排。
- Kubernetes（K8s）：**容器编排平台**——多节点调度、自动扩缩容、服务发现、滚动更新、自愈、配置与密钥管理（ConfigMap / Secret）、存储卷编排。
- 关系：K8s 不直接依赖 Docker（1.24 起移除了 dockershim，使用 containerd / CRI-O 等 CRI 运行时），但**镜像是同一个 OCI 标准**。
- 小项目单机 Docker Compose 就够；多副本、高可用、弹性伸缩再上 K8s。

## Docker 常见问题排查

- **`docker logs` 看应用日志**，`docker inspect` 看状态（`Status`、`OOMKilled`、`Health`）、退出码（137 = 被 SIGKILL，常见于 OOM 或 `docker kill`）。
- **端口冲突**：`docker ps` / `lsof -i:8000`。
- **容器内访问不了外网 / 拉镜像慢**：配置镜像加速 / 代理；容器内 DNS 排查 `cat /etc/resolv.conf`。
- **磁盘占满**：`docker system df` 看镜像 / 容器 / 卷 / 构建缓存占用，`docker system prune -a --volumes`（注意 `--volumes` 会删卷）。
- **修改了配置但没生效**：容器还是旧的，需要 `docker compose up -d --build` 重建；环境变量改了要重建容器，不是 `restart`。
- **数据没了**：没挂卷。容器重建后数据丢失是经典事故。
- **构建很慢**：层顺序不合理导致缓存失效、没用 `.dockerignore`。

## 面试速答

- **“Docker 为什么比虚拟机快？”** 共享宿主机内核，没有硬件虚拟化和完整 Guest OS 启动过程；隔离靠 Namespace，限制靠 Cgroups。
- **“镜像层是什么？”** 每层只读，增量叠加；容器在最上层加一个可写层；改文件是写时复制。
- **“`CMD` 和 `ENTRYPOINT` 的区别？”** `CMD` 是默认命令，可被 `docker run` 参数覆盖；`ENTRYPOINT` 不会被覆盖，通常把 `docker run` 后面的参数追加给它。
- **“怎么让容器优雅退出？”** 进程作为 PID 1 直接收到 `SIGTERM`（exec 形式的 CMD / ENTRYPOINT），应用里处理信号完成清理；`docker stop` 默认等 10 秒再 `SIGKILL`（`-t` 可调）。
- **“容器之间怎么通信？”** 同一自定义 bridge 网络内用服务名 / 容器名互访；跨主机用服务发现或外部网络；生产通过网关 / 负载均衡暴露服务。
- **“Compose 的 `depends_on` 能保证顺序吗？”** 只保证启动顺序，不保证依赖服务已就绪；要用 healthcheck + `condition: service_healthy`，加上应用自身重试。