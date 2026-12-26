# Python Web 与后端

> Agent 开发岗的后端高频题：ASGI / FastAPI、Pydantic、依赖注入、SQLAlchemy 与事务、Alembic、认证鉴权、缓存与任务队列、部署与排障。
>
> FastAPI 专项题（路由参数、依赖注入、Pydantic v2、中间件、SSE、测试与部署）见 [FastAPI 框架](./FastAPI.md)。
>
> 部署、数据库、中间件专项：[Nginx](./Nginx.md)、[Docker](./Docker.md)、[MySQL](./MySQL.md)、[PostgreSQL](./PostgreSQL.md)、[后端常用中间件](./后端常用中间件.md)。

## WSGI 和 ASGI 有什么区别？

| | WSGI | ASGI |
| --- | --- | --- |
| 出现时间 | 早期（PEP 3333） | 现代（异步） |
| 编程模型 | 同步，一个请求占一个线程 | 支持 `async/await`，也兼容同步 |
| 协议 | HTTP | HTTP、WebSocket、SSE、长连接 |
| 典型服务器 | Gunicorn、uWSGI | Uvicorn、Hypercorn、Daphne |
| 典型框架 | Flask、Django（同步部分） | FastAPI、Starlette、Django ASGI |

一句话：**WSGI 是同步的 Web 服务器网关接口，ASGI 是它的异步超集，支持长连接和 WebSocket。** FastAPI 基于 Starlette（ASGI 框架）+ Pydantic 做数据校验，现代、性能好、文档自动生成。

## FastAPI 的请求生命周期是怎样的？

1. 服务器（uvicorn）接收连接，交给 ASGI 应用。
2. 中间件（Middleware）按洋葱模型执行：请求进、响应出。
3. 路由匹配：根据路径和方法找到 endpoint。
4. 依赖注入：解析路径参数、查询参数、请求体、`Depends(...)`、安全依赖（`OAuth2PasswordBearer`）。
5. 执行 endpoint：`async def` 在事件循环里；`def` 被丢到线程池。
6. 校验响应（`response_model`），序列化 JSON。
7. 异常处理器（`HTTPException`、自定义 `ExceptionHandler`）统一转成错误响应。
8. 响应回传，中间件逆序收尾；`yield` 依赖的收尾代码执行（关闭 session 等）。

## FastAPI 的路由、参数和请求体怎么声明？

```python
from fastapi import FastAPI, Path, Query, Header, Depends, HTTPException
from pydantic import BaseModel, Field

app = FastAPI()

class CreateUser(BaseModel):
    name: str = Field(min_length=1, max_length=32)
    age: int = Field(ge=0, le=120)

@app.post("/users/{user_id}")
async def create_user(
    user_id: int = Path(gt=0),
    q: str | None = Query(default=None, max_length=50),
    x_token: str = Header(default=""),
    body: CreateUser = ...,
):
    if user_id == 0:
        raise HTTPException(status_code=404, detail="not found")
    return {"id": user_id, "user": body}
```

- 路径参数 / 查询参数 / 请求体 / 请求头 / Cookie / 表单文件（`UploadFile`）都有对应声明方式。
- 请求体默认用 Pydantic 模型声明，自动校验 + 生成 OpenAPI 文档（`/docs`、`/openapi.json`）。
- 响应可以声明 `response_model` 过滤字段、避免泄露敏感字段。
- 路由分组：`APIRouter`（按模块拆分、统一前缀 `prefix` 和 `tags`）。

## Pydantic 是做什么的？常用功能有哪些？

Pydantic 是**运行时数据校验 + 序列化**库，FastAPI 的请求体 / 响应 / 配置管理都依赖它。

```python
from pydantic import BaseModel, Field, field_validator, model_validator, ConfigDict
from pydantic_settings import BaseSettings

class Message(BaseModel):
    model_config = ConfigDict(from_attributes=True)  # 支持从 ORM 对象读取

    role: Literal["user", "assistant", "system"]
    content: str = Field(min_length=1)

    @field_validator("content")
    @classmethod
    def strip(cls, v: str) -> str:
        return v.strip()

class Settings(BaseSettings):
    database_url: str
    openai_api_key: str = ""
    debug: bool = False
```

- 嵌套模型、`list[Item]`、`dict[str, Any]`、`Optional`、`Field` 约束（`gt`、`le`、`pattern`、`max_length`）。
- `model_dump()` / `model_dump_json()` 序列化；`model_validate()` / `model_validate_json()` 反序列化；`model_copy(update=...)`。
- Pydantic v2 核心用 Rust 重写（`pydantic-core`），比 v1 快很多；v1 的 `.dict()`、`.parse_obj()`、`validator` 等已改为 v2 写法。
- 常见用途：请求 / 响应 Schema、LLM 结构化输出的解析校验、环境变量配置（BaseSettings）、ORM 对象转换（`from_attributes`）。

## FastAPI 的依赖注入（Depends）怎么理解？

依赖注入就是把“这个接口需要的东西”声明出来，由框架自动创建、复用和清理。

```python
async def get_db():
    async with AsyncSessionLocal() as session:
        yield session            # yield 之前是准备，之后是清理（请求结束自动执行）

async def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    ...

@app.get("/me")
async def me(user: User = Depends(get_current_user)):
    return user
```

- 依赖可以是函数、类（`__init__` 参数会被注入）、或另一个依赖（依赖链）。
- **`yield` 依赖**用于需要清理的资源（数据库 session、连接、临时目录），请求结束自动执行 `finally`。
- 同一请求内同名依赖默认**只执行一次并缓存结果**。
- 全局依赖：`FastAPI(dependencies=[Depends(verify_token)])` 或 `APIRouter(dependencies=...)`。
- 测试时可用 `app.dependency_overrides[get_db] = fake_db` 替换依赖。

## FastAPI 的中间件、依赖、装饰器分别适合做什么？

- **中间件**：横切逻辑，对所有请求生效——CORS、请求日志、trace_id、耗时统计、限流、鉴权前置。基于 ASGI，注意 `await call_next(request)` 的用法和性能。
- **依赖（Depends）**：与路由相关的鉴权、参数校验、DB session、租户上下文。
- **装饰器**：业务级复用（缓存、重试、埋点），不依赖 FastAPI 本身。
- **生命周期**：`@app.on_event("startup")` 已废弃，改用 `lifespan`：

```python
from contextlib import asynccontextmanager

@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.http = httpx.AsyncClient()   # 启动时创建
    yield
    await app.state.http.aclose()          # 关闭时释放

app = FastAPI(lifespan=lifespan)
```

## FastAPI 里同步路由和异步路由该怎么选？

- `async def`：运行在事件循环，内部**必须**全是异步调用（async DB 驱动、httpx、redis.asyncio）。适合 IO 密集的高并发接口（LLM 流式、代理转发）。
- `def`：FastAPI 会放到线程池执行，可以放心调用同步库（同步 SQLAlchemy、requests），但并发受线程池大小限制。
- 最忌讳：`async def` 里出现 `time.sleep`、同步 requests、同步 DB 查询——会阻塞整个 worker。
- 同一个应用可以混用，但**同一个请求链路里不要混用同步 / 异步 DB session**。

## 认证与鉴权：JWT、Session、RBAC 怎么设计？

- **Session-Cookie**：服务端存会话（内存 / Redis / DB），客户端只拿 session_id。优点是服务端可随时失效；缺点是分布式需要共享存储、跨域麻烦。
- **Token（JWT）**：自包含，服务端无状态校验签名。结构 `header.payload.signature`，payload 只做 Base64URL 编码，**不要放敏感信息**。
  - `access_token`：短期（分钟级），用于业务接口。
  - `refresh_token`：长期（天 / 周级），只用来换新 access_token，可存 DB / Redis 以支持吊销。
  - 常见方案：登录返回双 token；access 过期时前端用 refresh 刷新并重试。
- **密码存储**：绝不能明文；用 `bcrypt` / `argon2` 加盐哈希（慢哈希），校验用 `verify`。
- **鉴权（Authorization）**：
  - 认证解决“你是谁”，鉴权解决“你能做什么”。
  - RBAC：用户 → 角色 → 权限点（`user.role_ids`、`role.permissions`）；接口上用依赖校验 `require_permission("kb:write")`。
  - 多租户：所有查询强制带 `tenant_id`，从 token / 请求头解析租户并在依赖中注入，避免越权查别的租户数据（水平越权）。
- 常见安全项：HTTPS、CORS 白名单、Cookie `HttpOnly` + `Secure` + `SameSite`、CSRF Token（Cookie 模式）、限流、防重放（时间戳 + nonce + 签名）。

## ORM 是什么？SQLAlchemy 怎么用？

ORM（对象关系映射）把数据库表映射成类、行映射成对象，避免手写 SQL 拼接；代价是有抽象开销、复杂查询可读性下降。

- **SQLAlchemy 2.0** 是 Python 最主流的 ORM，常用异步方式：

```python
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

engine = create_async_engine(
    "postgresql+asyncpg://user:pass@host/db",
    pool_size=10, max_overflow=20, pool_pre_ping=True, pool_recycle=1800,
)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)

class Base(DeclarativeBase): ...

class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(unique=True, index=True)

async def get_user(session: AsyncSession, uid: int) -> User | None:
    return await session.get(User, uid)
```

- **Session 生命周期**：一个请求一个 session（`yield` 依赖里创建 / 关闭）；session 不是线程安全的，不要跨请求复用。
- **事务**：`async with session.begin():` 提交或回滚；默认请求结束 commit 前出错要 rollback。事务尽量短，不要在里面调外部 API。
- **连接池参数**：`pool_size`（常驻连接）、`max_overflow`（突发）、`pool_timeout`、`pool_pre_ping`（取连接前探活）、`pool_recycle`（连接最大存活时间）。
- **N+1 问题**：循环里访问懒加载关系，会产生 N 条 SQL。解决：`selectinload` / `joinedload` 预加载（`options(selectinload(User.roles))`），或者一次查完在内存里组装。
- **迁移工具 Alembic**：用版本化的 migration 脚本管理表结构变更（`alembic revision --autogenerate`、`alembic upgrade head`），生产不要用 `create_all()`。
- **查询优化**：索引（单列 / 联合索引最左前缀）、`EXPLAIN ANALYZE` 看执行计划、避免 `SELECT *`、分页用 `LIMIT/OFFSET`（深分页改用游标）、只查需要的列。

## 缓存与 Redis 常见考点

- 常见场景：热点数据缓存、会话 / token 存储、分布式锁、限流计数、排行榜（ZSet）、任务队列、LLM 会话的“热状态”。
- 缓存三大问题：
  - **穿透**：查不存在的数据打 DB → 缓存空值（短 TTL）、布隆过滤器、参数校验。
  - **击穿**：热点 key 过期瞬间大量请求打 DB → 互斥锁 / 单飞（singleflight）、逻辑过期、热点 key 不过期。
  - **雪崩**：大量 key 同时过期 / Redis 挂 → TTL 加随机抖动、多级缓存、限流降级、Redis 高可用。
- 缓存一致性：先更新数据库再删除缓存（Cache Aside），或订阅 binlog 异步删除；接受短暂不一致并设置合理 TTL。
- 分布式锁：`SET key value NX PX 30000`，value 用唯一 id，释放时用 Lua 校验后再删；生产可用 Redlock 或 DB 唯一约束。
- 序列化：优先 JSON；大 key、热 key 需要拆分 / 分片。

## 任务队列（Celery / ARQ）怎么理解？

- 作用：把耗时任务从请求链路里拿出去异步执行（文档解析、切块、Embedding、发邮件、生成报告）。
- 组成：生产者（API）把任务放进 Broker（Redis / RabbitMQ），Worker 消费执行，结果写回 Result Backend。
- **ARQ**：基于 `asyncio` + Redis 的轻量队列，和 FastAPI 异步生态更搭；**Celery**：生态成熟、功能全，但偏同步。
- 任务表模式：数据库建任务表（id、状态、重试次数、结果），Worker 更新状态，前端轮询 / WebSocket 推送进度——可观测、可重试、可恢复。
- 关键要求：**幂等**（重复消费不会出错，用业务唯一键 / 去重表）、重试 + 退避、超时、死信 / 失败记录、并发限制。

## 任务队列和消息队列的区别？

- 任务队列（Celery / ARQ）：面向“执行某段任务”，有 worker 执行、状态、重试语义。
- 消息队列（Kafka / RabbitMQ / Redis Streams）：面向“消息传递 / 事件总线”，解耦、削峰、广播、顺序、消费组。
- 简单讲：任务队列是消息队列的一种典型用法（队列 + 消费者执行任务）。

## SSE、WebSocket、长轮询怎么选？

| | 长轮询 | SSE | WebSocket |
| --- | --- | --- | --- |
| 方向 | 客户端拉 | 服务端单向推送 | 双向 |
| 协议 | HTTP | HTTP（`text/event-stream`） | 独立协议，升级握手 |
| 自动重连 | 需自己写 | 浏览器内置 `EventSource` 自动重连 | 需自己实现 |
| 适用 | 兼容性要求高 | LLM 流式输出、通知、进度 | 聊天、协同编辑、语音 |

LLM 流式输出首选 **SSE**：单向服务端推、基于 HTTP、穿越代理友好；`POST + Fetch ReadableStream` 可以绕过 `EventSource` 只能 GET 的限制。

## 接口设计常见考点

- **RESTful**：资源用名词、方法用 HTTP 动词（GET / POST / PUT / PATCH / DELETE）、状态码语义（200 / 201 / 204 / 400 / 401 / 403 / 404 / 409 / 422 / 429 / 500）。
- **幂等**：GET / PUT / DELETE 天然幂等，POST 用幂等键（`Idempotency-Key` + 去重表）；支付、创建任务等场景必做。
- **分页**：`page/page_size` 或游标 `cursor`；返回 `{items, total, next_cursor}`。
- **统一响应结构**：`{code, message, data}` 或直接使用 HTTP 状态码 + 错误体；错误码业务化、便于前端处理。
- **限流**：令牌桶 / 滑动窗口（Redis + Lua 或 `slowapi`），按用户 / IP / 接口维度；返回 `429` + `Retry-After`。
- **文件上传**：小文件直传；大文件用**预签名 URL** 直传对象存储（MinIO / S3），服务端只负责签发和管理元数据；分片上传做断点续传。

## 部署与稳定性

- **uvicorn**：ASGI 服务器；**gunicorn** 负责多进程管理（`-k uvicorn.workers.UvicornWorker`）或直接用 uvicorn `--workers N`。workers 数量一般 `2 × CPU 核数 + 1` 以内，按 IO / CPU 情况压测调整。
- **Nginx**：反向代理、TLS 终止、负载均衡、静态资源、限流、压榨 keepalive；SSE 需要关闭代理缓冲（`proxy_buffering off`）。
- **Docker**：分层缓存、非 root 用户运行、多阶段构建、健康的 `HEALTHCHECK`、用环境变量注入配置（不要写死在镜像里）。
- **优雅停机**：处理 SIGTERM，等正在进行的请求完成（uvicorn 有 `--timeout-graceful-shutdown`）、关闭连接池。
- **可观测性**：结构化日志（JSON，带 `request_id` / `tenant_id`）、指标（Prometheus：QPS、延迟 P95/P99、错误率、连接池使用率）、链路追踪（OpenTelemetry）。
- **健康检查**：`/health/live`（进程活着）、`/health/ready`（依赖就绪：DB、Redis）。
- **排查“接口变慢”的思路**：看指标（是不是全站慢 / 单接口慢）→ 看日志与 trace 定位耗时在哪一段（DB？外部调用？GC？连接池等待？）→ 数据库慢查询与锁 → 是否有 N+1、全表扫描 → 外部依赖超时与重试 → 线程 / 事件循环是否被阻塞。

## 后端安全常见考点

- **SQL 注入**：用参数化查询 / ORM，不要字符串拼接 SQL。
- **XSS**：输出转义、富文本白名单清洗、CSP。
- **CSRF**：Token 校验、`SameSite` Cookie、检验 Origin / Referer。
- **越权**：水平越权（别人的数据）/ 垂直越权（低权限调高权限接口）——每个接口都要校验资源归属和权限。
- **敏感信息**：日志脱敏、密码哈希、密钥走环境变量 / 密钥管理服务、错误信息不暴露堆栈。
- **SSRF**：服务端请求用户给的 URL 前做协议 / 域名白名单、禁止内网地址（Agent 调用工具、抓取网页时尤其要注意）。

## 测试与工程化速答

- **pytest**：`fixture` 管理测试依赖（DB、client），`@pytest.mark.asyncio` / `anyio` 测异步，`pytest-cov` 看覆盖率，`conftest.py` 放公共 fixture。
- FastAPI 测试：`TestClient`（同步）或 `httpx.AsyncClient(transport=ASGITransport(app=app))`；用独立的测试库（如 `xxx_test`），每个用例回滚事务或清表。
- Mock：`unittest.mock.patch` / `monkeypatch` 替换外部调用（LLM API、对象存储）；接口级用 `respx` / `responses` 拦截 HTTP。
- 配置：`pydantic-settings` + `.env`，不同环境（dev / test / prod）加载不同文件；不要提交密钥。
- 代码质量：`ruff`（lint + format）、`mypy` / `pyright` 类型检查、pre-commit、Makefile / `uv` 统一脚本入口。