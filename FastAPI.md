# FastAPI 框架

> FastAPI 专项面试题：框架原理、路由与参数、Pydantic v2、依赖注入、中间件、同步 / 异步、认证鉴权、文件上传、数据库集成、流式输出、测试、部署与高频踩坑。

## FastAPI 是什么？有哪些核心特性？

FastAPI 是一个现代、高性能的 Python Web 框架，用于构建 API（尤其是基于 `async` 的服务）。

- **底层组成**：路由 / 请求处理基于 **Starlette**，数据校验 / 序列化基于 **Pydantic**，服务器用 **Uvicorn**（ASGI）。
- **核心特性**：
  - 基于 **类型提示** 的自动校验和序列化（路径参数、查询参数、请求体都用标准 Python 注解声明）。
  - 自动生成 **OpenAPI** 文档和交互式文档（`/docs`、`/redoc`）。
  - **依赖注入**系统（`Depends`），复用鉴权、数据库会话、租户上下文等逻辑。
  - 原生支持 **async/await**、WebSocket、SSE、后台任务。
  - 性能好（在 Python 框架里属于第一梯队），生态成熟。
- 一句话：**FastAPI = Starlette（Web 能力）+ Pydantic（数据校验）+ 类型提示驱动开发**。

## FastAPI 为什么快？和 Flask / Django 比有什么区别？

- 基于 ASGI，而不是 WSGI：单进程可同时处理大量并发连接，IO 等待不占线程。
- 请求参数解析和校验用 Pydantic v2（核心是 Rust 实现的 `pydantic-core`），比手写校验快很多。
- 性能瓶颈通常来自业务代码（同步 ORM、阻塞调用），而不是框架本身。

| | Flask | Django | FastAPI |
| --- | --- | --- | --- |
| 协议 | WSGI | WSGI / ASGI | ASGI |
| 异步 | 不支持原生异步 | 3.1+ 支持（部分） | 原生 async/await |
| 数据校验 | 手动 / 扩展（如 Pydantic） | Form / Serializer（DRF） | 内置 Pydantic + 类型提示 |
| 接口文档 | 需扩展 | 需 DRF + schema 扩展 | 自动 OpenAPI / Swagger |
| 全家桶 | 轻量 | 自带 ORM / Admin / 认证 | 轻量，按需组合（SQLAlchemy、Alembic 等） |
| 适合 | 小服务、脚本 | 内容管理、后台系统 | 高并发 API、AI / Agent 服务 |

## “类型提示驱动”是怎么工作的？

FastAPI 在启动时会读取路由函数的**参数类型注解**：

```python
@app.get("/users/{user_id}")
async def get_user(
    user_id: int,                              # 路径参数，自动转成 int，不合法返回 422
    body: CreateUser,                          # Pydantic 模型 → 请求体
    q: str | None = None,                      # 查询参数
    page: int = Query(1, ge=1, le=100),        # 带校验的查询参数
    x_token: str = Header(default=""),         # 请求头
):
    ...
```

- 路径里出现名字 → 路径参数；是基础类型且不在路径里 → 查询参数；是 Pydantic 模型 → 请求体。
- 返回值会按 `response_model` 或返回类型注解做校验和序列化。
- 最终把路由信息汇总生成 OpenAPI JSON，`/docs` 页面就是用它渲染的。

## 路由怎么组织？`APIRouter` 和 `include_router` 怎么用？

```python
# app/api/v1/users.py
router = APIRouter(prefix="/users", tags=["users"])

@router.get("/{user_id}", response_model=UserOut)
async def get_user(user_id: int):
    ...

# app/main.py
from app.api.v1 import users, auth

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(users.router)
api_router.include_router(auth.router)
app.include_router(api_router)
```

- `prefix` 统一路径前缀，`tags` 用于文档分组，`dependencies=[...]` 给整组路由挂公共依赖。
- 路由顺序有讲究：**静态路径要写在动态路径前面**，否则 `/users/me` 会被 `/users/{user_id}` 匹配走（并报类型转换错误）。
- 同一路径不同 HTTP 方法可以共存；`include_router` 的参数会覆盖 / 合并路由器的前缀与依赖。

## 路径参数、查询参数、请求体、表单、文件分别怎么声明？

```python
from typing import Annotated
from fastapi import FastAPI, Path, Query, Header, Cookie, Form, File, UploadFile

@app.put("/items/{item_id}")
async def update_item(
    item_id: Annotated[int, Path(gt=0)],
    q: Annotated[str | None, Query(max_length=50)] = None,
    x_token: Annotated[str, Header()] = "",
    session_id: Annotated[str | None, Cookie()] = None,
    body: ItemIn = ...,
):
    ...

@app.post("/upload")
async def upload(
    file: Annotated[UploadFile, File()],
    remark: Annotated[str, Form()] = "",
):
    ...
```

- **请求体**用 Pydantic 模型；多个模型参数时，可以用 `Body(embed=True)` 或定义组合模型。
- **表单 / 文件**需要安装 `python-multipart`；`UploadFile` 适合大文件（基于临时文件，有 `await file.read()` 异步读），小文件可以直接 `bytes`。
- 推荐使用 `Annotated[类型, Query(...)]` 写法，而不是默认值的 `Query(...)`（更清晰，也不会和函数默认值混淆）。
- 自定义校验可以用 `Path` / `Query` 的 `gt`、`le`、`pattern`、`min_length` 等，或者给类型加 `Annotated[int, AfterValidator(...)]`。

## Pydantic 在 FastAPI 中有哪些作用？v2 常用写法是什么？

- 请求体校验（不合法自动返回 `422` + 错误详情）。
- 响应模型序列化与字段过滤（`response_model`）。
- 配置管理（`pydantic-settings` 的 `BaseSettings`）。
- LLM 结构化输出的校验。

```python
from datetime import datetime
from typing import Annotated
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

class UserBase(BaseModel):
    model_config = ConfigDict(from_attributes=True)  # 允许从 ORM 对象 / 任意对象读取

    email: Annotated[str, Field(pattern=r"^[^@]+@[^@]+$")]
    nickname: Annotated[str, Field(min_length=1, max_length=20)]

class UserCreate(UserBase):
    password: Annotated[str, Field(min_length=8)]

class UserOut(UserBase):
    id: int
    created_at: datetime

    @field_validator("nickname")
    @classmethod
    def strip_nickname(cls, v: str) -> str:
        return v.strip()

    @model_validator(mode="after")
    def check(self):
        return self
```

Pydantic v1 → v2 常见对照：

| v1 | v2 |
| --- | --- |
| `class Config: orm_mode = True` | `model_config = ConfigDict(from_attributes=True)` |
| `.dict()` / `.json()` | `.model_dump()` / `.model_dump_json()` |
| `.parse_obj()` / `.from_orm()` | `.model_validate()` |
| `@validator` | `@field_validator` |
| `@root_validator` | `@model_validator` |
| `Optional[str]` 默认必填 | 要写 `= None` 才可省略 |

## `response_model` 有什么作用？和直接返回字典有什么区别？

- 定义响应的“输出契约”：**过滤掉模型里没有的字段**（比如密码哈希）、做类型校验和转换、自动生成文档。
- 返回 ORM 对象时，配合 `from_attributes=True` 自动读取属性；也可以只返回需要的字段。
- 相比直接返回 dict：更安全（不该返回的字段不会被带出去）、文档更清楚、前端能拿到类型。
- 常用参数：`response_model_exclude_none=True`、`response_model_exclude_unset=True`、`response_model_by_alias=True`。
- 注意：如果返回类型声明了 `-> UserOut`，FastAPI 会把它当作 `response_model`，无需重复写。

## 做 PATCH 部分更新时怎么处理“未传字段”？

- 用 `Optional` 字段 + `model_dump(exclude_unset=True)`：**只取客户端真正传了的字段**，没传的字段保持数据库原值。

```python
class UserPatch(BaseModel):
    nickname: str | None = None
    age: int | None = None

@app.patch("/users/{user_id}")
async def patch_user(user_id: int, patch: UserPatch, db: AsyncSession = Depends(get_db)):
    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(404, "用户不存在")
    data = patch.model_dump(exclude_unset=True)  # 只包含客户端显式传的字段
    for k, v in data.items():
        setattr(user, k, v)
    await db.commit()
    return user
```

- 区分 `exclude_unset`（没传的字段）和 `exclude_none`（传了 `null` 的字段）；PATCH 通常用 `exclude_unset`，如果允许显式把字段置空，就不能用 `exclude_none`。

## 依赖注入（Depends）的原理是什么？有哪些用法？

FastAPI 在调用路由函数前，会分析函数签名里的 `Depends(...)`，递归解析依赖、执行、把结果注入；**同一个请求内，同一个依赖默认只执行一次并缓存结果**（`use_cache=True`）。

```python
from typing import Annotated
from fastapi import Depends, Header
from fastapi.security import OAuth2PasswordBearer

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login")

async def get_db() -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        yield session                    # yield 之后是清理逻辑

async def get_tenant_id(x_tenant_id: str = Header(default="default")) -> str:
    return x_tenant_id

async def get_current_user(
    token: Annotated[str, Depends(oauth2_scheme)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> User:
    payload = decode_token(token)
    user = await db.get(User, payload["sub"])
    if not user:
        raise HTTPException(status_code=401, detail="登录已失效")
    return user

CurrentUser = Annotated[User, Depends(get_current_user)]
DB = Annotated[AsyncSession, Depends(get_db)]

@router.get("/me")
async def me(user: CurrentUser, db: DB):
    return user
```

- **函数依赖**、**类依赖**（`__init__` 的参数会被自动注入）、**嵌套依赖**（依赖里再用 `Depends`）。
- **`yield` 依赖**：进入时执行到 `yield`，请求结束后执行清理（关闭 session 等）；清理里的异常不会被吞。
- **全局依赖**：`FastAPI(dependencies=[Depends(verify_token)])` 或 `APIRouter(dependencies=[...])`。
- **依赖覆盖（测试用）**：`app.dependency_overrides[get_db] = override_get_db`。
- 依赖可以用在路由中，但不能用在中间件里（中间件拿不到依赖注入）。
- 不要用全局变量存请求级状态；需要跨函数传递用依赖或 `contextvars`。

## `yield` 依赖的清理时机是什么？有什么坑？

- FastAPI 在请求处理完、**响应发送之后**执行 `yield` 之后的代码（0.106 版本起是“响应发送后”，更早期是“响应发送前”）。
- 所以不要在清理代码里做“必须在响应里体现”的事；需要保证事务在返回前提交，就在 endpoint 里显式 `await db.commit()`，而不是放在依赖清理里。
- 依赖里 `yield` 之前的代码抛异常，请求直接失败，清理代码不会完整执行——资源初始化要有兜底。
- 多个依赖有清理代码时，按**进栈出栈（逆序）**执行。
- 同理：不要依赖清理代码去“回滚”已经写进响应体的数据。

## 中间件、依赖、装饰器、生命周期，分别什么时候用？

| 机制 | 作用范围 | 适合场景 |
| --- | --- | --- |
| 中间件 Middleware | 所有请求 | CORS、请求日志、trace_id、耗时统计、限流、GZip |
| 依赖 Depends | 单个路由 / 路由组 | 鉴权、当前用户、DB session、租户上下文、参数校验 |
| 装饰器 | 普通函数复用 | 缓存、重试、埋点（和 FastAPI 无关） |
| 生命周期 lifespan | 应用启动 / 关闭 | 创建 HTTP 客户端、连接池、加载模型、初始化缓存 |

中间件写法：

```python
import time, uuid
from starlette.middleware.base import BaseHTTPMiddleware

class TraceMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        trace_id = request.headers.get("x-trace-id") or uuid.uuid4().hex
        start = time.perf_counter()
        response = await call_next(request)
        response.headers["x-trace-id"] = trace_id
        response.headers["x-response-time"] = f"{(time.perf_counter() - start) * 1000:.2f}ms"
        return response
```

- 注册顺序：**后注册的在最外层**（洋葱模型：请求先进最外层，响应最后出最外层）。
- `BaseHTTPMiddleware`（也就是 `@app.middleware("http")`）有性能开销，并且对流式响应 / 后台任务有已知的兼容性问题；高并发或 SSE 场景建议写**纯 ASGI 中间件**（`async def __call__(self, scope, receive, send)`）。
- 不要用 `try/except` 在中间件里吞掉业务异常，异常交给全局异常处理器；CORS 中间件要放在其他中间件外面。

## CORS 怎么配置？为什么带 Cookie 时不能用 `*`？

```python
from fastapi.middleware.cors import CORSMiddleware

app.add_middleware(
    CORSMiddleware,
    allow_origins=["https://your-app.com"],   # 不要用 ["*"] 同时开 credentials
    allow_credentials=True,                   # 允许携带 Cookie / Authorization
    allow_methods=["*"],
    allow_headers=["*"],
)
```

- 浏览器跨域带凭证（`credentials: "include"`）时，响应头 `Access-Control-Allow-Origin` 必须是**具体域名**，不能是 `*`，否则浏览器拒绝。
- 预检请求 `OPTIONS` 由 CORSMiddleware 处理，不需要自己写路由。
- 常见坑：自定义响应头（如 `token`、`x-trace-id`）前端要能读到，需要配 `expose_headers`；带自定义请求头的请求会触发预检，`allow_headers` 要放行。

## 同步路由（`def`）和异步路由（`async def`）有什么区别？

- `async def`：直接运行在**事件循环**里，不会自动切换到线程；内部所有 IO 都必须是异步的（异步 DB 驱动、`httpx.AsyncClient`、`redis.asyncio`）。
- `def`：Starlette 会把它丢到**线程池**里执行（anyio 默认约 40 个线程），阻塞调用不会卡住事件循环，但线程池满后请求会排队。
- 在 `async def` 里写阻塞代码（`time.sleep`、同步 `requests`、同步 SQLAlchemy）会阻塞整个 worker 的所有请求——**这是 FastAPI 最常见的性能问题**。

```python
# ❌ 错误：卡住事件循环
@app.get("/bad")
async def bad():
    time.sleep(1)
    return {"ok": True}

# ✅ 正确：要么用异步库，要么用同步路由
@app.get("/good")
async def good():
    await asyncio.sleep(1)
    return {"ok": True}

@app.get("/also-good")
def also_good():          # 同步路由，自动走线程池
    time.sleep(1)
    return {"ok": True}

# ✅ 在 async 路由里必须调同步函数：丢到线程里
@app.get("/hybrid")
async def hybrid():
    result = await asyncio.to_thread(blocking_fn)
    return result
```

- 一个项目里可以混用，但同一个请求链路里不要混用同步 / 异步数据库会话。

## FastAPI 的启动和关闭（lifespan）怎么做？

用 `lifespan` 上下文管理器代替已废弃的 `@app.on_event("startup")` / `shutdown`：

```python
from contextlib import asynccontextmanager
import httpx
from fastapi import FastAPI

@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.http = httpx.AsyncClient(timeout=10)   # 启动：全局共享
    app.state.redis = await create_redis_pool()
    yield                                            # 应用运行
    await app.state.http.aclose()                    # 关闭：优雅释放
    await app.state.redis.close()

app = FastAPI(lifespan=lifespan)
```

- `yield` 前面的代码在应用启动时执行一次，后面的在关闭时执行（收到 SIGTERM 后等当前请求处理完再执行）。
- 共享的 HTTP 客户端、Redis、DB engine、模型加载等都放这里，**不要每个请求都新建连接**。
- 测试时 `TestClient(app)` 作为上下文管理器使用，会触发 lifespan。

## 异常处理：怎么统一错误响应？

```python
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

app = FastAPI()

@app.exception_handler(RequestValidationError)
async def validation_handler(request: Request, exc: RequestValidationError):
    return JSONResponse(
        status_code=422,
        content={"code": 42200, "message": "参数校验失败", "errors": exc.errors()},
    )

@app.exception_handler(ValueError)
async def value_error_handler(request: Request, exc: ValueError):
    return JSONResponse(status_code=400, content={"code": 40000, "message": str(exc)})
```

- `HTTPException(status_code=..., detail=..., headers=...)`：业务里主动抛出，FastAPI 默认返回 `{"detail": ...}`。
- 参数校验失败默认返回 `422`（`RequestValidationError`）；可以自定义处理器改成统一结构。
- 注册自定义 `ExceptionHandler` 可以统一错误响应格式（`code / message / data`），但 500 级别异常不要暴露堆栈。
- 业务代码里可以自定义异常类（`AppError` → `NotFoundError` / `PermissionDeniedError`），统一映射成 HTTP 状态码。

## 怎么实现统一响应体（`{code, message, data}`）？

常见做法有两种：

1. **路由层返回字典**，约定 `/api/v1` 下所有接口返回统一结构，配合 `response_model` 校验（或 `response_model=ApiResponse[UserOut]` 泛型模型）。
2. **中间件 / 自定义路由类** 统一包装（不推荐在中间件里重新读响应体，会破坏流式响应）。

```python
from typing import Generic, TypeVar
from pydantic import BaseModel

T = TypeVar("T")

class ApiResponse(BaseModel, Generic[T]):
    code: int = 0
    message: str = "ok"
    data: T | None = None

@router.get("/users/{user_id}", response_model=ApiResponse[UserOut])
async def get_user(user_id: int, db: DB):
    user = await db.get(User, user_id)
    if not user:
        raise HTTPException(404, "用户不存在")
    return ApiResponse(data=user)
```

- 也可以继续用 RESTful 风格：HTTP 状态码表示成功 / 失败，错误体 `{"code": "...", "message": "..."}`。两种都能用，关键是前后端约定一致。

## 怎么返回自定义 Response / 流式响应（SSE）？

```python
from fastapi.responses import StreamingResponse, ORJSONResponse, FileResponse

# 1. JSON / 文件
return ORJSONResponse(content={"ok": True})       # 更快，需安装 orjson
return FileResponse(path="report.pdf", filename="报告.pdf", media_type="application/pdf")

# 2. LLM 流式输出：SSE
@app.post("/chat/stream")
async def chat_stream(request: Request, payload: ChatIn):
    async def event_generator():
        async for chunk in call_llm_stream(payload.question):
            if await request.is_disconnected():   # 客户端断开要及时停止
                break
            yield f"data: {json.dumps({'delta': chunk}, ensure_ascii=False)}\n\n"
        yield "data: [DONE]\n\n"

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",            # 关闭 Nginx 缓冲，避免 SSE 被攒着发
        },
    )
```

- SSE 的格式：每条消息 `data: <内容>\n\n`，`EventSource` 自动按空行切分消息。
- 客户端断开时生成器要退出（否则任务泄漏、浪费 token）；`await request.is_disconnected()` 或者捕获 `asyncio.CancelledError`。
- 前端如果需要 POST + 自定义头，用 `fetch` + `ReadableStream` 读取响应，而不是 `EventSource`（`EventSource` 只支持 GET）。
- WebSocket：`@app.websocket("/ws")`，用 `await websocket.accept()`、`await websocket.receive_text()`、`await websocket.send_text()`，断线捕获 `WebSocketDisconnect`；多人广播需要自己维护连接表（`ConnectionManager`），多实例部署需要 Redis Pub/Sub 等外部广播。

## 怎么实现认证（JWT）？OAuth2PasswordBearer 是怎么工作的？

```python
from fastapi import Depends, HTTPException
from fastapi.security import OAuth2PasswordBearer, OAuth2PasswordRequestForm
from datetime import datetime, timedelta, timezone
import jwt

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login")

def create_access_token(sub: str, expire_minutes: int = 30) -> str:
    payload = {"sub": sub, "exp": datetime.now(timezone.utc) + timedelta(minutes=expire_minutes)}
    return jwt.encode(payload, SECRET_KEY, algorithm="HS256")

def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, SECRET_KEY, algorithms=["HS256"])
    except jwt.ExpiredSignatureError:
        raise HTTPException(401, "token 已过期")
    except jwt.InvalidTokenError:
        raise HTTPException(401, "token 无效")

@app.post("/api/v1/auth/login")
async def login(form: OAuth2PasswordRequestForm = Depends(), db: DB = ...):
    user = await authenticate(db, form.username, form.password)  # bcrypt 校验密码
    if not user:
        raise HTTPException(400, "用户名或密码错误")
    return {
        "access_token": create_access_token(str(user.id)),
        "refresh_token": create_refresh_token(str(user.id)),
        "token_type": "bearer",
    }

async def get_current_user(
    token: str = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    payload = decode_token(token)
    user = await db.get(User, int(payload["sub"]))
    if not user:
        raise HTTPException(401, "用户不存在")
    return user
```

- `OAuth2PasswordBearer(tokenUrl=...)` 是一个**特殊依赖**：从 `Authorization: Bearer <token>` 取 token；同时它告诉 OpenAPI 文档“这是一个 OAuth2 密码流”，`/docs` 上会出现 Authorize 按钮，`tokenUrl` 指向登录接口。
- 登录接口用 `OAuth2PasswordRequestForm`：接收 `application/x-www-form-urlencoded` 形式的 `username` / `password`（字段名固定，用户名放在 username 里）。
- 双 token 方案：`access_token` 短期 + `refresh_token` 长期；refresh 存 DB / Redis 以便吊销；access 过期时前端用 refresh 换新 token 并重试原请求。
- 如果是 API Key：`APIKeyHeader(name="X-API-Key")` / `APIKeyQuery` / `APIKeyCookie`。
- 密码存哈希：`bcrypt` 或 `argon2`，绝不明文或可逆加密。

## 怎么做权限控制（RBAC）和路由级鉴权？

用**依赖工厂**（返回一个依赖函数）+ 路由 / 路由组依赖：

```python
def require_permission(permission: str):
    async def checker(user: User = Depends(get_current_user)) -> User:
        if permission not in get_user_permissions(user):
            raise HTTPException(403, "没有权限")
        return user
    return checker

@router.delete("/kb/{kb_id}", dependencies=[Depends(require_permission("kb:delete"))])
async def delete_kb(kb_id: int, user: User = Depends(get_current_user)):
    ...
```

- **认证**（你是谁）用 `get_current_user`；**鉴权**（能做什么）用 `require_permission`。
- 一个路由既要拿用户对象、又要校验权限时，可以在依赖里把 user 返回出来，避免重复查询（依赖缓存会复用同一次结果）。
- 数据级权限（只能看自己租户 / 自己的数据）要写在查询条件里：所有查询强制带 `tenant_id` / `user_id`，不能只靠接口级权限。

## FastAPI 里怎么做多租户隔离？

- 从 token / 请求头解析 `tenant_id`，做成依赖 `get_tenant_id`，注入到 DB 查询和缓存 key 里。
- 每个请求的 DB session 绑定租户上下文（如 PostgreSQL 的 `SET LOCAL app.tenant_id` + 行级安全策略 RLS），或者所有查询强制 `WHERE tenant_id = ?`。
- 鉴权时校验“当前用户是否属于这个租户 / 是否有该资源权限”，防止水平越权。
- 依赖里集中处理，避免每个接口手写；用 `contextvars` 传递当前租户和 `trace_id`。

```python
tenant_id: ContextVar[str] = ContextVar("tenant_id", default="")

async def get_tenant(x_tenant_id: str = Header(...)) -> str:
    token = tenant_id.set(x_tenant_id)
    try:
        yield x_tenant_id
    finally:
        tenant_id.reset(token)
```

## 怎么处理文件上传？大文件怎么办？

```python
@app.post("/files")
async def upload_file(file: UploadFile = File(...)):
    # 小文件：直接读入内存
    content = await file.read()

    # 大文件：分块读写，边读边写到对象存储，避免一次性占内存
    await object_storage.upload(file.file, file.filename)
    return {"filename": file.filename, "size": file.size, "type": file.content_type}
```

- `UploadFile` 底层是 `SpooledTemporaryFile`：小文件在内存，超过阈值落盘；有 `filename`、`content_type`、`size`，`read()` / `seek()` 是异步方法。
- 大小限制：服务端校验 `file.size` 或读取时限制字节数；Nginx / 网关层也可以限制 `client_max_body_size`。
- 大文件更推荐 **预签名 URL 直传对象存储（MinIO / S3）**：后端只签发 URL 和保存元数据，文件不经过业务服务。
- 注意：上传的文件名不要直接用作存储路径（路径穿越），做扩展名校验和内容类型校验；图片可以再做一次解码校验。

## 数据库集成：AsyncSession 依赖和事务怎么设计？

```python
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine, AsyncSession

engine = create_async_engine(DATABASE_URL, pool_size=10, max_overflow=20, pool_pre_ping=True)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)

async def get_db():
    async with SessionLocal() as session:
        try:
            yield session
        except Exception:
            await session.rollback()
            raise
```

- 用 `yield` 依赖提供 session，请求结束自动关闭；写操作在 endpoint 里显式 `await db.commit()`，异常自动回滚。
- `expire_on_commit=False`：commit 后对象属性不过期，避免异步下访问属性触发隐式 IO（`MissingGreenlet` 报错）。
- 异步下不能使用懒加载：关系查询用 `selectinload` / `joinedload` 预加载，否则返回 ORM 对象时可能报错或触发 N+1。
- 事务边界放在 service 层（一个业务操作一个事务），不要在事务里调外部 LLM / HTTP 接口（长事务占连接、锁行）。
- 连接池参数 × worker 数量 ≤ 数据库最大连接数（每个 worker 是独立进程，各有一份连接池）。
- 表结构变更用 **Alembic** 管理，启动时不要用 `create_all`。

## 怎么在 FastAPI 里做后台任务？和任务队列怎么选？

- **`BackgroundTasks`**：响应返回后在同一进程的事件循环里执行，轻量、零依赖；适合发邮件、写日志、记录埋点等短任务。进程重启会丢任务，不支持重试 / 延迟 / 分布式。
- **ARQ / Celery + Redis**：独立 worker 进程，支持重试、定时、并发控制、状态查询；适合文档解析、切片、Embedding、报告生成等长耗时任务。
- 常见模式：接口里写任务表（`status = pending`）→ 投递队列 → 立即返回 `task_id` → 前端轮询 `GET /tasks/{id}` 或通过 SSE / WebSocket 接收进度。
- 注意：`BackgroundTasks` 里不要做重 CPU / 长阻塞，否则影响其他请求；它运行在响应之后的同一个 worker 上。

## 怎么实现限流和幂等？

- **限流**：
  - Redis + 固定窗口 / 滑动窗口 / 令牌桶（Lua 脚本保证原子性），按用户 / IP / 接口维度计数。
  - 做成依赖或中间件，超限返回 `429` + `Retry-After`。
  - 第三方库：`slowapi`（基于 limits）；网关层（Nginx / 云网关）也常做一层。
- **幂等**（支付、创建订单、创建任务等写操作）：
  - 客户端传 `Idempotency-Key` 请求头；服务端用唯一键存到幂等表（key + 用户 + 接口 + 结果），重复请求直接返回首次结果。
  - DB 唯一约束兜底，防止并发重复插入。
  - 状态机型任务：任务已存在就返回已有 `task_id`。

## 配置管理怎么做？

- `pydantic-settings` 的 `BaseSettings` + `.env` 文件 + 环境变量；不同环境（dev / test / prod）用不同 `.env`，生产用环境变量或密钥管理服务注入。

```python
from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str
    redis_url: str = "redis://localhost:6379/0"
    jwt_secret: str
    debug: bool = False
    llm_api_key: str = ""

@lru_cache
def get_settings() -> Settings:
    return Settings()
```

- 用 `lru_cache` 让配置只加载一次；测试时可以通过 `get_settings.cache_clear()` 或依赖覆盖替换配置。
- 密钥不要写进代码仓库；启动时如果缺少必需配置应快速失败（fail fast）。

## 怎么写测试？

```python
import pytest
from httpx import AsyncClient, ASGITransport
from app.main import app
from app.db import get_db

@pytest.fixture
async def client(test_db):
    async def override_get_db():
        yield test_db
    app.dependency_overrides[get_db] = override_get_db
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as c:
        yield c
    app.dependency_overrides.clear()

@pytest.mark.asyncio
async def test_create_user(client):
    resp = await client.post("/api/v1/users", json={"email": "a@b.com", "nickname": "a"})
    assert resp.status_code == 201
```

- **`TestClient`**（同步）适合简单测试；异步测试用 `httpx.AsyncClient` + `ASGITransport(app=app)`。
- 用 `dependency_overrides` 替换数据库、外部服务、鉴权依赖，测试不连真实环境。
- 用独立测试库（如 `xxx_test`），每个用例事务回滚或测试前清表；外部 HTTP 用 `respx` / `httpx.MockTransport` 拦截。
- `TestClient(app)` / `AsyncClient` 在进入上下文时才会执行 lifespan。

## 生产部署怎么做？

- **ASGI 服务器**：`uvicorn`；多进程用 `uvicorn --workers 4` 或 `gunicorn -k uvicorn.workers.UvicornWorker -w 4`（gunicorn 负责进程管理、自动重启）。
- **worker 数量**：`2 × CPU + 1` 是经验起点，实际按压测和 IO 比例调整；每个 worker 是独立进程，内存 / 连接池 / 内存缓存都不共享。
- **前置 Nginx**：TLS、反向代理、负载均衡、静态资源、限流；SSE 要设置 `proxy_buffering off`、`proxy_read_timeout` 调大、`X-Accel-Buffering: no`。
- **容器化**：Docker 多阶段构建、非 root 用户、`HEALTHCHECK` 指向 `/health`、配置用环境变量注入。
- **健康检查**：`/health/live`（进程存活）和 `/health/ready`（DB / Redis 等依赖可用）。
- **可观测性**：结构化日志带 `trace_id`、Prometheus 指标（QPS、P95 延迟、错误率）、OpenTelemetry 链路追踪。
- **关闭文档**：生产可设 `FastAPI(docs_url=None, redoc_url=None, openapi_url=None)` 或加鉴权，避免接口信息泄露。
- **优雅停机**：处理 SIGTERM，等正在进行的请求完成再退出（uvicorn 的 `--timeout-graceful-shutdown`）。
- **性能开关**：`ORJSONResponse` 作为默认响应类、`GZipMiddleware`、静态资源 CDN、缓存热点数据。

## FastAPI 常见踩坑清单

- `async def` 里使用同步库（`requests`、同步 SQLAlchemy、`time.sleep`）→ 阻塞事件循环。
- 在模块级创建全局 DB session / 连接并跨请求复用 → session 不是线程（协程）安全的，必须每请求一个。
- `yield` 依赖里做耗时清理（如关闭连接池）→ 拖慢每个请求。
- 动态路由写在静态路由前面 → `/users/me` 被 `/users/{id}` 抢走。
- Pydantic 模型和 ORM 模型混用，把密码哈希等敏感字段暴露在响应里 → 用 `response_model` 过滤。
- 返回 ORM 对象时触发懒加载 → 异步下报 `MissingGreenlet`，用预加载。
- 在 `BaseHTTPMiddleware` 里处理流式响应 / 捕获异常，导致 SSE 卡住或异常被吞 → 用纯 ASGI 中间件或全局异常处理器。
- 循环导入：`models` ↔ `schemas` ↔ `api` 互相 import → 用 `TYPE_CHECKING`、拆分公共模块、局部导入。
- 路径参数类型声明为 `str`，内部再手工转换，不如直接声明 `int`，让 FastAPI 自动校验并返回 422。
- 依赖里用了 `Header(...)` 但没设默认值，导致缺少可选头时 422。
- CORS 配置 `allow_origins=["*"]` + `allow_credentials=True`，浏览器直接拒绝。
- 不同 worker 间用进程内字典存状态（会话、限流计数、WebSocket 连接）→ 多实例下不一致，要用 Redis / 数据库。
- 后端返回 422 时前端按 400 处理，错误结构对不上 → 统一校验错误格式。

## 开放设计题：如何设计一个 FastAPI 项目的目录结构？

```text
app/
├── main.py                 # 创建 FastAPI 实例、注册路由/中间件/异常处理器/lifespan
├── config.py               # Settings（pydantic-settings）
├── db.py                   # engine、SessionLocal、get_db
├── deps.py                 # 公共依赖：get_current_user、get_tenant_id、require_permission
├── api/
│   └── v1/
│       ├── router.py       # 汇总各模块路由
│       ├── auth.py
│       ├── users.py
│       └── kb.py
├── models/                 # SQLAlchemy ORM 模型
├── schemas/                # Pydantic 请求/响应模型
├── services/               # 业务逻辑（可被路由和任务共用）
├── tasks/                  # ARQ / Celery 任务
├── core/                   # 安全(jwt)、异常、日志、中间件
└── tests/
```

- 分层原则：**路由层只做参数解析和响应组装；业务逻辑放 service；数据访问放 model / repository**。
- 公共逻辑（鉴权、租户、DB session）收敛到 `deps.py`；异常和统一响应在 `core/` 里集中处理。
- 按业务模块（纵向切分）组织代码，而不是按功能（models 一个文件、views 一个文件）堆成巨石。

## 开放设计题：接口从 50ms 变慢到 2s，怎么排查？

1. **定位范围**：看监控 / 日志，是单接口慢还是全站慢；是 P95 慢还是偶发；什么时间开始。
2. **看是否阻塞事件循环**：是不是在 `async def` 里调了同步 DB / 同步 HTTP / 大计算；用 `asyncio` 的慢回调日志或 py-spy 看。
3. **看依赖**：数据库慢查询（`EXPLAIN ANALYZE`、缺索引、全表扫描、N+1、长事务 / 锁等待）；Redis 慢查询；外部 API 超时重试。
4. **看连接池**：连接池被打满会排队等待（`pool_timeout`），确认 `pool_size` × worker 数和 DB 最大连接数。
5. **看资源**：CPU、内存、GC、容器限流（CPU throttling）、磁盘 IO。
6. **优化手段**：加索引、预加载解决 N+1、缓存热点、异步化 / 并发外部调用（`asyncio.gather`）、分页 / 懒加载、把重活移到任务队列。
7. **改完压测验证**（locust / k6 / wrk），确认 P95 和错误率。

## 面试速答

- **“FastAPI 的依赖注入是怎么实现的？”** 启动时分析函数签名里的 `Depends`，运行时递归解析依赖、执行并缓存（同一请求同一依赖只算一次），以参数形式注入；`yield` 依赖在请求结束后做清理。
- **“`async def` 和 `def` 路由的区别？”** 前者在事件循环里跑，必须全异步；后者被丢到线程池，可以安全调同步库。
- **“为什么返回 422？”** 请求参数 / 请求体校验不通过，由 `RequestValidationError` 触发。
- **“怎么统一鉴权？”** 把 `get_current_user` 作为依赖挂在路由 / 路由组 / 全局，业务里通过 `Depends` 拿到当前用户。
- **“怎么做 SSE？”** `StreamingResponse` + 异步生成器，`media_type="text/event-stream"`，每条消息 `data: ...\n\n`，配合关闭 Nginx 缓冲和客户端断开检测。
- **“`OAuth2PasswordBearer` 做了什么？”** 从 `Authorization: Bearer` 提取 token，并在 OpenAPI 文档里声明 OAuth2 密码流（`tokenUrl` 指向登录接口）。
- **“FastAPI 的性能瓶颈一般在哪？”** 不在框架本身，而在同步阻塞调用、数据库 N+1、连接池、外部依赖超时和序列化。
- **“为什么生产要用多个 worker？”** 一个 worker 是单事件循环、单进程；多 worker 才能吃满多核、隔离故障，但要注意共享状态（缓存、限流、WebSocket）不能放进程内存。