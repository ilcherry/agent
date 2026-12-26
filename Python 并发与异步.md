# Python 并发与异步

> 高频考点：进程 / 线程 / 协程对比、GIL、线程池与进程池、`asyncio` 事件循环、协程调度、超时与取消、以及 FastAPI 里的异步实践。

## 并行、并发、同步、异步分别是什么？

- **并发（Concurrency）**：同一时间段内处理多个任务（单核交替执行也算）。
- **并行（Parallelism）**：同一时刻真正同时执行（需要多核）。
- **同步**：调用方必须等到结果返回才能继续。
- **异步**：发起任务后先做别的，结果就绪后再回来处理；不一定需要多线程。

一句话：**并发是“结构”，并行是“执行”；异步是“不阻塞等待”的编程方式。**

## 进程、线程、协程有什么区别？

| 维度 | 进程 Process | 线程 Thread | 协程 Coroutine（asyncio） |
| --- | --- | --- | --- |
| 调度方 | 操作系统 | 操作系统 | 用户态事件循环 |
| 内存 | 独立地址空间 | 共享进程内存 | 共享进程内存 |
| 切换开销 | 最大 | 中等（内核态切换） | 最小（函数级切换） |
| 并行能力 | 真并行（多核） | 受 GIL 限制，CPU 密集不并行 | 单线程内并发 |
| 通信 | 队列 / 管道 / 共享内存 / Manager | 共享变量 + 锁 | 直接共享 + `asyncio.Queue` |
| 适合场景 | CPU 密集、隔离要求高 | IO 密集（阻塞型库） | 高并发 IO（网络请求、DB、LLM 流式） |

## GIL 对并发的影响？怎么选并发模型？

- CPython 中 GIL 保证同一时刻只有一个线程执行字节码。
- **CPU 密集**（加解密、压缩、大量计算）→ 多进程（`multiprocessing` / `ProcessPoolExecutor`），绕开 GIL，吃满多核。
- **IO 密集**（HTTP、DB、文件、等待 LLM 返回）→ 多线程（`ThreadPoolExecutor`）或协程（`asyncio`）；协程更高并发、更低开销。
- 混合场景：进程 + 协程 / 进程池 + 线程池；或者在进程池里跑 asyncio。
- 补充：Python 3.13+ 的实验性自由线程（no-GIL）构建可以让多线程真正并行，但常用库兼容性和性能还需评估。

## `multiprocessing` 怎么用？进程间怎么通信？

```python
from multiprocessing import Pool, Queue, Process

def square(x):
    return x * x

if __name__ == "__main__":          # Windows / macOS(spawn) 必须加
    with Pool(processes=4) as pool:
        print(pool.map(square, [1, 2, 3, 4]))
        print(pool.apply_async(square, (5,)).get(timeout=5))
```

- 进程间通信：`Queue`、`Pipe`、`Manager`（共享 dict / list）、`Value` / `Array`（共享内存）、Linux 下的 shm。
- 启动方式：`fork`（快，但不安全，多线程 / 某些库会出问题）、`spawn`（默认于 macOS / Windows，干净但慢）、`forkserver`。
- 坑：进程之间**不共享内存**，传入对象需要可 `pickle`；全局状态、打开的连接不能直接被子进程继承；必须写 `if __name__ == "__main__":`。

## `threading` 有哪些常用同步原语？

```python
import threading

lock = threading.Lock()          # 普通互斥锁
rlock = threading.RLock()        # 可重入锁
sem = threading.Semaphore(5)     # 信号量：限制并发数
event = threading.Event()        # 事件：等待 / 通知
cond = threading.Condition(lock) # 条件变量：生产消费
```

- 守护线程：`threading.Thread(target=..., daemon=True)`，主线程退出时自动结束。
- 线程安全：`list.append`、`dict` 的单次操作受 GIL 保护，但**复合操作（读-改-写、检查后再操作）并不原子**，需要加锁。
- 死锁：多把锁的加锁顺序不一致时会发生；避免嵌套锁、`with lock`、设置超时 `lock.acquire(timeout=...)`。
- Python 的 `threading` 没有真正的“线程取消”，只能让线程自己检查停止标志 / `Event`。

## `concurrent.futures` 线程池 / 进程池

```python
from concurrent.futures import ThreadPoolExecutor, ProcessPoolExecutor, as_completed

with ThreadPoolExecutor(max_workers=10) as ex:
    futures = {ex.submit(fetch, url): url for url in urls}
    for fut in as_completed(futures):
        try:
            print(futures[fut], fut.result())
        except Exception as e:
            print("失败", futures[fut], e)
```

- `submit` 返回 `Future`，`result()` 会阻塞等结果，`as_completed` 按完成顺序遍历。
- `executor.map(fn, items)` 返回迭代器，结果**按输入顺序**返回（当前项没完成不会返回下一项）。
- 线程池里的异常不会自动抛出，一定要 `result()` 或 `add_done_callback` 处理。

## `asyncio` 的事件循环是怎么工作的？

- 事件循环（Event Loop）是**单线程的调度器**：维护一个任务队列，循环取出可执行的任务运行，遇到 `await`（等待 IO / sleep）就挂起当前协程，把控制权交回事件循环，去执行别的任务。
- 协程（`async def` 函数）是**用户态的轻量级任务**，由 Python 代码切换，没有内核线程切换开销；一个协程就是一个可暂停 / 恢复的状态机。
- 事件循环底层用 `select` / `epoll`（Linux）、`kqueue`（macOS）、`IOCP`（Windows）做 IO 多路复用（via 标准库 `selectors`）。
- **协程不会自动并行**：它只负责“等待时不占线程”。CPU 密集任务依然会阻塞事件循环。

```python
async def main():
    await asyncio.sleep(1)      # 非阻塞等待，让出控制权

asyncio.run(main())
```

## asyncio 的核心 API：Task、gather、wait、超时、取消

```python
async def main():
    # 1. create_task：并发调度
    t1 = asyncio.create_task(fetch("a"))
    t2 = asyncio.create_task(fetch("b"))

    # 2. gather：聚合结果，默认一个异常会向上抛
    results = await asyncio.gather(t1, t2, return_exceptions=True)

    # 3. wait：等待完成，可选择模式
    done, pending = await asyncio.wait([t1, t2], return_when=asyncio.FIRST_COMPLETED)

    # 4. 超时
    try:
        await asyncio.wait_for(fetch_slow(), timeout=3)
    except asyncio.TimeoutError:
        ...

    # 5. Python 3.11+ 的推荐写法
    async with asyncio.timeout(3):
        await fetch_slow()

    # 6. 3.11+ TaskGroup：结构化的并发（异常时自动取消其余任务）
    async with asyncio.TaskGroup() as tg:
        tg.create_task(fetch("a"))
        tg.create_task(fetch("b"))
```

- **取消**：`task.cancel()` 会在协程下一次 `await` 处抛出 `CancelledError`，所以协程里应该用 `try/finally` 做清理，**不要吞掉 `CancelledError`**。
- **`asyncio.Queue`**：协程间通信（生产者 / 消费者）；`asyncio.Lock`、`Semaphore`、`Event` 用来限流与同步。
- `asyncio.to_thread(func, *args)` / `loop.run_in_executor(None, func)`：把阻塞函数丢到线程池，避免卡住事件循环。

## 在协程里调用了阻塞函数会怎样？怎么处理？

会**卡住整个事件循环**，所有并发协程都停住（相当于一个线程里的 `sleep` 卡死所有请求）。

```python
# ❌ 阻塞整个事件循环
async def bad():
    time.sleep(5)                       # 应该用 await asyncio.sleep(5)
    requests.get(url)                   # 同步 HTTP 库，阻塞
    await session.execute(...)          # 同步 DB 驱动，阻塞

# ✅ 处理方式
async def good():
    await asyncio.sleep(5)
    async with httpx.AsyncClient() as client:
        await client.get(url)           # 原生异步 HTTP
    await asyncio.to_thread(blocking_io)   # 只能同步调用的库，丢线程池
```

判断标准：**`async def` 里不要出现阻塞调用**；用异步驱动（`asyncpg`、`SQLAlchemy AsyncSession`、`redis.asyncio`、`httpx`、`aiohttp`、`aiofiles`）。

## 手写一个并发限流的异步任务

```python
import asyncio

async def fetch_all(urls, limit=10):
    sem = asyncio.Semaphore(limit)

    async def worker(url):
        async with sem:
            return await fetch(url)

    return await asyncio.gather(*(worker(u) for u in urls), return_exceptions=True)

async def produce_consumer():
    q = asyncio.Queue(maxsize=100)

    async def producer():
        for i in range(100):
            await q.put(i)
            await asyncio.sleep(0.01)
        await q.put(None)

    async def consumer():
        while (item := await q.get()) is not None:
            await handle(item)

    await asyncio.gather(producer(), consumer(), consumer())
```

## `asyncio` 与线程、多进程的选择速答

- 高并发网络 IO（几千连接、LLM 流式输出、爬虫、Web 后端）→ `asyncio`。
- 有些库只有同步版本（ORM 同步驱动、云 SDK、CPU 计算）→ 线程池（`to_thread` / `ThreadPoolExecutor`）。
- CPU 密集 / 需要隔离稳定性 → 多进程池（或 Celery / ARQ 这类外部任务队列）。
- 一个常见的生产架构：**Web 层 asyncio 处理请求 → 重任务丢给任务队列（ARQ / Celery）或进程池**；不把长耗时任务放在请求协程里。

## 异步上下文管理器与异步迭代器

```python
import asyncio

class AsyncTimer:
    async def __aenter__(self):
        self.start = asyncio.get_running_loop().time()
        return self

    async def __aexit__(self, exc_type, exc, tb):
        print(asyncio.get_running_loop().time() - self.start)

async def agen(n):
    for i in range(n):
        await asyncio.sleep(0.01)
        yield i

async for x in agen(3): ...

async with AsyncTimer():
    await asyncio.sleep(0.1)
```

## 常见坑汇总

- 直接调用协程函数 `fetch()` 而不 `await`，什么都不会发生（只创建了协程对象，还提示 `coroutine was never awaited`）。
- `asyncio.create_task` 创建的 task 没有保存引用，可能被 GC 回收（建议放在集合里或 `await gather`）。
- `gather` 默认遇到第一个异常就抛（其他任务不一定被取消），要拿全部结果用 `return_exceptions=True`；需要结构化取消用 `TaskGroup`。
- 在 `async def` 中使用 `time.sleep`、`requests`、同步 DB / Redis 驱动 → 事件循环阻塞。
- 在事件循环里创建新事件循环（`asyncio.run` 在协程里调用会报错）；在多线程中用 `asyncio.run_coroutine_threadsafe`。
- 异步生成器不能直接 `return` 值；只能 `yield`。
- `uvloop` 可以替换默认事件循环提升性能（Linux / macOS，部署时可选项；Python 3.14 起未内置为默认）。

## FastAPI / uvicorn 场景下的异步怎么用？

- `async def` 路由：直接运行在事件循环中，**必须在内部全部使用异步 IO**；一旦有阻塞调用，整个 worker 的所有请求都被拖慢。
- `def` 路由：FastAPI 会自动把它放到线程池（anyio）里执行，可以安全调用阻塞库，但有线程切换开销，并发大时线程池也会成为瓶颈。
- 数据库：`create_async_engine("postgresql+asyncpg://...")` + `AsyncSession`，不要在同一请求里混用同步 session。
- Redis：`redis.asyncio`；HTTP：`httpx.AsyncClient`（全生命周期复用一个实例）。
- 高并发 Web 用多个 uvicorn worker（多进程）+ 每个进程内部 asyncio。
- SSE / WebSocket：`StreamingResponse`（`async def generator`）和 `@app.websocket`，都用异步生成器，注意客户端断开时 `request.is_disconnected()` 及时退出，避免泄漏任务。