# Redis

> Redis 面试核心：为什么快、数据类型与底层编码、持久化（RDB / AOF / 混合）、过期与淘汰、缓存穿透 / 击穿 / 雪崩与一致性、分布式锁、主从 / 哨兵 / Cluster、事务 / Pipeline / Lua、大 key 与热 key 排查。

## Redis 为什么这么快？

- **纯内存操作**，避免磁盘 IO。
- **单线程事件循环 + IO 多路复用**（epoll），没有线程切换和锁竞争；Redis 6.0 起的网络 IO 可以多线程（`io-threads`），但命令执行仍是单线程。
- **高效的数据结构与编码**：SDS（字符串）、listpack / quicklist、跳表、哈希表等按数据规模自动切换。
- **协议简单**（RESP）、命令执行快，支持 pipeline 批量。
- 补充：单线程指“命令执行”单线程，持久化（bgsave / AOF 重写）、大 key 异步删除（`UNLINK`）会 fork 子进程或后台线程来做。

## Redis 有哪些数据类型？底层结构是什么？

| 类型 | 底层编码 | 典型用途 |
| --- | --- | --- |
| String | int / embstr / raw（SDS） | 缓存对象、计数器（`INCR`）、分布式锁（`SET NX`）、限流 |
| List | quicklist（listpack 链表） | 简单队列、最新列表（`LPUSH` + `LRANGE`） |
| Hash | listpack / hashtable | 对象字段、购物车、会话 |
| Set | intset / listpack / hashtable | 去重、抽奖（`SPOP`）、共同关注（交集） |
| ZSet | listpack / **跳表 + 哈希表** | 排行榜、延迟队列（按时间戳打分）、限流 |
| Bitmap | string | 签到、布尔统计 |
| HyperLogLog | — | 基数统计（UV），12KB 统计上亿，误差 ~0.81% |
| GEO | zset | 附近的人 / 距离计算 |
| Stream | — | 消息队列（消费组、ack） |

- **SDS 和 C 字符串的区别**：记录长度（`O(1)` 取长度）、二进制安全、空间预分配 + 懒释放、杜绝缓冲区溢出。
- ZSet 为什么用跳表：支持范围查询和按分数排序，实现比平衡树简单，`O(log n)` 的查找 / 插入，内存开销可接受。
- 版本差异：3.2 起 List 用 quicklist；7.0 起 ziplist 被 listpack 取代，记住“小数据用紧凑编码（listpack / intset），大数据切换哈希表 / 跳表”。

## Redis 的持久化方式有哪些？RDB 和 AOF 怎么选？

- **RDB（快照）**：把某一时刻的内存数据写成二进制文件。`save`（阻塞主线程）和 `bgsave`（fork 子进程写，主进程继续服务，靠写时复制 COW）。
  - 优点：文件小、恢复快、适合备份 / 主从全量同步；缺点：两次快照间宕机会丢数据，`fork` 大内存实例时会短暂阻塞。
- **AOF（追加日志）**：把每条写命令追加到文件。
  - `appendfsync always`（每条都刷盘，最安全最慢）/ `everysec`（默认，最多丢 1 秒）/ `no`（交给操作系统）。
  - 文件会变大 → **AOF 重写**（`bgrewriteaof`，fork 子进程根据当前内存状态生成最小命令集）。
  - 优点：丢数据少；缺点：文件大、恢复慢。
- **混合持久化**（4.0+，`aof-use-rdb-preamble yes`）：AOF 重写时前半段写 RDB 格式、后半段追加增量命令——恢复快 + 丢失少，**生产推荐**。
- 也可以只把 Redis 当缓存（不持久化），但主从复制、哨兵、重启都会受影响，按业务选。

## Redis 过期键怎么删除？内存满了怎么办？

- **过期删除**：**惰性删除**（访问时检查是否过期）+ **定期删除**（每秒若干次抽样检查，过期比例高就继续抽）。所以过期 key 不一定会立刻被释放。
- **内存淘汰策略（`maxmemory-policy`）**：
  - `noeviction`：不淘汰，写命令直接报错（默认）。
  - `allkeys-lru` / `allkeys-lfu` / `allkeys-random`：所有 key 里按 LRU / LFU / 随机淘汰（**缓存场景常用 `allkeys-lru` 或 `allkeys-lfu`**）。
  - `volatile-lru` / `volatile-lfu` / `volatile-random` / `volatile-ttl`：只在设置了过期时间的 key 里淘汰。
- LRU 是“最近最少使用”，LFU 是“最不经常使用”（4.0+，更适合热点明显、偶发批量访问的场景）。
- 内存碎片：`INFO memory` 看 `mem_fragmentation_ratio`，可用 `activedefrag yes` 自动整理或重启。
- 排查大 key：`redis-cli --bigkeys`、`--hotkeys`（需 LFU）、`MEMORY USAGE key`。
- 排查慢查询：`SLOWLOG GET`、`slowlog-log-slower-than`；避免 `KEYS *`（用 `SCAN` 游标迭代）、避免大 key 的 `HGETALL` / `DEL`（拆分或异步 `UNLINK`）。

## 缓存穿透、击穿、雪崩分别是什么？怎么解决？

| 问题 | 含义 | 解决 |
| --- | --- | --- |
| **穿透** | 查不存在的数据，缓存没有 → 每次都打到 DB | 缓存空值（短 TTL）；布隆过滤器提前拦截；参数合法性校验 |
| **击穿** | 某个**热点 key 过期**瞬间，大量请求同时打到 DB | 互斥锁 / 单飞（只放一个请求回源）；逻辑过期（后台异步刷新）；热点 key 不设过期 |
| **雪崩** | 大量 key 同时过期，或 Redis 宕机，请求全打到 DB | TTL 加随机抖动；多级缓存（本地 + Redis）；Redis 高可用（哨兵 / Cluster）；限流降级、熔断 |

- **布隆过滤器**：一个位数组 + 多个哈希函数，判断“一定不存在”或“可能存在”（有误判、无漏判）；删除困难，可用计数布隆或定期重建。Redis 用 RedisBloom 模块（`BF.ADD` / `BF.EXISTS`）。
- **缓存一致性**：常用 **Cache Aside（旁路缓存）**——读：先读缓存，miss 查 DB 再回填；写：**先更新数据库，再删除缓存**。删除失败可重试 / 延迟双删 / 订阅 binlog 异步删。
- 为什么不是“更新缓存”？并发写时容易产生旧值覆盖新值；删除更简单。
- 强一致场景：读写都加锁或走同一份数据源（如用数据库更新后发消息，消费端删缓存 + 重试，保证最终一致）。

## Redis 怎么做分布式锁？

```bash
# 加锁：NX 保证互斥，PX 设置过期时间，value 用唯一标识（防止误删别人的锁）
SET lock:order:123 <unique_id> NX PX 30000

# 解锁：用 Lua 保证“比较 value + 删除”原子执行
if redis.call('get', KEYS[1]) == ARGV[1] then
  return redis.call('del', KEYS[1])
else
  return 0
end
```

- 要点：
  - 必须设**过期时间**，防止持锁进程崩溃导致死锁。
  - value 必须是唯一 id，解锁时校验，避免锁过期后被别人拿到又误删。
  - 业务执行时间超过锁过期时间 → 需要**看门狗续期**（Redisson 的 watchdog 默认 30s 过期、每 10s 续期）。
  - 可重入：用 Hash 存 `线程 id -> 重入次数`（Redisson 的 `RLock`）。
- **Redlock**：向 N 个独立 Redis 节点加锁，多数成功才算成功；有争议（时钟漂移、GC 暂停），对正确性要求极高的场景优先用**数据库唯一约束 / ZooKeeper / etcd**（有 fencing token 更好），或者业务层幂等兜底。
- 主从架构下：主节点加锁后还没同步就宕机，从节点升主会丢锁 → 用 Redlock 或 `WAIT` 命令降低概率。

## Redis 主从、哨兵、Cluster 有什么区别？

- **主从复制**：主写从读；主库把写命令异步发给从库；从库断开后全量同步（RDB）或增量同步（复制积压缓冲区 offset）。**没有自动故障转移**。
- **哨兵（Sentinel）**：一组独立进程监控主从，主库挂了自动选一个从库升主，通知客户端新地址；解决**高可用**，不解决容量。
  - 流程：主观下线（单个哨兵超时未收到心跳）→ 客观下线（多数哨兵同意）→ 哨兵选主（Raft 式选举）→ 选从库升主（优先级、offset、runid）→ 通知客户端。
- **Cluster（集群）**：把 key 按**哈希槽（16384 个 slot）**分到多个主节点，每个主节点有从节点；每个节点负责一部分槽，客户端按 slot 路由（`MOVED` / `ASK` 重定向）。解决**水平扩展 + 高可用**。
  - 限制：多 key 操作要求 key 在同一个 slot（用 `{hash tag}` 控制）；事务 / Lua 也要求同 slot；不支持多数据库（只有 db0）。
- **数据过期 / 淘汰**：每个节点独立管理。
- 客户端：Jedis / Lettuce / ioredis / redis-py；连接池；重试策略；禁用危险命令（`KEYS`、`FLUSHALL`）用 `rename-command` 或 ACL。

## Redis 的事务、Pipeline、Lua 有什么区别？

- **事务**（`MULTI` / `EXEC`）：把命令排入队列一起执行，`DISCARD` 放弃，`WATCH` 乐观锁；**不保证原子回滚**（某条命令执行失败，其他命令仍会执行）。
- **Pipeline**：把多条命令打包一次发送，减少网络往返（RTT）；不保证原子性，命令之间可能插入别人的命令。
- **Lua 脚本**：服务端原子执行，适合“比较 + 修改”这类组合操作（释放锁、限流计数、库存扣减）；注意脚本里不要写死循环 / 随机数，避免阻塞。
- 限流示例（固定窗口）：

```lua
local current = redis.call('INCR', KEYS[1])
if current == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return current
```

## Redis 和 Memcached 有什么区别？

- Redis 支持丰富的数据结构和持久化、主从 / 哨兵 / Cluster、Lua、事务、发布订阅；Memcached 只支持简单 KV、纯内存不持久化、多线程。
- 追求极简 KV 缓存和更高内存利用率时看 Memcached，绝大多数业务场景直接 Redis。

## Redis 的典型应用场景汇总

- 缓存（对象 / 页面 / 热点数据）、会话（分布式 Session）、Token 黑名单 / refresh token。
- 计数：点赞数、阅读数（`INCR`）、限流计数器。
- 排行榜：ZSet（`ZINCRBY`、`ZREVRANGE`）。
- 分布式锁、分布式 ID 生成器（`INCR`）。
- 延迟队列 / 定时任务：ZSet 按到期时间排序 + 轮询（或 Redis Streams）。
- 签到 / 活跃统计：Bitmap（`SETBIT` / `BITCOUNT`）、UV 用 HyperLogLog。
- 消息队列：Streams（消费组 + ACK）或 Pub/Sub（不持久化、不保证送达，只适合实时推送）。
- 热状态：Agent / 会话状态（`session_id -> state` + TTL）。

## 面试速答

- **“Redis 单线程为什么还能支持高并发？”** 操作在内存里、命令极快、IO 多路复用、无锁竞争；瓶颈常在网络 IO，可用 pipeline / 多线程 IO / 客户端连接池。
- **“缓存和数据库怎么保证一致性？”** 优先 Cache Aside（更新 DB 后删缓存）；不能接受短暂不一致就用 binlog 订阅异步删除 + 重试 + 版本号；强一致就只读 DB 或加锁。
- **“怎么防止缓存击穿？”** 热点 key 互斥回源 / 逻辑过期 / 不设过期，再配合限流降级。
- **“分布式锁怎么防死锁和误删？”** 过期时间 + 唯一 value + Lua 比较删除 + 看门狗续期；追求强一致用 etcd / ZooKeeper 或数据库唯一约束。
- **“大 key 怎么排查和处理？”** `--bigkeys` / `MEMORY USAGE` 定位；拆分 key、压缩、改异步删除 `UNLINK`，大 Hash 分片存。
