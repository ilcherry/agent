# MySQL

> MySQL 面试核心：InnoDB 架构、B+ 树索引、事务与 MVCC、锁、redo / undo / binlog 日志、主从复制、SQL 优化与 EXPLAIN、分库分表。

## MySQL 的整体架构是怎样的？

MySQL 分为两层：

- **Server 层**（所有存储引擎共用）：连接器（认证、权限、连接管理）、查询缓存（8.0 已移除）、分析器（词法 / 语法分析）、优化器（选择索引、生成执行计划）、执行器（调用存储引擎接口）。
- **存储引擎层**：负责数据的存储和读取，插件式设计。InnoDB 是 5.5 之后的默认引擎（支持事务、行锁、崩溃恢复），另有 MyISAM、Memory 等。

一条 SQL 的执行流程：连接 → 分析器 → 优化器 → 执行器 → 引擎（InnoDB）→ 返回结果。

## InnoDB 和 MyISAM 有什么区别？

| | InnoDB | MyISAM |
| --- | --- | --- |
| 事务 | 支持（ACID） | 不支持 |
| 锁粒度 | 行锁（默认）+ 表锁 | 只有表锁 |
| 崩溃恢复 | 有 redo log，crash-safe | 不支持 |
| 外键 | 支持 | 不支持 |
| 索引结构 | 聚簇索引（叶子存整行） | 非聚簇索引（叶子存行地址） |
| 并发性能 | 高（读写并发好） | 读快写差 |
| 适用 | 绝大多数业务场景（默认） | 只读历史表（旧场景） |

## 为什么 MySQL 索引用 B+ 树？为什么不用 B 树、哈希或二叉树？

- **B+ 树特点**：非叶子节点只存 key + 指针（不存数据），叶子节点存数据并用**双向链表**相连。
  - 相比 B 树：同样的磁盘页能存更多 key，树更矮（3 ~ 4 层就能存千万级数据），磁盘 IO 更少；范围查询直接扫叶子链表。
  - 相比哈希：支持范围查询、排序、最左前缀；哈希只适合等值查询且有冲突。
  - 相比二叉树 / 红黑树：树高太高，每次查找的磁盘 IO 太多。
- 快速估算：InnoDB 页 16KB，bigint 主键约 8 字节 + 指针 6 字节 ≈ 14 字节/项 → 一个非叶子页能放 ~1170 个指针；三层 B+ 树约 1170 × 1170 ≈ 137 万行（叶子层再乘每页行数，实际可存上千万行）。
- 一次读取一个页（16KB）到内存，查找时每个树层最多一次磁盘 IO，根节点常驻内存。

## 聚簇索引、二级索引、回表、覆盖索引是什么？

- **聚簇索引（主键索引）**：InnoDB 表数据本身就是按主键顺序组织在 B+ 树的叶子节点里，**叶子节点存整行数据**。一张表只能有一个聚簇索引（主键，没有主键会用第一个非空唯一索引，再没有就生成隐藏的 `rowid`）。
- **二级索引（辅助索引）**：叶子节点存的是**主键值**，不是整行。
- **回表**：通过二级索引查到主键后，再回到聚簇索引查整行数据，相当于多查一棵树。查询的列越少、只用索引就能返回，就越快。
- **覆盖索引**：查询需要的列都在二级索引里，不需要回表（`EXPLAIN` 的 `Extra` 显示 `Using index`）。
- 例：`SELECT id, name FROM user WHERE name = 'a'`，如果索引是 `(name)`，要拿 `id` 可以（主键也在二级索引里）；如果还要 `age`，就得回表。

## 联合索引和“最左前缀原则”是什么？

- 联合索引 `(a, b, c)` 按 a、b、c 的顺序排序：先按 a 排，a 相同按 b 排，b 也相同按 c 排。
- **最左前缀原则**：只有从最左列开始连续匹配，才能用到索引：
  - `WHERE a = 1` ✅；`a = 1 AND b = 2` ✅；`a = 1 AND b = 2 AND c = 3` ✅
  - `WHERE b = 2` ❌（跳过了 a）；`WHERE a = 1 AND c = 3` → 只用到 a（c 不能用于索引排序，5.6+ 有索引下推可以过滤）
  - 范围查询会中断后面的列：`WHERE a = 1 AND b > 2 AND c = 3` → a、b 用到索引，c 不能用于定位。
- **索引下推（ICP）**：把 `WHERE` 中索引列能判断的条件下推到存储引擎层，减少回表次数（`Extra: Using index condition`）。
- 建联合索引的列顺序：等值查询列在前、区分度高的列在前、范围查询 / 排序的列放后面。
- 覆盖索引：查询列都包含在联合索引里，可以避免回表。

## 哪些情况会导致索引失效？

- 对索引列做函数计算 / 表达式：`WHERE YEAR(created_at) = 2025`、`WHERE id + 1 = 10`。
- 隐式类型转换：字符串列传数字：`WHERE phone = 13800000000`（列是 varchar 时），或数字列传字符串。字符集 / 排序规则不一致的 JOIN 也一样。
- `LIKE` 以通配符开头：`LIKE '%abc'`（`LIKE 'abc%'` 可以走索引）。
- `OR` 连接的条件中有一个列没索引（整体退化为全表扫描；都有索引时可走 index merge）。
- `!=`、`<>`、`NOT IN`、`NOT LIKE`（优化器认为全表扫描更划算时不用索引）。
- 联合索引不满足最左前缀；范围查询后的列。
- 区分度太低（如性别、状态），优化器可能不走索引。
- 对 `NULL` 的判断（`IS NULL` / `IS NOT NULL`）有时不走索引，看数据分布。
- 统计信息不准确 / 数据量太小导致优化器选错索引 → `ANALYZE TABLE` 更新统计信息，或用 `FORCE INDEX` 验证。

## 事务的 ACID 和隔离级别是什么？脏读、不可重复读、幻读分别是什么？

- **ACID**：原子性（Atomicity，undo log 回滚）、一致性（Consistency）、隔离性（Isolation，MVCC + 锁）、持久性（Durability，redo log + WAL）。
- 隔离级别：

| 隔离级别 | 脏读 | 不可重复读 | 幻读 |
| --- | --- | --- | --- |
| 读未提交 READ UNCOMMITTED | 可能 | 可能 | 可能 |
| 读已提交 READ COMMITTED | 不会 | 可能 | 可能 |
| **可重复读 REPEATABLE READ（MySQL 默认）** | 不会 | 不会 | InnoDB 下基本不会（快照读靠 MVCC，当前读靠间隙锁） |
| 串行化 SERIALIZABLE | 不会 | 不会 | 不会 |

- **脏读**：读到别的事务未提交的数据。
- **不可重复读**：同一事务内两次读同一行，结果不一样（别的事务改了并提交了）。
- **幻读**：同一事务内按同一条件查询，第二次多出了“幻影行”（别的事务插入并提交了）。

## MVCC 是怎么实现的？

- 目的：让**读不加锁**，读写并发互不阻塞（快照读）。
- 三要素：
  1. **隐藏字段**：每行有 `DB_TRX_ID`（最近修改它的的事务 id）、`DB_ROLL_PTR`（指向 undo log 的指针）、可选 `DB_ROW_ID`。
  2. **undo log 版本链**：每次更新都会记录旧版本到 undo log，通过回滚指针把一行的多个历史版本串成链表。
  3. **ReadView（读视图）**：记录创建时的活跃事务 id 列表 `m_ids`、最小活跃事务 id `min_trx_id`、下一个将分配的事务 id `max_trx_id`、当前事务 id `creator_trx_id`。
- 读取时沿着版本链找“对当前 ReadView 可见”的版本：版本的事务 id 小于 `min_trx_id` 或已提交 → 可见；大于等于 `max_trx_id` 或还在 `m_ids` 里 → 不可见，继续找上一版本。
- **RC 与 RR 的区别**：RC 每次 SELECT 都生成新的 ReadView（所以能读到别的事务已提交的新数据）；RR 只在事务第一次 SELECT 时生成 ReadView，之后复用（所以可重复读）。
- **当前读**（`SELECT ... FOR UPDATE`、`LOCK IN SHARE MODE`、`UPDATE`、`DELETE`）读的是最新版本，要加锁来保证不出现“读到旧数据后再修改”的问题。

## 锁有哪些？间隙锁是什么？死锁怎么处理？

- 按粒度：全局锁（`FLUSH TABLES WITH READ LOCK`，全库备份、主从配置）、表锁（`LOCK TABLES`、元数据锁 MDL）、行锁（InnoDB）。
- InnoDB 行锁的三种形态：
  - **记录锁（Record Lock）**：锁住一条索引记录（等值命中唯一索引）。
  - **间隙锁（Gap Lock）**：锁住索引记录的“间隙”，阻止别的数据插入，用来在 RR 下防止幻读；间隙锁之间不冲突。
  - **临键锁（Next-Key Lock）** = 记录锁 + 间隙锁，锁住左开右闭的区间，是默认加锁单位。
- 其它：共享锁（S）/ 排他锁（X）、意向锁（IS / IX，表级，用来快速判断表里有没有行锁）、自增锁（AUTO-INC）。
- 什么时候会锁很多行？**查询条件没走索引**时，会扫描全表并给扫描到的记录都加锁（近似锁表）；所以要保证更新 / 删除的 `WHERE` 条件用上索引。
- **乐观锁 vs 悲观锁**：悲观锁是 `SELECT ... FOR UPDATE` 先锁定；乐观锁是版本号 / CAS：`UPDATE t SET version = version + 1 WHERE id = ? AND version = ?`。
- **死锁**：两个事务互相持有对方需要的锁并相互等待。InnoDB 有死锁检测，会回滚代价较小的事务；排查 `SHOW ENGINE INNODB STATUS;`。预防：按固定顺序加锁、事务尽量短小、用索引减少锁的范围、避免一个事务里更新多张表的顺序不一致。

## redo log、undo log、binlog 分别是什么？

| | redo log | undo log | binlog |
| --- | --- | --- | --- |
| 层级 | InnoDB 引擎层 | InnoDB 引擎层 | Server 层 |
| 类型 | 物理日志（记录某页做了什么修改） | 逻辑日志（记录反向操作） | 逻辑日志（记录 SQL 或行变更） |
| 作用 | 崩溃恢复（crash-safe）、WAL | 事务回滚 + MVCC 版本链 | 主从复制 + 数据恢复 |
| 写入 | 循环写（固定大小，写满覆盖） | — | 追加写，不覆盖 |
| 是否持久 | 是（配合 `innodb_flush_log_at_trx_commit`） | 是 | 是（`sync_binlog`） |

- **WAL（Write-Ahead Logging）**：修改数据页之前先写 redo log，日志顺序写很快，数据页可以异步刷盘；崩溃后用 redo log 重做已提交的事务。
- **两阶段提交**：更新时先写 redo log（prepare）→ 写 binlog → redo log 标记 commit。保证 redo log 和 binlog 内容一致，主库和从库的数据一致。
- 关键参数：`innodb_flush_log_at_trx_commit = 1`（每次提交都刷盘，最安全）和 `sync_binlog = 1`（每次提交都刷 binlog）——“双 1” 配置。
- **binlog 格式**：`STATEMENT`（记 SQL，省空间但可能不一致，如 `NOW()`、`UUID()`）、`ROW`（记行变更，主流，最安全，日志大）、`MIXED`（混合）。

## 主从复制的原理是什么？主从延迟怎么解决？

- 流程：
  1. 主库把变更写入 **binlog**。
  2. 从库的 **IO 线程**连接主库，主库的 **dump 线程**把 binlog 发给从库，从库写入 **relay log**。
  3. 从库的 **SQL 线程**（多线程复制时是多个 worker）读取 relay log 并回放。
- 默认是**异步复制**；半同步复制（semi-sync）要求至少一个从库确认收到 binlog 再返回成功；组复制（MGR）是更高可用方案。
- **主从延迟的原因**：大事务（一次更新几百万行）、从库压力大（大查询 / 无索引查询）、单线程回放、网络延迟、DDL。
- 解决 / 缓解：
  - 开启**并行复制**（MySQL 8.0 基于写集的并行回放，`replica_parallel_workers`）。
  - 大事务拆分（分批更新、删除）。
  - 从库加索引避免慢查询影响回放；独立从库做分析查询。
  - **读写分离的“写后读”一致性**：写完后短时间内的读强制走主库（例如按用户 / 时间窗口路由），或者前端等待 / 重试；对一致性要求高的查询直接走主库。
- **读写分离**：一主多从，写主读从；用 ShardingSphere / ProxySQL / 中间件或应用层路由；主库挂了需要主从切换（MHA / MGR / 云数据库高可用）。

## EXPLAIN 怎么看？SQL 优化有哪些常见手段？

```sql
EXPLAIN ANALYZE
SELECT u.id, u.name, o.amount
FROM users u
JOIN orders o ON o.user_id = u.id
WHERE u.status = 1 AND o.created_at >= '2025-01-01'
ORDER BY o.created_at DESC
LIMIT 20;
```

- 重点字段：
  - `type`：`system > const > eq_ref > ref > range > index > ALL`，至少要到 `range`，`ALL` 是全表扫描。
  - `key`：实际用到的索引；`possible_keys`：候选索引。
  - `rows`：预估扫描行数；`filtered`：过滤后剩余比例。
  - `Extra`：`Using index`（覆盖索引）、`Using index condition`（索引下推）、`Using where`、`Using filesort`（额外排序，没走索引排序）、`Using temporary`（用了临时表，常见于 GROUP BY / DISTINCT 没走索引）、`Using join buffer`。
- **慢查询定位**：开启慢查询日志（`slow_query_log = ON`、`long_query_time`），用 `mysqldumpslow` / `pt-query-digest` 分析；`SHOW PROCESSLIST` 看正在执行的 SQL；`performance_schema` 分析等待事件。
- 优化手段：
  - 加合适的索引（联合索引、覆盖索引、遵循最左前缀）；避免索引失效的写法。
  - 只查需要的列，避免 `SELECT *`；用 `LIMIT` 限制返回行数。
  - **深分页优化**：`SELECT * FROM t ORDER BY id LIMIT 100000, 10` 会扫描并丢弃前 10 万行 → 改成游标分页 `WHERE id > 上次最大id ORDER BY id LIMIT 10`，或者先查主键再回表 `JOIN (SELECT id FROM t ORDER BY id LIMIT 100000, 10) x USING(id)`。
  - `JOIN` 时用小表驱动大表（被驱动表的连接列必须有索引）；**N+1 查询**改成批量 `IN` 查询或 JOIN。
  - 用 `EXISTS` 替代 `IN`（子查询大表时）；`COUNT(*)` 让 InnoDB 选择最小的二级索引统计。
  - 避免大事务：批量操作拆分、少在事务里做远程调用。
  - 排序分组走索引（`ORDER BY` 的列和索引顺序一致、方向一致）。
  - 数据量实在大 → 归档、分区表、分库分表、加缓存。

## 为什么推荐用自增主键？UUID 做主键有什么问题？

- InnoDB 按主键顺序存放数据；自增主键新数据总是追加到 B+ 树最右边，**页分裂少、写入快、空间利用率高**。
- UUID / 随机字符串做主键：新记录会插到中间，导致**页分裂、碎片、写入慢**，索引也更大（16 字节 vs bigint 8 字节，还经常是字符串 36 字节）。
- 如果必须用 UUID，考虑**有序 UUID（如 UUIDv7、雪花 ID）**，或者用自增 bigint 做主键 + 业务唯一索引存 uuid。
- 主键也不宜过大：主键值会出现在所有二级索引的叶子节点里。

## 常用数据类型怎么选？

- **整型**：`TINYINT` / `INT` / `BIGINT`；主键、外键用 `BIGINT UNSIGNED`（考虑自增空间）。
- **字符串**：定长用 `CHAR`（如 MD5、手机号可选）；变长用 `VARCHAR`，长度按实际需要，不要全写 `VARCHAR(255)`；长文本用 `TEXT`（不适合建普通索引，大字段可拆表）。
- **金额**：`DECIMAL`（精确计算），不要用 `FLOAT` / `DOUBLE`。
- **时间**：`DATETIME`（8 字节，范围大，不带时区）或 `TIMESTAMP`（4 字节，带时区，2038 年问题）；统一用 UTC 存储或 `DATETIME(3)`。
- **枚举 / 状态**：用 `TINYINT` 或 `VARCHAR`，不要用 MySQL 的 ENUM 太多（修改要 DDL）。
- 字符集统一 `utf8mb4`（支持 emoji），排序规则 `utf8mb4_0900_ai_ci`（8.0 默认）或 `utf8mb4_general_ci`；JOIN 两张表的字符集 / 排序规则不一致会导致索引失效。

## 分库分表什么时候做？有什么问题？

- **先别急着分**：先优化索引、SQL、缓存、读写分离、归档历史数据。单表到千万级、访问量压不住时再考虑。
- **垂直拆分**：按业务拆库（用户库、订单库）；按字段拆表（大字段单独放）。
- **水平拆分**：同一张表按行分散到多个库 / 表：
  - 范围分片（按 id / 时间范围）—— 扩容方便，但可能有热点。
  - 哈希分片（按 `user_id % N`）—— 分布均匀，但扩容要迁移数据（一致性哈希 / 双写迁移 / 基因法）。
- 带来的问题与解决：
  - **跨库 JOIN** 不能用了 → 冗余字段、多次查询在内存里拼装、ES 宽表。
  - **分布式事务** → 尽量单库事务；跨库用最终一致性（本地消息表、MQ 事务消息、TCC / Seata）。
  - **跨库分页 / 排序** → 先各库取前 N 再合并（归并排序），深分页尽量限制。
  - **全局唯一 ID** → 雪花算法（时间 + 机器 ID + 序列）、号段模式、数据库自增。
  - **扩容迁移** → 双写、数据校验、灰度切读。
- 常用中间件：ShardingSphere、MyCat、Vitess（规模大才需要）。

## 面试速答

- **“MySQL 为什么用 B+ 树不用 B 树？”** B+ 树非叶子不存数据，扇出更大、树更矮、IO 更少；叶子有链表，范围查询和排序友好。
- **“`SELECT *` 为什么慢？”** 可能回表、传输无用字段、无法覆盖索引。
- **“InnoDB 默认隔离级别为什么是 RR？”** 历史原因（配合 statement 格式 binlog）；RR 下 MVCC + 间隙锁基本避免了幻读；实际很多互联网公司会改为 RC 以减少间隙锁冲突。
- **“一条 UPDATE 的执行过程？”** 找到该行（走索引）→ 加行锁 → 写 undo log → 改数据（其实改的是 Buffer Pool 里的页）→ 写 redo log buffer → 提交时刷 redo log（两阶段提交）→ 写 binlog → 返回；脏页由后台异步刷盘。
- **“`count(*)`、`count(1)`、`count(列)` 区别？”** `count(*)` 和 `count(1)` 统计所有行（InnoDB 下性能一样，走最小的索引）；`count(列)` 不统计该列为 NULL 的行。
- **“`DELETE`、`TRUNCATE`、`DROP` 区别？”** DELETE 逐行删可回滚、触发触发器、可能很慢；TRUNCATE 清空整表、不可回滚、重置自增、更快（DDL）；DROP 删表结构。
- **“一张表最多能用多少索引？索引越多越好吗？”** 没有硬上限（最多 64 个），但索引会占空间、拖慢写入（每次写都要维护所有索引），按查询来建。
- **“`OR` 和 `IN` 能用索引吗？”** 单表的每个条件列都有索引时可以走索引合并；`OR` 里有一列没索引就全表扫描。
- **“`ON DUPLICATE KEY UPDATE` 和 `INSERT IGNORE`？”** 前者冲突时更新，后者冲突时忽略；都可以做幂等写入（依赖唯一索引）。
- **“锁等待超时怎么办？”** `innodb_lock_wait_timeout`；查 `information_schema.innodb_trx` / `performance_schema.data_locks` 看谁持有锁；避免长事务、缩小锁范围、按顺序加锁。