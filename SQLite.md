# SQLite

> SQLite 面试核心：嵌入式无服务器架构、单文件存储与 B 树结构、动态类型与类型亲和性、rowid / WITHOUT ROWID、事务与锁（rollback journal / WAL）、并发写限制与 busy_timeout、PRAGMA 调优、Python sqlite3 用法、适用与不适用场景。

## SQLite 是什么？和 MySQL / PostgreSQL 有什么区别？

- **Embedded（嵌入式）数据库**：一个 C 语言库直接链接进应用进程，**没有独立服务进程、没有网络协议、零配置**，数据库就是磁盘上的一个文件（加临时 journal / WAL 文件）。
- 特点：
  - 事务完整支持 **ACID**（甚至默认串行化隔离级别）；
  - 单文件、跨平台（大端小端、32/64 位可互通）；
  - 公有领域开源，代码量小（约十几万行）、测试覆盖极高；
  - 支持标准 SQL 的大部分，扩展：FTS5 全文检索、JSON 函数、R-Tree、窗口函数、CTE。
- 和 MySQL / PostgreSQL 的核心区别：

| 维度 | SQLite | MySQL / PostgreSQL |
| --- | --- | --- |
| 架构 | 库，进程内调用 | 客户端 / 服务器，走网络协议 |
| 部署 | 一个文件，零运维 | 独立服务，要部署、账号权限、备份 |
| 并发写 | **同一时刻只允许一个写事务**（库级写锁） | 行级锁，多连接并发写 |
| 数据类型 | 动态类型 + 类型亲和性 | 强类型校验 |
| 用户 / 权限 | 无（靠文件系统权限） | 完整账号权限体系 |
| 适用 | 移动端、桌面、边缘、嵌入式、测试、小站点、只读数据 | 多用户、高并发写入、服务端应用 |

## SQLite 适合什么场景？什么场景不适合？

- **适合**：手机 App（iOS / Android 系统自带）、桌面应用（浏览器、微信、Skype 都用）、IoT / 嵌入式设备、本地开发与单元测试（内存库 `:memory:`）、小流量网站、单机工具、只读数据分发（如离线词典、GeoIP 库）、Agent / 本地应用的状态与记忆存储。
- **不适合**：
  - **高并发写入**（所有写入串行化，写锁是库级）；
  - 多台服务器共享同一个数据库文件（网络文件系统像 NFS 的锁不可靠，容易损坏）；
  - 海量数据 + 复杂分析（OLTP 场景，总量一般控制在 TB 级以内，单库几十 GB 比较常见，实际官方支持到 281TB 但性能另说）；
  - 需要细粒度用户权限、存储过程、复杂 ALTER TABLE 的业务系统。
- 判断口诀：**“数据跟着一个进程走”用 SQLite，“数据被多个客户端并发访问”用 MySQL / PostgreSQL。**

## SQLite 的存储结构是怎样的？

- 一个数据库文件被划分成固定大小的**页（page）**，默认 **4096 字节**（`PRAGMA page_size`）。
- 页类型：
  - **sqlite_schema**（原 `sqlite_master`）：存所有表、索引、视图、触发器的定义；
  - **表 B 树**：每个表一棵 B+ 树，叶子页存记录；
  - **索引 B 树**：每个索引一棵 B 树；
  - **overflow 页**：一条记录超过页大小放不下时溢出到后续页；
  - **freelist 页**：删除数据后留下的空闲页，`VACUUM` 可回收。
- 查询过程：从根页（page 1 之后的 schema）→ 内部页二分查找 → 叶子页定位 rowid → 通过 rowid 找记录；没有索引就是全表扫叶子页。
- **rowid**：每张普通表都有隐藏的 64 位自增 rowid；`INTEGER PRIMARY KEY` 列就是 rowid 的别名（所以它最快，没有额外索引）。`AUTOINCREMENT` 会保证 rowid 单调不复用，代价是多维护一张 `sqlite_sequence` 表——一般不需要。
- **WITHOUT ROWID 表**：把主键直接作为 B 树 key（类似 InnoDB 聚簇索引），适合小行、主键查询为主的表，可以省掉 rowid 索引和一层查找。

## SQLite 为什么是“动态类型”？类型亲和性是什么？

- SQLite 没有严格的列类型，只有 **5 种存储类**：`NULL`、`INTEGER`、`REAL`、`TEXT`、`BLOB`。
- 建表时写的类型只是**类型亲和性（type affinity）**：
  - `INTEGER`：字符串 `"123"` 插入会自动转成整数；
  - `TEXT`：数字插入会转成文本；
  - `BLOB` / 无类型：不转换；
  - `REAL`：转浮点；
  - `NUMERIC`：尽量转数字（日期时间常用）。
- 设计原因：动态类型兼容性和灵活性，代价是可能存进“不像这个类型”的值 → 需要严格约束时用 `CHECK` 约束、`STRICT` 表（3.37+）。
- 和 MySQL 的区别：MySQL 会严格校验类型（或截断 / 报错），SQLite 优先尝试转换。

## SQLite 的事务和并发控制是怎么实现的？

- **写锁是库级**：同一时刻整个数据库只允许一个写事务，多个读可以并发。
- **回滚日志模式（Rollback Journal，默认）**：
  - 写之前把原页备份到 `-journal` 文件 → 修改数据库 → 提交时删除 journal；崩溃后重启用 journal 回滚 → 保证原子性；
  - 写事务期间阻塞其他读（用 `PRAGMA journal_mode` 改）；
- **WAL 模式（Write-Ahead Logging，推荐）**：
  - 写操作先追加到 `-wal` 文件，读操作读主库 + WAL，**读写互不阻塞**，写也不阻塞读 → 并发读性能明显更好；
  - 写仍然是串行的；WAL 文件定期 **checkpoint** 回主库（可配置 `wal_autocheckpoint`）；
  - 要求文件系统支持共享内存映射，**网络文件系统上不支持**；
  - 多进程并发读没问题，多进程写还是要靠 `busy_timeout` 排队。
- 隔离级别：SQLite 是 **SERIALIZABLE**（可序列化），WAL 下读看到的是事务开始时的快照。
- 文件锁状态（rollback 模式）：`SHARED`（读）→ `RESERVED`（准备写）→ `PENDING` → `EXCLUSIVE`（独占写）。
- **常见报错 `database is locked`**：
  - 原因：写事务没及时提交、长事务占着写锁、多个进程同时写；
  - 解决：`PRAGMA busy_timeout = 5000`（等待超时而不是立即报错）、缩短事务、写操作放一起、写事务用 `BEGIN IMMEDIATE` 提前拿写锁避免升级冲突、开启 WAL。
- 事务控制：`BEGIN`（DEFERRED 默认，访问时才加锁）/ `BEGIN IMMEDIATE`（开始时就拿写锁）/ `BEGIN EXCLUSIVE`；`SAVEPOINT` 支持嵌套回滚。

## 常用的 PRAGMA 有哪些？

| PRAGMA | 作用 | 建议值 |
| --- | --- | --- |
| `journal_mode` | 日志模式 | `WAL`（大多数场景） |
| `synchronous` | 刷盘策略 | WAL 下 `NORMAL`（性能好，崩溃最多丢最近事务），强一致用 `FULL` |
| `foreign_keys` | 是否启用外键约束 | **默认是 OFF，每个连接都要 `PRAGMA foreign_keys = ON`** |
| `busy_timeout` | 等锁超时毫秒 | `5000` 左右 |
| `cache_size` | 页缓存大小 | 按内存调，负值表示 KB |
| `mmap_size` | 内存映射读 | 适当开启提升读性能 |
| `page_size` | 页大小 | 默认 4096，一般别改 |
| `auto_vacuum` | 自动回收空间 | `INCREMENTAL` 或 `FULL`，默认关闭 |
| `optimize` | 更新查询优化器统计信息 | 定期 `PRAGMA optimize` |
| `integrity_check` | 完整性检查 | 运维 / 怀疑损坏时用 |

## 索引和 SQL 使用有哪些注意点？

- 索引就是 B 树；`EXPLAIN QUERY PLAN` 看执行计划（是否用索引、是否全表扫）。
- 建索引原则和 MySQL 类似：高频查询条件 / 排序 / 连接列建索引，避免过多索引影响写入。
- **SQLite 特色索引**：
  - **部分索引**：`CREATE INDEX idx ON orders(user_id) WHERE status = 'pending'`（只索引活跃数据）；
  - **表达式索引**：`CREATE INDEX idx ON users(lower(email))`；
  - **覆盖索引**：查询列都在索引里，不用回表。
- 统计信息：`ANALYZE` 生成 `sqlite_stat1`，帮助优化器选索引；`PRAGMA optimize` 会自动判断何时分析。
- 常见不生效场景：`LIKE '%xx'` 前缀通配、对列做函数运算（除非表达式索引）、`OR` 跨列、隐式类型转换不匹配。
- SQL 能力：CTE / 递归 CTE、窗口函数、UPSERT（`ON CONFLICT DO UPDATE`）、`RETURNING`（3.35+）、`RIGHT JOIN / FULL OUTER JOIN`（3.39+ 才支持，老版本只有 LEFT JOIN）。
- 不支持的：存储过程（只能用触发器 + 应用层自定义函数 `create_function`）、完整 ALTER TABLE（只支持 RENAME / ADD COLUMN / DROP COLUMN，改类型要重建表）、权限管理。
- 扩展模块：**FTS5** 全文检索（虚拟表 + `MATCH` 语法，适合本地搜索）、JSON 函数（`json_extract` 等）、R-Tree 空间索引。

## SQLite 的性能优化有哪些？

- **批量写入一定包在事务里**：SQLite 默认每条 SQL 自动提交（每次 fsync），逐条插入慢几个数量级；用 `BEGIN` ... `COMMIT` + `executemany` 批量。
- 开启 **WAL** + `synchronous=NORMAL`，读写性能提升明显。
- 用**预处理语句**（参数化占位符），Python 的 `sqlite3` 会自动缓存执行计划。
- 合理建索引，`EXPLAIN QUERY PLAN` 验证；定期 `PRAGMA optimize` / `ANALYZE`。
- 避免大事务长时间持锁；写多读少场景把写合并批量执行；读多写少场景加缓存或多进程读。
- 大表删除 / 更新后 `VACUUM` 或开启 `auto_vacuum` 回收空间（`VACUUM` 会重建文件，需要两倍空闲空间，且会阻塞）。
- `PRAGMA cache_size` 调大页缓存；热数据小表尽量全放缓存。
- 数据库连接复用：每次打开连接有开销，长连接 / 连接池；但多线程共享一个连接要 `check_same_thread=False` + 自己加锁，通常每个线程一个连接更安全。

## Python 里怎么用 sqlite3？

```python
import sqlite3

conn = sqlite3.connect("app.db", timeout=5.0)   # timeout 即 busy_timeout 秒数
conn.row_factory = sqlite3.Row                   # 按列名访问
conn.execute("PRAGMA journal_mode=WAL")
conn.execute("PRAGMA foreign_keys=ON")           # 每个连接都要设

with conn:                                        # 自动 commit / 异常 rollback
    conn.execute("CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT NOT NULL)")
    conn.executemany("INSERT INTO users(name) VALUES (?)", [("a",), ("b",)])  # 参数化防注入

cur = conn.execute("SELECT id, name FROM users WHERE name = ?", ("a",))
print([dict(r) for r in cur.fetchall()])
```

- **永远用 `?` 占位符参数化**，不要拼字符串（SQL 注入）。
- `with conn:` 只管事务提交，不关闭连接；要关闭用 `contextlib.closing` 或 `with sqlite3.connect(...) as conn` 配合显式 `close()`。
- `detect_types=sqlite3.PARSE_DECLTYPES` 可做类型转换，但日期存成 ISO 字符串 / 时间戳更简单直接。
- `:memory:` 内存数据库适合测试；`file:memdb?mode=memory&cache=shared` 共享内存库。
- 线程：Python 3.11+ `sqlite3.threadsafety == 3`（serialized），连接默认 `check_same_thread=True`，跨线程需关闭检查并加锁或每线程独立连接。
- 异步场景（FastAPI / asyncio）：`sqlite3` 是阻塞库，用 `asyncio.to_thread` 或 `aiosqlite`；SQLAlchemy 同样支持 `sqlite:///app.db`。

## 备份、迁移和运维怎么做？

- **备份**：官方 `sqlite3` 命令行 `.backup` 或 Python `conn.backup(target)`（在线备份 API，不阻塞读写）；直接复制文件要在停写并完成 checkpoint 后进行，否则可能拿到不一致快照。
- **迁移**：表结构变更（改列类型 / 加约束）用“建新表 → 拷数据 → 删旧表 → 重命名”的 12 步官方流程；应用层迁移工具用 Alembic / Django migrations 等。
- **损坏恢复**：`.dump` 导出、`PRAGMA integrity_check`、`.recover`。
- 多进程写冲突监控：捕获 `OperationalError: database is locked`，配合 `busy_timeout` 和重试。
- 常见运维坑：忘记每个连接设 `foreign_keys=ON`；忘了 WAL 文件（`-wal`、`-shm`）不能单独拷主库；长事务导致 WAL 不 checkpoint 一直膨胀。

## 面试速答

- **“SQLite 为什么不适合高并发写？”** 没有独立服务端，写锁是数据库文件级别的串行化；WAL 下读写可以并发，但写仍然只有一个，靠 `busy_timeout` 排队。
- **“WAL 模式有什么好处？”** 写先追加 WAL，读读 WAL + 主库，读写互不阻塞，并发读性能高；代价是多两个文件、需要 checkpoint、网络文件系统不支持。
- **“SQLite 外键默认生效吗？”** 不生效，默认 `foreign_keys=OFF`，每个连接必须 `PRAGMA foreign_keys=ON`。
- **“为什么动态类型？”** 只有 5 种存储类 + 类型亲和性，写入时尽量转换而不是强制拒绝；要严格用 `STRICT` 表 / `CHECK`。
- **“批量插入为什么慢？怎么优化？”** 默认每条自动提交；用事务包起来 + `executemany` + WAL + `synchronous=NORMAL`。
- **“SQLite 能当生产数据库吗？”** 单机、读多写少、嵌入式 / 桌面 / 边缘 / 小站完全够用；多机多用户高并发写换 PostgreSQL / MySQL。
