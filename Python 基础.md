# Python 基础

> 前端转 Python / Agent 开发岗的高频基础题：语言特性、对象模型、闭包与装饰器、生成器、GIL、内存管理、常见陷阱与手写题。

## Python标准库有哪些？

常用标准库有不少，按使用场景列在下面，并优先标出你在后端和 Agent 项目里最可能用到的模块：

## 一、语言基础与数据结构

| 模块 | 用途 |
| --- | --- |
| `typing` | 类型注解，如 `TypedDict`、`Optional`、`Protocol`、`Literal` |
| `dataclasses` | 自动生成 `__init__`、`__repr__`、`__eq__` 等方法的轻量数据类 |
| `enum` | 枚举，用来表示状态码和任务类型 |
| `collections` | `Counter` 计数、`defaultdict` 带默认值、`deque` 双端队列、`namedtuple` |
| `itertools` / `functools` | 迭代器组合；`lru_cache` 缓存、`partial` 固定参数、`wraps` 装饰器 |
| `heapq` / `bisect` | 堆；在有序列表中二分查找 |
| `contextlib` | `with` 上下文管理器（`@contextmanager`、`suppress`） |
| `copy` / `abc` / `inspect` | 深浅拷贝、抽象基类；`inspect` 查看函数签名 |

## 二、文本、正则与数据格式

| 模块 | 用途 |
| --- | --- |
| `re` | 正则表达式 |
| `json` | JSON 序列化与反序列化 |
| `sqlite3` | 内置轻量数据库 |
| `csv` / `tomllib` / `configparser` | CSV、TOML（3.11+ 只读）、INI 配置 |
| `base64` / `hashlib` / `hmac` / `secrets` | 编码、哈希、签名、安全随机数 |
| `html` / `xml.etree.ElementTree` | HTML 转义；XML 解析 |

## 三、时间、数值与随机

| 模块 | 用途 |
| --- | --- |
| `datetime` / `time` / `zoneinfo` | 日期时间；时区（3.9+） |
| `decimal` / `fractions` | 精确小数（金额必用）；分数 |
| `math` / `statistics` / `random` | 数学函数；统计；随机数 |

## 四、文件、路径与系统

| 模块 | 用途 |
| --- | --- |
| `pathlib` / `os` / `sys` | 路径操作；环境变量、进程信息、解释器相关 |
| `shutil` / `tempfile` / `glob` | 复制、移动、删除文件；临时文件；通配查找 |
| `zipfile` / `tarfile` / `gzip` | 压缩包读写 |
| `subprocess` | 启动子进程、执行命令 |
| `argparse` | 命令行参数解析 |
| `logging` | 日志（工程里别再用 `print` 打日志） |
| `platform` / `getpass` / `uuid` | 系统信息；密码输入；UUID 主键 |

## 五、并发、异步与网络

| 模块 | 用途 |
| --- | --- |
| `asyncio` | 异步事件循环、协程调度 |
| `threading` / `multiprocessing` | 多线程、多进程 |
| `concurrent.futures` | 线程池、进程池（`ThreadPoolExecutor`、`ProcessPoolExecutor`） |
| `queue` / `contextvars` | 线程安全队列；协程上下文变量 |
| `socket` / `ssl` | 底层网络；TLS |
| `urllib.parse` / `urllib.request` / `http.client` | URL 编解码、简易 HTTP 请求 |
| `http.server` | 临时起一个本地服务调试，别用于生产 |

## 六、调试与测试

| 模块 | 用途 |
| --- | --- |
| `unittest` / `unittest.mock` | 单元测试；mock 打桩 |
| `traceback` / `pprint` / `timeit` / `pdb` | 打印异常栈；美化输出；测耗时；断点调试 |
| `warnings` | 控制警告，如把弃用提醒暴露出来 |

## 放到你的项目里，最常打交道的十几个

`typing`、`dataclasses`、`enum`、`collections`、`pathlib`、`datetime`、`json`、`re`、`asyncio`、`concurrent.futures`、`contextlib`、`functools`、`logging`、`uuid`、`secrets`、`argparse`、`unittest.mock`。

两个边界提醒：

- 标准库里的 HTTP 客户端（`urllib.request`、`http.client`）比较底层，真实项目里一般用第三方 `httpx` 或 `requests`；Web 服务端用 FastAPI/uvicorn，标准库的 `http.server` 只适合临时调试。
- 想知道某个模块算不算标准库，一行就能查：


## 简述with方法打开处理文件帮我们做了什么？

`with open(...)` 是一层语法糖，它保证**无论代码块里正常结束还是中途抛异常，文件一定会被关闭**。它替你做了两件事：进入时调用 `__enter__` 拿到文件对象，退出时调用 `__exit__` 确保 `close()`


## Python里的深拷贝和浅拷贝的区别

Python里有copy标准库，用它实现浅拷贝和深拷贝

深拷贝
```python
import copy

b = copy.deepcopy(a)
b[0] = 111
cast(list,b[1]).append(99)

print(a)
print(b)
```

浅拷贝
```python
import copy

b = copy(a)
b[0] = 111
cast(list,b[1]).append(99)

print(a)
print(b)
```

## Python 和 JavaScript 有什么区别？

| 对比项 | Python | JavaScript |
| --- | --- | --- |
| 类型系统 | 动态 + **强类型**（`"1" + 1` 直接报 `TypeError`） | 动态 + 弱类型（隐式转换多） |
| 执行方式 | CPython 先编译成字节码，再由虚拟机解释执行 | 引擎 JIT |
| 并发模型 | GIL：多线程不能真正并行；协程用 `asyncio`；多核用多进程 | 单线程事件循环 + 微任务 / 宏任务；Worker |
| 代码块 | 缩进 | 花括号 |
| 相等比较 | `==` 比值，`is` 比身份 | `==` 会做类型转换，`===` 严格相等 |
| 可变性 | `str` / `tuple` 不可变，`list` / `dict` / `set` 可变 | 原始值不可变，对象可变 |
| 面向对象 | 支持多继承、MRO、鸭子类型 | 原型链 + `class` 语法糖 |
| 包管理 | `pip` / `uv` / `poetry` + 虚拟环境 | `npm` / `pnpm` |
| 典型场景 | 后端、数据、AI / Agent | 浏览器、Node.js |

一句话：**Python 更“规整”，JS 更“灵活”**。前端转 Python 最容易踩的坑是：缩进、`is` / `==`、可变默认参数、`self`、以及 GIL。

## Python 有哪些内置数据类型？哪些是可变的？

- **不可变**：`int`、`float`、`bool`、`str`、`bytes`、`tuple`、`frozenset`、`None`
- **可变**：`list`、`dict`、`set`、`bytearray`

要点：

- 不可变 = 对象创建后值不能原地修改，`a += 1` 是**重新绑定**到新对象，不是修改原对象。
- **只有可哈希（不可变）的对象才能做 `dict` 的 key 或放进 `set`**；`tuple` 里如果装了 `list`，也不能哈希。
- 可变对象作为函数参数、作为默认参数、被多个变量引用时，要特别小心“共享修改”。

## list / tuple / dict / set 的底层实现和复杂度

- **list**：动态数组。按索引访问 `O(1)`；尾部 `append` / `pop` 均摊 `O(1)`；头部或中间插入 / 删除 `O(n)`（要搬元素）；超容量时按约 1.125 倍扩容。
- **tuple**：定长数组，内存更省、可哈希、可作 key，常用于“不可变的记录”。
- **dict**：哈希表（Python 3.6+ 使用紧凑哈希表结构，保留插入顺序，3.7 起写入语言规范）。平均 `O(1)` 查找 / 插入；冲突多或频繁扩容时退化；只有可哈希对象能做 key。
- **set**：基于哈希表实现，去重、`in` 判断平均 `O(1)`，元素无序（迭代顺序取决于哈希，不保证稳定）。

补充：小整数（-5 ~ 256）会被缓存，同一小整数的 `is` 可能是 `True`；编译期字符串常量也可能被复用，所以**不要用 `is` 比较值**。

## `is` 和 `==` 的区别？常见坑有哪些？

- `==` 调用 `__eq__`，比较**值是否相等**。
- `is` 比较**对象身份**，等价于 `id(a) == id(b)`，即是不是同一个对象。

```python
a = [1, 2, 3]
b = [1, 2, 3]
a == b   # True
a is b   # False

x = None
if x is None:      # ✅ 推荐，None 是单例
    ...
if x == None:      # ❌ 不推荐，可能被自定义 __eq__ 影响
    ...
```

常见坑：

- `a = 1000; b = 1000; a is b` 可能为 `False`（超出小整数缓存）；`a = 256; b = 256; a is b` 为 `True`。
- 判断 `None`、`True`、`False` 用 `is`，其余比较用 `==`。

## 深拷贝和浅拷贝的区别？怎么实现？

- **直接赋值**：不拷贝，只是多了一个引用（`b = a`）。
- **浅拷贝**：新建外层容器，**内层元素仍是同一引用**。`copy.copy()`、切片 `a[:]`、`list(a)`、`dict.copy()`、`set.copy()`。
- **深拷贝**：递归复制所有层级，彼此完全独立。`copy.deepcopy()`，内部用 `memo` 字典记录已拷贝对象，避免循环引用无限递归。

```python
import copy

a = {"list": [1, 2]}
b = copy.copy(a)      # 浅拷贝
b["list"].append(3)   # a 里的 list 也被改了

c = copy.deepcopy(a)  # 深拷贝
c["list"].append(4)   # a 不受影响
```

- `deepcopy` 处理不了的情况（文件句柄、连接等），可以在类里实现 `__deepcopy__(self, memo)`。
- 不可变对象（`int`、`str`、`tuple`）赋值 / 拷贝不会出问题，因为无法原地修改。

## 为什么函数默认参数不要用 `[]` 或 `{}`？

默认参数的值在**函数定义时只求值一次**，之后每次调用共用同一个对象。

```python
# ❌ 错误写法
def add(item, bucket=[]):
    bucket.append(item)
    return bucket

add(1)  # [1]
add(2)  # [1, 2]  ← 结果被污染了

# ✅ 正确写法
def add(item, bucket=None):
    if bucket is None:
        bucket = []
    bucket.append(item)
    return bucket
```

## Python 的参数传递是值传递还是引用传递？

准确的说法是：**传对象引用（call by sharing）**。

- 函数内对参数**重新赋值**，不会影响外部变量（只是改了局部名字的指向）。
- 如果参数是**可变对象**，在函数内原地修改（`append`、`update`），外部会看到变化。

```python
def f(a, lst):
    a = 100          # 重新绑定，不影响外部
    lst.append(1)    # 原地修改，外部可见

x, y = 1, []
f(x, y)
print(x, y)          # 1 [1]
```

## `*args`、`**kwargs`、`/` 和 `*` 分别是什么？

```python
def f(a, /, b, *, c, *args, d=1, **kwargs):
    ...
```

- `*args`：把多余的位置参数收成元组。
- `**kwargs`：把多余的关键字参数收成字典。
- `/` 前面的参数**只能按位置传**（positional-only）。
- `*` 后面的参数**只能按关键字传**（keyword-only）。
- 调用时 `*` / `**` 也可以用来**解包**：`f(*[1, 2], **{"c": 3})`。

## 装饰器的原理是什么？手写一个重试装饰器

装饰器本质是**高阶函数 + 闭包 + 语法糖**：

```python
@decorator
def foo(): ...

# 等价于
foo = decorator(foo)
```

- 一定要用 `functools.wraps(func)` 保留原函数的 `__name__`、`__doc__` 等元信息。
- 带参数的装饰器是**三层函数**：`make_decorator(param) -> decorator(func) -> wrapper`。
- 常见用途：日志、鉴权、缓存（`lru_cache`）、重试、耗时统计、限流。

```python
import time
import functools

def retry(times=3, delay=1, exceptions=(Exception,)):
    def decorator(func):
        @functools.wraps(func)
        def wrapper(*args, **kwargs):
            for i in range(times):
                try:
                    return func(*args, **kwargs)
                except exceptions as e:
                    if i == times - 1:
                        raise
                    time.sleep(delay)
        return wrapper
    return decorator

@retry(times=3, delay=0.5, exceptions=(TimeoutError,))
def call_api():
    ...
```

## 生成器、迭代器和可迭代对象有什么区别？

- **可迭代对象（Iterable）**：实现了 `__iter__`，如 `list`、`dict`、`str`、文件对象。
- **迭代器（Iterator）**：同时实现 `__iter__`（返回自己）和 `__next__`，取完后抛 `StopIteration`。
- **生成器（Generator）**：用 `yield` 的函数，写起来像函数，运行时返回生成器对象（自动拥有迭代器接口）。

```python
def fib(n):
    a, b = 0, 1
    for _ in range(n):
        yield a
        a, b = b, a + b

g = fib(5)
next(g)        # 0
list(g)        # [1, 1, 2, 3]
```

要点：

- 生成器**惰性求值**，不会一次性把数据放内存里，适合读大文件、流式处理、无限序列。
- 生成器**只能遍历一次**。
- `send(value)` 可以把值送回 `yield` 位置；`yield from iterable` 委托给子生成器；`close()` / `throw()` 用来关闭或注入异常。

## `with` 语句和上下文管理器的原理

`with` 会调用对象的两个方法：

1. `__enter__()`：进入时执行，返回值绑定给 `as` 后的变量。
2. `__exit__(exc_type, exc_val, exc_tb)`：退出时**一定执行**（无论正常结束还是异常）；返回 `True` 表示吞掉异常。

```python
class Timer:
    def __enter__(self):
        self.start = time.perf_counter()
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        print(f"耗时 {time.perf_counter() - self.start:.4f}s")

with Timer():
    do_something()
```

也可以用 `contextlib.contextmanager` 把生成器写成上下文管理器：

```python
from contextlib import contextmanager

@contextmanager
def timer():
    start = time.perf_counter()
    try:
        yield
    finally:
        print(f"耗时 {time.perf_counter() - start:.4f}s")
```

常见场景：文件、数据库连接 / 事务、锁、临时修改配置、请求追踪 `trace_id`。

## 常用的魔法方法有哪些？

| 方法 | 作用 |
| --- | --- |
| `__new__` / `__init__` | 创建对象 / 初始化对象 |
| `__str__` / `__repr__` | 面向用户的可读字符串 / 面向开发者的精确表示 |
| `__len__`、`__getitem__`、`__setitem__`、`__contains__` | 容器协议 |
| `__iter__` / `__next__` | 迭代协议 |
| `__enter__` / `__exit__` | 上下文管理 |
| `__call__` | 让实例像函数一样被调用 |
| `__eq__`、`__lt__`、`__hash__` | 比较与哈希（定义了 `__eq__` 默认会让 `__hash__` 变为 `None`） |
| `__getattr__` / `__getattribute__` / `__setattr__` | 属性访问钩子 |
| `__slots__` | 限制实例属性、省内存、略快 |
| `__get__` / `__set__` | 描述符（`property`、`classmethod` 的基础） |

## `__new__` 和 `__init__` 的区别？`__str__` 和 `__repr__` 呢？

- `__new__(cls, ...)`：**真正负责创建对象**，先于 `__init__` 执行，返回实例；如果返回的不是 `cls` 的实例，则不会调用 `__init__`。常用于单例、不可变类型子类化。
- `__init__(self, ...)`：对象已经创建好，负责**初始化属性**，返回 `None`。

```python
class Singleton:
    _instance = None

    def __new__(cls, *args, **kwargs):
        if cls._instance is None:
            cls._instance = super().__new__(cls)
        return cls._instance
```

- `__str__`：给用户看（`print`、`str()`、f-string）；没定义时会退化为 `__repr__`。
- `__repr__`：给开发者 / 调试用（交互式环境、`repr()`），理想情况下应能重建对象。
- `__del__`：对象被回收时调用，时机不可靠，不推荐在里面做资源释放（用 `with` / 显式 `close`）。

## 多继承时属性查找顺序是什么？（MRO）

- 多继承用 **C3 线性化算法** 算出 MRO（Method Resolution Order），可以用 `Cls.__mro__` 或 `Cls.mro()` 查看。
- `super()` 不是“找父类”，而是**按 MRO 找下一个类**，所以在菱形继承里能避免重复调用。

```python
class A: ...
class B(A): ...
class C(A): ...
class D(B, C): ...

D.__mro__  # (D, B, C, A, object)
```

- Python 3 所有类默认继承 `object`，是**新式类**。
- 鸭子类型：不关心类型，只关心有没有某个方法；需要“接口”约束时用 `abc.ABC` / `typing.Protocol`。

## 类变量、实例变量、`@classmethod`、`@staticmethod`、`@property`

- **类变量**：定义在类里、所有实例共享；通过实例赋值时会在实例上新建属性（不再共享）。
- **实例变量**：在 `__init__` 里绑定到 `self`，每个实例独立。
- **`@staticmethod`**：只是放在类命名空间里的普通函数，不接收 `self` / `cls`。
- **`@classmethod`**：第一个参数是 `cls`，可以访问类属性，常用于“备选构造器”（如 `from_dict` / `from_env`）。
- **`@property`**：把方法伪装成属性，可以做读取校验；配合 `@x.setter` / `@x.deleter`。

## 作用域规则：LEGB、闭包、`nonlocal`、`global`

- 查找顺序：**L**ocal → **E**nclosing（外层函数）→ **G**lobal → **B**uiltins。
- 函数内**只要给变量赋值**，该变量在整个函数作用域都是局部变量（`UnboundLocalError` 的由来）。
- 闭包：内部函数引用了外部函数的变量，外部函数即使返回了，变量仍然存活（保存在 `__closure__` cell 里）。
- 修改外层函数变量用 `nonlocal`；修改模块级变量用 `global`（尽量少用，改用参数 / 返回值）。

```python
def counter():
    n = 0
    def inc():
        nonlocal n
        n += 1
        return n
    return inc
```

## 引用计数、循环引用与垃圾回收

- **引用计数**：对象有一个计数，引用为 0 时立即释放（CPython 的主要机制）。
- **循环引用**（如两个对象互相引用）单靠引用计数释放不了，交给 **分代垃圾回收器**：分 0/1/2 三代，越老的代扫描越少；内部用标记-清除处理循环引用。
- 可以用 `gc.collect()` 手动触发；`weakref` 建立不增加引用计数的弱引用（缓存、观察者常用）；容器实现 `__slots__` 可省内存。
- 注意：大量创建 / 销毁对象、`__del__`、全局缓存不清理，都可能造成内存增长。

## GIL 是什么？为什么存在？对多线程有什么影响？

- **GIL（Global Interpreter Lock）** 是 CPython 的全局解释器锁：**同一时刻只有一个线程执行 Python 字节码**。
- 原因：CPython 的内存管理（引用计数）和大量 C 扩展不是线程安全的，用一把全局锁实现最简单、代价最低。
- 影响：
  - **CPU 密集型**任务，多线程无法利用多核，甚至比单线程慢（线程切换开销）；应使用 `multiprocessing` / `ProcessPoolExecutor`。
  - **IO 密集型**任务，线程在等待 IO 时会释放 GIL，多线程仍然有效；协程（`asyncio`）更轻量。
- 补充：GIL 是 CPython 的实现细节，不是 Python 语言规范；Python 3.13 起提供了自由线程构建（no-GIL，PEP 703，实验性）。
- GIL 下仍需要锁：`+=`、`list.append` 之类的操作并非原子，共享可变状态仍需 `threading.Lock`。

## 异常处理：`try/except/else/finally` 的执行顺序与常见坑

```python
try:
    do()
except ValueError as e:
    handle(e)
except (TypeError, KeyError):
    ...
else:
    # 没有异常时执行
    ...
finally:
    # 无论是否异常、是否 return 都执行
    ...
```

常见坑：

- 不要写裸 `except:`（会连 `KeyboardInterrupt`、`SystemExit` 一起吞掉），至少 `except Exception:`。
- `finally` 里的 `return` 会覆盖 `try` 里的 `return` 和未处理的异常。
- `except Exception as e` 里的 `e` 在块结束后会被删除（避免延长异常对象生命）。
- 用 `raise NewError(...) from e` 保留异常链。
- 风格：优先 **EAFP**（先做，出错再处理，`try/except`）而不是 LBYL（先检查再做，`if os.path.exists`）。
- 自定义异常继承 `Exception`，业务代码里分层次定义（如 `AppError` → `NotFoundError`）。

## 模块、包、导入机制与虚拟环境

- 一个 `.py` 文件就是一个模块；带 `__init__.py` 的目录是包（Python 3.3+ 还有命名空间包）。
- `if __name__ == "__main__":` 表示当前文件是被直接运行而不是被导入时，才执行入口逻辑。
- 导入时 Python 会按 `sys.path` 顺序查找（当前目录、`PYTHONPATH`、标准库、`site-packages`）。
- 相对导入 `from .module import x` 只能在包内使用；循环导入的常见解法是延迟导入、把公共逻辑抽出去。
- 依赖管理：
  - `python -m venv .venv` + `pip install -r requirements.txt`：最基础。
  - `uv`、`poetry`、`pdm`：基于 `pyproject.toml`，`uv.lock` / `poetry.lock` 锁定版本。
  - `uv sync` / `uv run` / `uv add` 是目前很主流的用法（Astral 出品，Rust 写的，速度快）。
- 常用内建模块：`os`、`sys`、`pathlib`、`json`、`re`、`time` / `datetime`、`collections`、`itertools`、`functools`、`dataclasses`、`typing`、`logging`、`asyncio`、`subprocess`、`threading`。

## 常用标准库与内置函数（速答）

- `collections`：`Counter`（计数）、`defaultdict`（带默认值的字典）、`deque`（双端队列，`O(1)` 头尾操作）、`OrderedDict`、`namedtuple`。
- `itertools`：`chain`、`islice`、`groupby`、`combinations`、`permutations`、`product`。
- `functools`：`lru_cache`、`partial`、`reduce`、`wraps`、`cmp_to_key`。
- 内置：`enumerate`、`zip`、`sorted(key=...)`、`map`、`filter`、`any` / `all`、`sum` / `min` / `max`、`isinstance`、`getattr` / `setattr`、`open`。
- `sorted` 返回新列表，`list.sort()` 原地排序并返回 `None`；多关键字排序用 `key=lambda x: (x.age, x.name)`。
- `dataclasses.dataclass`：快速定义数据类，自动生成 `__init__` / `__repr__` / `__eq__`。

## Python 类型注解与 `typing` 常用类型

```python
from typing import Callable, Generic, Literal, Protocol, TypedDict, TypeVar

T = TypeVar("T")

def first(items: list[T]) -> T | None: ...

def fetch(url: str, timeout: float = 5) -> dict[str, object]: ...

Mode = Literal["chat", "agent"]

class Message(TypedDict):
    role: str
    content: str

class Searchable(Protocol):
    def search(self, query: str) -> list[str]: ...
```

- **注解只是元信息，运行时默认不校验**（`from __future__ import annotations` 可延迟求值；Python 3.14 起默认延迟求值，PEP 649）。
- 需要运行时校验用 **Pydantic**（FastAPI 的请求体校验、配置管理都靠它）。
- 常用：`list[int]`、`dict[str, Any]`、`Optional[X]` / `X | None`、`Union`、`Callable[[int], str]`、`TypeVar`、`Generic`、`Literal`、`TypedDict`、`Protocol`、`overload`、`Final`、`ClassVar`。
- 注意 `list`、`dict` 等可变默认值同样不要直接作为默认参数。

## Python 常见代码陷阱（面试常问）

```python
# 1. 列表乘法的浅拷贝陷阱
a = [[0] * 3] * 2
a[0][0] = 1      # 两行都变了：[[1,0,0],[1,0,0]]
b = [[0] * 3 for _ in range(2)]   # ✅ 正确

# 2. 闭包延迟绑定
funcs = [lambda: i for i in range(3)]
[f() for f in funcs]            # [2, 2, 2]
funcs = [lambda i=i: i for i in range(3)]  # ✅ [0, 1, 2]

# 3. 浮点数精度
0.1 + 0.2 == 0.3                # False
import math
math.isclose(0.1 + 0.2, 0.3)    # True

# 4. 原地修改 vs 重新绑定
a = [1, 2]
b = a
b += [3]        # a、b 都变成 [1, 2, 3]
b = b + [4]     # 只有 b 变成新列表

# 5. 遍历时修改字典会报错
for k in d:
    del d[k]    # RuntimeError: dictionary changed size during iteration
# 改成遍历 list(d) 或 d.copy()

# 6. 单元素元组要带逗号
t = (1)     # int
t = (1,)    # tuple

# 7. round 是“银行家舍入”
round(2.5)   # 2
round(3.5)   # 4

# 8. 除零是异常，不是 Infinity
1 / 0        # ZeroDivisionError

# 9. 可变对象作为 dict 的 key
d = {[1]: 2}  # TypeError: unhashable type: 'list'

# 10. 默认参数、以及 `if x:` 的真值判断
# 空列表、空字典、空字符串、0、None 都是 falsy
```

其他速答：

- `str` 拼接用 `"".join(list)`，不要循环 `+=`；`list.insert(0, x)` 是 `O(n)`，用 `deque.appendleft`。
- `a == b` 对列表是逐个元素比较；`sorted` 是稳定排序（Timsort，`O(n log n)`）。
- `del a` 删除名字绑定；`a.clear()` 清空对象本身。
- 深浅拷贝、`is` / `==`、闭包延迟绑定是笔试题里最高频的三个坑。

## 手写题

### 1. 手写装饰器：计时 / 重试 / 缓存

```python
import functools, time

def timed(func):
    @functools.wraps(func)
    def wrapper(*args, **kwargs):
        start = time.perf_counter()
        try:
            return func(*args, **kwargs)
        finally:
            print(f"{func.__name__} 耗时 {time.perf_counter() - start:.4f}s")
    return wrapper

def memo(func):
    cache = {}
    @functools.wraps(func)
    def wrapper(*args):
        if args not in cache:
            cache[args] = func(*args)
        return cache[args]
    return wrapper
```

### 2. 手写单例

```python
# 方式一：模块级实例（Python 最常用）
# singleton.py
class _Config: ...
config = _Config()

# 方式二：__new__
class Singleton:
    _instance = None
    def __new__(cls, *args, **kwargs):
        if cls._instance is None:
            cls._instance = super().__new__(cls)
        return cls._instance

# 方式三：装饰器
def singleton(cls):
    instances = {}
    @functools.wraps(cls)
    def get_instance(*args, **kwargs):
        if cls not in instances:
            instances[cls] = cls(*args, **kwargs)
        return instances[cls]
    return get_instance
```

### 3. 手写 LRU 缓存（O(1)）

```python
from collections import OrderedDict

class LRUCache:
    def __init__(self, capacity: int):
        self.capacity = capacity
        self.data = OrderedDict()

    def get(self, key):
        if key not in self.data:
            return -1
        self.data.move_to_end(key)
        return self.data[key]

    def put(self, key, value):
        if key in self.data:
            self.data.move_to_end(key)
        self.data[key] = value
        if len(self.data) > self.capacity:
            self.data.popitem(last=False)
```

### 4. 生成器分块读取大文件

```python
def read_in_chunks(path, size=1024 * 1024):
    with open(path, "rb") as f:
        while chunk := f.read(size):
            yield chunk
```

### 5. 统计词频 / 扁平化 / 去重保序

```python
from collections import Counter

Counter(text.lower().split()).most_common(10)

def flatten(items):
    for item in items:
        if isinstance(item, (list, tuple)):
            yield from flatten(item)
        else:
            yield item

list(dict.fromkeys([3, 1, 2, 1, 3]))  # [3, 1, 2]，去重且保持顺序
```

### 6. 手写上下文管理器

```python
class DBTransaction:
    def __init__(self, conn):
        self.conn = conn

    def __enter__(self):
        self.conn.begin()
        return self.conn

    def __exit__(self, exc_type, exc_val, exc_tb):
        if exc_type is None:
            self.conn.commit()
        else:
            self.conn.rollback()
        return False   # 不吞异常
```

## Python 性能优化有哪些常见手段？

- 选对数据结构和算法（`set` / `dict` 查找 `O(1)`，避免嵌套循环）。
- 用生成器 / 惰性计算减少内存；大文件流式处理。
- 字符串拼接用 `join`；高频循环中把属性访问、全局查找提到循环外（局部变量更快）。
- 缓存：`functools.lru_cache`、`functools.cache`；减少重复计算。
- 并发：IO 密集用 `asyncio` / 线程池；CPU 密集用 `multiprocessing`（绕开 GIL）。
- 重量计算交给 C 扩展 / NumPy / 向量化；性能不够再考虑 Cython、Rust（orjson/pydantic-core 都是 Rust 实现）。
- 定位问题用 `cProfile`、`py-spy`、`timeit`、`tracemalloc`，不要凭感觉优化。