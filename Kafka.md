# Kafka

> Kafka 面试核心：分布式日志模型（Topic / Partition / Offset / Replica / ISR / Consumer Group）、为什么吞吐高、生产者与消费者原理、Rebalance、offset 与可靠性、消息顺序 / 重复 / 积压、KRaft。

## Kafka 的核心概念和架构是什么？

- **Broker**：Kafka 服务节点，一个集群由多个 Broker 组成；元数据管理早期依赖 ZooKeeper，3.x 推出 **KRaft**（内置 Raft 控制器，4.0 起完全移除 ZooKeeper）。
- **Topic**：逻辑主题，分成多个 **Partition**（分区）——分区是并行和有序的基本单位，每个分区是一个**追加写的日志文件**（segment + index）。
- **Replica**：每个分区有多个副本，一个 **Leader** 负责读写，多个 **Follower** 从 Leader 拉取同步。
- **ISR（In-Sync Replicas）**：与 Leader 保持同步的副本集合；Follower 长时间落后会被踢出 ISR。
- **Producer / Consumer Group**：生产者决定消息进哪个分区；消费者以组为单位订阅，**组内每个分区只被一个消费者消费**（并行度上限 = 分区数），组间互不影响（广播）。
- **Offset**：每条消息在分区内的位置；消费进度由 `__consumer_offsets` 主题保存。

## Kafka 为什么这么快 / 吞吐这么高？

- **顺序写磁盘**：每个分区 append-only 日志，顺序 IO 比随机 IO 快几个数量级。
- **页缓存（Page Cache）**：读写都走操作系统页缓存，不依赖 JVM 堆内存，避免 GC 压力。
- **零拷贝（Zero-Copy）**：消费时用 `sendfile` 直接把页缓存数据发到网卡，不经过用户态拷贝。
- **批量 + 压缩**：生产端 `batch.size` / `linger.ms` 攒批，支持 lz4 / snappy / zstd 压缩。
- **分区并行**：水平扩展读写能力。
- 稀疏索引 + 分段日志：按 offset 二分查找定位 segment，高效清理过期数据。

## 生产者发送消息的原理？分区策略有哪些？

发送流程：`ProducerRecord` → 拦截器 → 序列化器 → 分区器 → `RecordAccumulator`（按分区攒批）→ Sender 线程 → Broker。

- **分区策略**：
  - 指定了 partition → 发到指定分区。
  - 有 key → 对 key 哈希取模选分区（保证同一 key 有序）。
  - 没 key → 2.4+ 粘性分区（Sticky Partitioner）：攒满一批后再切换分区，让批次更满、吞吐更高。
- 重要参数：
  - `acks`：`0`（发了就算，可能丢）、`1`（Leader 写入即成功）、`all / -1`（所有 ISR 确认才成功，最安全）。
  - `retries` + `delivery.timeout.ms`：失败重试。
  - `enable.idempotence=true`：幂等生产者（PID + 序列号去重），避免重试导致重复和乱序。
  - `max.in.flight.requests.per.connection`：未确认请求数，配合幂等保证有序。
  - `batch.size`、`linger.ms`、`compression.type`。
- **事务**：`transactional.id` + `begin/commit/abortTransaction`，配合消费端 `isolation.level=read_committed` 实现跨分区原子写入和 Exactly-Once。

## 消费者组、Rebalance 和 offset 提交？

- 消费者通过 `poll` 拉消息；一个分区只能被组内一个消费者消费；消费者增减、订阅变化、心跳超时都会触发 **Rebalance**（重新分配分区）。
- Rebalance 期间消费暂停（短暂不可用），要尽量避免频繁触发：`session.timeout.ms`、`heartbeat.interval.ms`、`max.poll.interval.ms` 调合理（处理慢就调大 `max.poll.interval.ms`，否则消费者会被踢出组）。
- 分配策略：`RangeAssignor`、`RoundRobinAssignor`、`StickyAssignor`（尽量保留原分配）、`CooperativeStickyAssignor`（增量协作式 Rebalance，减少停顿，推荐）。
- **offset 提交**：
  - 自动提交（`enable.auto.commit=true`，默认每 5 秒）：消费逻辑没处理完就提交了 → 宕机丢消息；也可能重复消费。
  - **手动提交**：处理完业务再 `commitSync` / `commitAsync`（同步更可靠，异步更快但要处理失败回调），最常用。
  - 自动提交但处理失败的情况也要考虑：先处理再提交是底线。
- 消费位移（offset）存在 `__consumer_offsets`；重置策略 `auto.offset.reset=earliest / latest`。

## Kafka 如何保证消息不丢、不重复、有序？

- **不丢**：
  - 生产端：`acks=all` + `retries` + 幂等生产者；回调记录失败。
  - Broker：`replication.factor >= 3`、`min.insync.replicas >= 2`、`unclean.leader.election.enable=false`（防止落后副本当 Leader 丢消息）。
  - 消费端：**处理完再手动提交 offset**，失败重试。
- **不重复**：Kafka 默认 at-least-once；重复来自生产端重试、消费端未提交就重启、Rebalance。解决：生产端开幂等；消费端用业务幂等（唯一键去重表 / Redis SETNX / 状态机）。
- **有序**：只保证**同一分区内有序**。需要顺序的消息用同一个 key（如订单号）路由到同一分区，消费端对该分区串行处理。全局有序只能单分区（牺牲吞吐）。

## ISR、HW、LEO 和 Leader 选举是什么？

- **LEO（Log End Offset）**：每个副本最后一条消息的 offset + 1。
- **HW（High Watermark）**：**所有 ISR 副本都已同步到的 offset**，消费者只能消费到 HW 之前（`read_uncommitted` 也受 HW 限制），保证不读到未提交的数据。
- **Leader 选举**：Leader 挂了，Controller 从 ISR 中选一个 Follower 成为新 Leader；如果 ISR 为空且开启 `unclean.leader.election`，可能选落后副本（丢数据），生产环境应关闭。
- **副本同步**：Follower 主动拉取（`fetch`），落后超过 `replica.lag.time.max.ms` 被移出 ISR。
- 数据保留：按时间（`retention.ms`）或大小（`retention.bytes`）删除整个 segment，或按 key 压缩（compaction）。

## 消息积压怎么办？

- 先看监控：lag（生产 offset - 消费 offset）、消费耗时、消费者是否活着。
- 原因：消费者太少、单条处理慢、消费逻辑卡死、分区数不够。
- 解决：
  1. 修消费逻辑（异步化、批量处理、下游超时优化）。
  2. 加消费者——但**消费者数不能超过分区数**；不够就先扩分区，或者写临时程序把积压消息转到分区更多的新 topic 再并行消费。
  3. 临时扩容机器 + 限流生产端 / 降级丢弃非核心消息。
  4. 长期：压测、监控告警、合理分区数（预留扩容空间）。

## 常见的分区数、副本数怎么设置？

- 分区数决定最大并行度：一般按“目标吞吐 / 单分区吞吐”估算，常见单分区 10MB/s 级别；过多分区会增加元数据、Rebalance 和文件句柄开销。
- 分区数可以增加不能减少（减少会破坏 key 顺序和已有数据分布）。
- 副本数一般 3，配合 `min.insync.replicas=2`，允许挂 1 个 Broker 仍能写。
- 同一个 key 的消息保证进入同一分区，前提是分区数不变（扩容后 key 映射会变）。

## Kafka 和 RabbitMQ / RocketMQ 怎么选？

- **Kafka**：吞吐最高、生态好（Flink / Spark / Connect / 日志采集），适合日志、埋点、流处理、事件总线；业务消息的延迟消息、事务消息不如 RocketMQ 方便。
- **RabbitMQ**：Exchange 路由灵活、延迟低，适合复杂路由的异步任务；吞吐中等。
- **RocketMQ**：业务消息功能全（事务消息、延迟消息、消息轨迹、按时间回溯），Java 生态为主，国内业务系统常用。
- 小项目可以先用 Redis Streams 或数据库任务表，别过度设计。

## 面试速答

- **“Kafka 为什么快？”** 顺序写磁盘 + 页缓存 + 零拷贝 + 批量压缩 + 分区并行。
- **“Kafka 怎么保证不丢？”** `acks=all` + 多副本（`min.insync.replicas>=2`）+ 禁止 unclean 选举 + 消费端先处理后提交 offset。
- **“怎么保证消息有序？”** 同一 key 进同一个分区，消费端单分区串行；全局有序只能单分区。
- **“Rebalance 是什么？”** 消费者组内分区重新分配的过程；期间停止消费，频繁 Rebalance 会导致延迟，要调好超时参数并用 CooperativeSticky。
- **“partition 数能改吗？”** 只能增加不能减少；增加会改变 key 的分区映射，需要评估顺序性影响。
