# PostgreSQL

> PostgreSQL 面试核心：与 MySQL 的区别、进程模型、MVCC 与 VACUUM、索引类型与 EXPLAIN、JSONB / 全文检索 / pg_trgm / pgvector、锁与并发、连接池、复制高可用、分区表与多租户（RLS）。

## PostgreSQL 是什么？有哪些特点？

- 开源的对象-关系型数据库（ORDBMS），以**标准 SQL 兼容性好、扩展性强、功能丰富、数据完整性约束严格**著称。
- 特点：
  - 支持事务 DDL（建表失败会完整回滚）、外键、检查约束、触发器、存储过程（PL/pgSQL）。
  - **丰富的数据类型**：JSONB、数组、`hstore`、范围类型、枚举、`uuid`、`numeric`、`timestamptz`、几何类型。
  - **多种索引**：B-tree、Hash、GIN、GiST、SP-GiST、BRIN。
  - **扩展生态**：`pg_trgm`（模糊匹配）、`pgvector`（向量检索）、`PostGIS`（地理）、`pg_stat_statements`（SQL 统计）、`TimescaleDB` 等。
  - 原生全文检索、分区表、逻辑复制、行级安全策略（RLS）。
- 常见用途：复杂业务系统、GIS、AI / RAG 知识库（`pgvector` + `pg_trgm`）、多租户 SaaS。

## PostgreSQL 和 MySQL 有什么区别？

| 维度 | PostgreSQL | MySQL（InnoDB） |
| --- | --- | --- |
| 进程模型 | 每个连接一个后端进程（fork） | 线程池 / 每连接一个线程 |
| 默认隔离级别 | Read Committed | Repeatable Read |
| MVCC 实现 | 行更新产生新版本（旧版本留在表里，靠 VACUUM 清理） | undo log 版本链 + ReadView |
| 索引类型 | B-tree、Hash、GIN、GiST、BRIN 等 | 主要 B+ 树（Memory 引擎有 Hash） |
| 聚簇索引 | 无（堆表 + 普通索引，索引存行指针） | 主键即聚簇索引，数据按主键组织 |
| JSON 支持 | `JSONB`（二进制、可索引）非常强 | JSON 类型（8.0 后较好，但功能弱于 PG） |
| 全文检索 | 原生 `tsvector` / `tsquery` | 需要 ngram 插件或外部 ES |
| DDL 事务 | 支持（可回滚） | 不支持（8.0 原子 DDL 只是部分） |
| 层级 | database → schema → table（一个库多个 schema） | database → table（库和用户耦合） |
| 自增 | `GENERATED AS IDENTITY` / `serial` / 序列 | `AUTO_INCREMENT` |
| 大小写 | 未加引号的标识符统一转小写 | 取决于 `lower_case_table_names` 配置 |
| 典型场景 | 复杂查询、GIS、RAG、强约束业务 | 互联网读多写少、生态成熟、运维人才多 |

> 一句话：**MySQL 简单、生态大、主从复制成熟；PostgreSQL 功能强、扩展多、SQL 能力强、适合复杂业务和 AI 场景。**

## PostgreSQL 的进程模型是怎样的？

- **Postmaster（主进程）**：监听连接，每来一个客户端连接就 `fork` 一个**后端进程（backend process）**。
- 所有后端进程通过**共享内存（shared buffers）**共享数据页，通过 LWLock 等机制协调。
- 后台辅助进程：
  - `checkpointer`：定期刷脏页、推进 WAL 检查点。
  - `background writer`：异步刷脏页。
  - `walwriter`：异步写 WAL。
  - `autovacuum launcher / workers`：自动清理死元组、更新统计信息。
  - `archiver`、`stats collector`（新版本是共享内存统计）等。
- 所以 PG 的 `max_connections` 不宜太大（每个连接占进程 + 内存），生产通常前面挂 **PgBouncer** 连接池。

## MVCC、事务隔离级别和 VACUUM 是怎么回事？

- MVCC 实现：每一行（元组）有隐藏字段 `xmin`（创建它的事务 id）、`xmax`（删除 / 更新它的事务 id）。**UPDATE 实际上是“插入一个新版本 + 把旧版本标记为已删除”**，旧版本留在堆表里，是否可见由事务快照判断。
- 隔离级别：
  - 默认 **Read Committed**：每条语句看到语句开始时已提交的数据；会出现不可重复读，但不会脏读。
  - **Repeatable Read**：整个事务看到同一个快照（即快照隔离），不会出现不可重复读和幻读；写冲突时可能报 `could not serialize access due to concurrent update`，需要重试。
  - **Serializable**：在快照隔离基础上用 SSI（可序列化快照隔离）检测冲突，可能出现序列化失败错误，需要应用层重试。
- **VACUUM**：清理被标记删除 / 更新后不再需要的旧版本，回收空间、防止事务 ID 回绕。
  - `autovacuum` 自动执行；大量更新 / 删除后表会**膨胀（bloat）**，需要 `VACUUM FULL`（会锁表）或 `pg_repack` 在线整理。
  - **长事务会阻塞 VACUUM**（旧事务还可能需要看老版本，`xmin horizon` 不能推进），导致表膨胀，所以生产要监控长事务。
  - `VACUUM` 不阻塞读写（`VACUUM FULL` 阻塞）；`VACUUM ANALYZE` 同时更新统计信息。

## PostgreSQL 有哪些索引类型？分别适合什么场景？

| 索引 | 适用 |
| --- | --- |
| **B-tree**（默认） | 等值、范围、排序、前缀匹配 `LIKE 'abc%'` |
| **Hash** | 只支持等值查询（很少用，B-tree 已足够） |
| **GIN** | 多值类型：数组、`jsonb`、全文检索 `tsvector`、`pg_trgm` 模糊匹配（倒排索引结构） |
| **GiST** | 几何 / 范围 / 全文检索、`pg_trgm`；更适合有序 / 距离类查询 |
| **SP-GiST** | 空间分区数据（如点、前缀树） |
| **BRIN** | 超大表、按物理顺序递增的列（如时间），块级索引，体积极小但精度低 |

- 进阶用法：
  - **部分索引**：`CREATE INDEX ... ON orders(user_id) WHERE status = 'pending';` 只索引部分行，体积小、命中快。
  - **表达式索引**：`CREATE INDEX ... ON users (lower(email));` 查询必须写同样的表达式才能命中。
  - **覆盖索引**：`CREATE INDEX ... ON t(a) INCLUDE (b);` 索引里带上额外列，避免回表。
  - **唯一索引 / 唯一约束**：`CREATE UNIQUE INDEX`，也是实现幂等的兜底。
- 建索引用 `CREATE INDEX CONCURRENTLY`（不锁写），但耗时久且不能放在事务里。

## EXPLAIN 怎么看？PostgreSQL 怎么优化 SQL？

```sql
EXPLAIN (ANALYZE, BUFFERS, VERBOSE)
SELECT u.id, u.name, o.amount
FROM users u
JOIN orders o ON o.user_id = u.id
WHERE u.status = 1 AND o.created_at >= now() - interval '7 days'
ORDER BY o.created_at DESC
LIMIT 20;
```

- 执行计划节点：`Seq Scan`（全表扫描）、`Index Scan`、`Index Only Scan`（覆盖索引，不回表，要求表被 vacuum 过）、`Bitmap Index Scan + Bitmap Heap Scan`（索引扫描大量行时用）、`Nested Loop` / `Hash Join` / `Merge Join`；`Sort`、`HashAggregate`。
- 关注：预估行数 vs 实际行数（差太多说明统计信息不准 → `ANALYZE`）、`Buffers: shared hit/read`（IO 情况）、慢在哪个节点、是否出现 `Sort` 溢出到磁盘（`external merge Disk` → 调 `work_mem`）。
- 优化手段：
  - 建合适的索引（联合索引、部分索引、表达式索引、覆盖索引 `INCLUDE`）。
  - `ANALYZE` 更新统计信息；`pg_stat_statements` 找最耗时的 SQL（按总耗时 / 平均耗时排序）。
  - 及时 `VACUUM`（`Index Only Scan` 依赖可见性地图）。
  - 大表分批操作；避免在 `WHERE` 里对列做函数运算（改表达式索引或改写条件）。
  - 控制连接数、用 PgBouncer；调 `work_mem`、`shared_buffers`。
  - 排查锁等待：`pg_stat_activity` 看 `state = 'active'`、`wait_event_type = 'Lock'`、`query_start`；`pg_locks` 看锁。
- 慢查询日志：`log_min_duration_statement = 500ms`、`auto_explain` 模块（自动记录慢 SQL 的执行计划）。

## JSONB 和 JSON 有什么区别？怎么用？

- `JSON`：存原始文本，保留空格和键顺序，每次查询都要重新解析，无法建索引。
- `JSONB`：存二进制格式，**去掉多余空格、键顺序不保留、去重**，插入稍慢但查询快，**支持 GIN 索引**。
- 操作符：`->`（取 JSON 对象字段，返回 jsonb）、`->>`（返回 text）、`#>` / `#>>`（按路径取）。
- 查询：

```sql
SELECT id, data->>'name' AS name
FROM users
WHERE data @> '{"role": "admin"}';          -- 包含判断

CREATE INDEX idx_users_data ON users USING gin (data jsonb_path_ops);
CREATE INDEX idx_users_data_name ON users ((data->>'name'));  -- 表达式索引
```

- 适用场景：半结构化 / 结构不固定的数据、扩展字段、第三方回传的原始 JSON；不要什么字段都塞 JSONB，高频查询、需要约束的字段还是建列 + 索引。

## `pg_trgm` 和全文检索怎么用？

- **`pg_trgm`**：基于三元组（trigram）的模糊匹配扩展，支持 `LIKE '%abc%'`、`ILIKE`、`similarity()`、`%` 操作符。

```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX idx_docs_title_trgm ON documents USING gin (title gin_trgm_ops);

SELECT title, similarity(title, '知识库') AS sim
FROM documents
WHERE title % '知识库'
ORDER BY sim DESC
LIMIT 10;
```

- **全文检索**：`tsvector`（文档向量）+ `tsquery`（查询）+ GIN 索引；`to_tsvector('simple', content) @@ to_tsquery('simple', 'postgres')`。
  - 中文需要分词扩展（`zhparser`、`pg_jieba`）或结合 `pg_trgm` / 外部 ES。
  - 适合关键词检索；语义检索用 `pgvector`，两者可以混合。

## pgvector 是什么？向量索引怎么选参数？

- `pgvector` 是 PostgreSQL 的向量检索扩展，`vector(n)` 类型存固定维度向量，适合直接在业务库里做 RAG 向量召回（不用额外部署向量数据库）。

```sql
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE kb_chunks (
    id bigserial PRIMARY KEY,
    doc_id bigint NOT NULL,
    tenant_id bigint NOT NULL,
    content text NOT NULL,
    embedding vector(1024) NOT NULL
);

-- HNSW 索引（余弦距离）
CREATE INDEX idx_chunks_embedding ON kb_chunks
USING hnsw (embedding vector_cosine_ops)
WITH (m = 16, ef_construction = 64);

-- 查询：<=> 余弦距离，<-> L2，<#> 负内积
SET hnsw.ef_search = 100;
SELECT id, content, embedding <=> $1 AS distance
FROM kb_chunks
WHERE tenant_id = $2
ORDER BY embedding <=> $1
LIMIT 5;
```

- **HNSW**：查询快、召回高、内存占用大；参数 `m`（每个节点连接数，默认 16）、`ef_construction`（建索引候选数，默认 64）、`ef_search`（查询候选数，默认 40，越大越准越慢）。
- **IVFFlat**：先聚类分桶，查询只扫最近 `probes` 个桶；`lists` 约 `行数 / 1000`；**建索引前要先有数据**；比 HNSW 省内存、召回略低。
- 限制：HNSW / IVFFlat 索引目前要求向量维度 ≤ 2000。
- 注意：
  - 距离算子和索引 opclass 要匹配（`vector_cosine_ops` ↔ `<=>`）；写入前做归一化可以让内积等价余弦。
  - `WHERE tenant_id = ?` 过滤 + HNSW 时，如果过滤性很强可能退化为顺序扫描，要结合 `EXPLAIN` 调 `ef_search` 或调整策略。
  - 业务表 + 向量放同一个库的好处：**一次 SQL 同时做元数据过滤和向量检索**，事务和一致性简单；数据量上千万后再考虑专用向量库。
  - 换 Embedding 模型 → 维度变化 → 需要新列 / 新表并重建索引。

## 锁、并发和“任务抢占”怎么写？

- 行锁：`SELECT * FROM tasks WHERE id = ? FOR UPDATE`（排他锁）、`FOR SHARE`（共享锁）；`NOWAIT`（拿不到直接报错）、`SKIP LOCKED`（跳过已锁定的行）——**做任务队列 / 抢占任务非常经典**：

```sql
UPDATE tasks
SET status = 'running', worker_id = $1, started_at = now()
WHERE id = (
    SELECT id FROM tasks
    WHERE status = 'pending'
    ORDER BY created_at
    LIMIT 1
    FOR UPDATE SKIP LOCKED
)
RETURNING *;
```

- **Advisory Lock（咨询锁）**：`pg_advisory_lock(key)` / `pg_try_advisory_lock(key)`，应用层的互斥锁（如“同一用户同一时刻只跑一个任务”）；连接断开自动释放。
- 表锁：`LOCK TABLE t IN ACCESS EXCLUSIVE MODE`（DDL 会自动申请）；`ALTER TABLE` 加列时某些操作会锁表，大表变更注意。
- 死锁：PG 自带死锁检测（`deadlock_timeout`），检测到后回滚其中一个事务并报错；应用层按固定顺序加锁、事务尽量短。
- 并发问题处理：唯一约束兜底幂等；`INSERT ... ON CONFLICT (key) DO NOTHING / DO UPDATE`（upsert）；`RETURNING` 直接拿到写入后的行。

## 连接数、连接池和生产参数

- 每个连接是一个进程，`max_connections` 默认 100，盲目调大会消耗大量内存。
- 应用侧连接池（SQLAlchemy `pool_size` / `max_overflow`）+ **PgBouncer**（事务模式 / 会话模式）；注意事务模式（transaction pooling）下服务端 prepared statement、会话级参数（`SET`、临时表、advisory lock）会失效——`asyncpg` 需要把 `statement_cache_size=0` 或使用 `NullPool` + PgBouncer，或者用 `psycopg` 的兼容模式。
- 常用参数：
  - `shared_buffers`：约物理内存 25%。
  - `work_mem`：单个排序 / 哈希操作可用内存（按连接 / 操作分配，别设太大）。
  - `maintenance_work_mem`：VACUUM / 建索引用。
  - `effective_cache_size`：估算可用缓存，影响执行计划。
  - `max_connections`、`wal_level`、`checkpoint_timeout`、`random_page_cost`（SSD 可调到 1.1）。
- 排查连接打满：`SELECT count(*) FROM pg_stat_activity GROUP BY state;`、看 `application_name`、`client_addr`、`query_start`。

## 高可用、备份与复制

- **物理复制（流复制 streaming replication）**：主库持续把 WAL 发给备库，备库回放；`synchronous_commit` 可设为 `on`（同步）/ `off` / `remote_apply`；支持只读备库分担读。
- **逻辑复制**：基于 `publication` / `subscription`，按表复制、可跨版本、可筛选行 / 列，适合数据同步。
- **高可用**：Patroni + etcd（自动选主）、repmgr、云托管 RDS；主备切换要防止脑裂。
- **备份**：`pg_dump` / `pg_dumpall`（逻辑备份，单库）、`pg_basebackup`（物理备份）、WAL 归档 + PITR（时间点恢复）。
- **复制延迟**：主库大事务、备库回放慢、网络；`pg_stat_replication` 看 `replay_lag`。
- 读写分离：写主读备，同样有“写后读”一致性问题（可设置 `application_name` 路由或强制读主）。

## 分区表和行级安全（RLS）

- **分区表**（声明式分区）：`PARTITION BY RANGE (created_at)` / `LIST` / `HASH`；查询带分区键时触发**分区裁剪**，只扫相关分区；大表归档用 `DETACH PARTITION`。
- **行级安全（RLS）**：

```sql
ALTER TABLE kb_chunks ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON kb_chunks
USING (tenant_id = current_setting('app.tenant_id')::bigint);

-- 每个请求在事务里设置租户
SET LOCAL app.tenant_id = '42';
```

- 配合连接池时要注意 `SET LOCAL` 必须在事务内，连接还回池前要清理；多租户 SaaS 有两种常见方案：**共享表 + tenant_id + RLS**，或者 **schema / 数据库按租户隔离**（隔离强、成本高）。

## PostgreSQL 常用数据类型和 SQL 速答

- 自增主键推荐 `GENERATED ALWAYS AS IDENTITY`（标准写法），`serial` 是旧的语法糖；`bigint` + 雪花 / UUIDv7 适合分布式。
- `text` 和 `varchar(n)` 在 PG 中性能相同（底层都是变长存储），`varchar(n)` 只是多了长度检查；PG 社区更推荐 `text` + `CHECK (length(x) <= n)`。
- 时间：**推荐 `timestamptz`**（带时区，存 UTC，按会话时区展示），避免 `timestamp`（不带时区）的坑。
- `numeric` 金额、`boolean` 布尔、`uuid`、`jsonb`、数组 `text[]`、范围类型 `int4range`。
- `RETURNING`：`INSERT ... RETURNING id` 直接拿新行；`ON CONFLICT` upsert。
- `COPY` 批量导入导出很快；`\copy` 是客户端命令。
- 大小写：未加引号的标识符会被转成小写，`"User"` 和 `user` 是两个不同的名字，尽量不要用双引号。
- 分页：`LIMIT` / `OFFSET` 深分页慢，用 `WHERE (created_at, id) < ($1, $2) ORDER BY created_at DESC, id DESC LIMIT 20`（keyset 分页）。
- `NULL` 排序：`ORDER BY x NULLS LAST`；`NULLS DISTINCT`（唯一索引里多个 NULL 不冲突）是默认行为。
- `DISTINCT ON (col)` 取每组第一行（等价于 MySQL 的分组取最新）。
- 常见报错：`too many connections`（连接池 / 调 max_connections / PgBouncer）、`canceling statement due to lock timeout`、`deadlock detected`、`could not serialize access`（可重复读 / 串行化的写冲突，捕获后重试）。

## 和 FastAPI / SQLAlchemy 集成时的考点

- 异步驱动：`postgresql+asyncpg://`；连接池 `pool_size`、`max_overflow`、`pool_pre_ping`。
- `asyncpg` 的 prepared statement 缓存与 PgBouncer 事务模式不兼容：需要 `statement_cache_size=0`（SQLAlchemy 用 `connect_args={"statement_cache_size": 0}` 或使用 `NullPool`）。
- JSONB 列：SQLAlchemy `from sqlalchemy.dialects.postgresql import JSONB, ARRAY`；向量：`pgvector.sqlalchemy.Vector(dim)` + `Vector` 类型。
- Alembic：PG 的 DDL 是事务性的，迁移脚本出错可以整体回滚；大表加索引要用 `CONCURRENTLY`（需在 Alembic 里设置 `transaction_per_migration` / autocommit block）。
- 多租户：请求依赖里设置 `app.tenant_id`（`SET LOCAL`），所有查询自动被 RLS 过滤。

## 面试速答

- **“PostgreSQL 为什么更新后表会越来越大？”** MVCC 用新版本 + 旧版本留在堆表里，删除 / 更新只是打标记，必须靠 VACUUM 回收；长事务会导致无法回收而膨胀。
- **“PG 的可重复读为什么不会幻读？”** 整个事务基于同一个快照（快照隔离）读取，新插入的行对它不可见；但有写写冲突时可能报序列化错误，需要重试。
- **“PG 和 MySQL 的 MVCC 最大区别？”** MySQL 旧版本在 undo log，回滚段随事务提交后可清理；PG 旧版本就在表里（堆表），靠 VACUUM 清理，所以 PG 有膨胀问题、需要 autovacuum。
- **“`Index Only Scan` 为什么有时候不走？”** 需要表的可见性地图（visibility map）表明这些页都是可见的，否则仍要回表；`VACUUM` 后才会标记。
- **“PG 怎么做模糊搜索？”** `pg_trgm` + GIN/GiST 索引（三元组），或者全文检索 `tsvector`（中文要分词扩展），或者外接 Elasticsearch。
- **“为什么 RAG 选 pgvector？”** 已有 PostgreSQL，向量和业务数据同库，SQL 过滤 / 事务 / 备份一致，HNSW 性能足够；规模再大再换专用向量库。