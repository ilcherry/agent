# RocketMQ

> RocketMQ 面试核心：NameServer + Broker 架构、消息存储（CommitLog / ConsumeQueue）、消息类型（普通 / 顺序 / 延迟 / 事务 / 批量）、事务消息两阶段与回查、重试与死信、同步刷盘与同步复制、高可用（DLedger / Controller）。

## RocketMQ 的架构是什么？

- **NameServer**：轻量级无状态路由中心，各节点互不通信；Broker 启动时向所有 NameServer 注册路由，Producer / Consumer 从 NameServer 拉取路由信息。和 ZooKeeper 的区别是“无状态、相互独立、简单可靠”。
- **Broker**：消息存储和转发节点，分 Master / Slave；每个 Broker 接收来自 Producer 的消息、持久化、给 Consumer 投递。
  - 同一个 Topic 下可以拆成多个 **MessageQueue**（类似 Kafka 的 Partition），分布在多个 Broker 上实现并行。
- **Producer**：向 Broker 发送消息，可重试、可选 MessageQueue（`MessageQueueSelector` 做顺序消息）。
- **Consumer**：消费消息，以 **Consumer Group** 为单位；组内集群消费（一条消息只给组内一个消费者），也可以广播消费。
- 角色补充：默认每条消息都必须有相同的 **Topic + Tag**（Tag 用于消费过滤，Broker 端 / 消费端过滤）。

## RocketMQ 的消息是怎么存的？为什么吞吐高？

- **CommitLog**：所有 Topic 的消息统一顺序追加写到一个日志文件（mmap + 页缓存），append-only 顺序写保证高吞吐。
- **ConsumeQueue**：每个 Topic + 队列对应一个索引文件，存“消息在 CommitLog 里的物理 offset、消息大小、Tag 哈希”，消费者先读 ConsumeQueue 再定位 CommitLog 读消息体。
- **IndexFile**：按 MsgId / key 查询消息的反查索引。
- 刷盘：**同步刷盘**（写完磁盘才返回成功，安全）和**异步刷盘**（写页缓存即返回，快但宕机可能丢）；可配主从复制 **同步复制 / 异步复制**。
  - 最佳实践：对可靠性要求高就同步刷盘，或者异步刷盘 + 同步复制（更省性能）。
- 零拷贝（`transferTo` / mmap）和页缓存让读写非常快。

## 如何保证消息不丢？

| 环节 | 措施 |
| --- | --- |
| 生产端 | 同步发送（`send` 同步）并检查返回值 `SendStatus`，失败重试（默认同 Broker 重试，注意幂等）；本地消息表兜底 |
| Broker | 消息持久化；**同步刷盘**（`flushDiskType=SYNC_FLUSH`）或异步刷盘 + **同步复制**（主从都写成功）；多副本（DLedger / Controller 模式） |
| 消费端 | 消费返回 `RECONSUME_LATER` 会重试；业务处理成功再更新 offset；不要消费失败还返回 `CONSUME_SUCCESS` |
- 消息重试：消费失败进入 `%RETRY%+ConsumerGroup` 重试队列，延迟逐次增加（10s、30s、1m、2m …… 默认最多 16 次），超过进入 **死信队列 `%DLQ%+ConsumerGroup`**，要监控 + 人工处理。

## 事务消息是怎么实现的？为什么需要半消息？

解决“本地事务和发消息不能放在一个事务里”的问题，两阶段 + 回查：

1. Producer 发送**半消息（Half Message）**到 Broker，此消息对消费者不可见。
2. Broker 确认持久化成功后返回。
3. Producer 执行**本地事务**。
4. 根据本地事务结果提交 `commit`（消息对消费者可见）或 `rollback`（丢弃）；如果 Producer 宕机或提交失败，Broker 会**回查** Producer 的本地事务状态（`checkLocalTransaction`），决定提交还是丢弃。
5. 消费者消费，需自行保证幂等。

- 对比本地消息表：事务消息把“消息状态”交给 MQ 管，业务实现更轻；本地消息表不依赖 MQ 特性，但需要定时任务扫表重发。

## 延迟消息有几级？顺序消息怎么做？

- **延迟消息**：4.x 有 **18 个固定延迟级别**：1s、5s、10s、30s、1m ~ 10m、20m、30m、1h、2h；不支持任意时间。5.x 支持任意时间的定时消息。实现上先把消息写到内部延迟 Topic（`SCHEDULE_TOPIC_XXXX`），到点后投递到真实 Topic。
- **顺序消息**：
  - 生产者用 `MessageQueueSelector` 把同一业务 key（订单号）的消息发到同一个 MessageQueue。
  - 消费者用 `MessageListenerOrderly`，对队列加锁串行消费（并发量取决于队列数）。
  - 全局顺序：只用一条队列（牺牲并发）；分区顺序：同一个 key 进同一队列即可。
- 顺序消费时如果某条消息重试，会阻塞后续消息，直到成功或进死信。

## RocketMQ 和 Kafka 有什么区别？

| | RocketMQ | Kafka |
| --- | --- | --- |
| 存储 | 所有 Topic 共用 CommitLog 顺序写 + ConsumeQueue 索引 | 每个 Partition 独立日志文件 |
| 功能 | 事务消息、延迟消息、消息回溯、Tag 过滤、消息轨迹，业务功能全 | 偏大数据、流处理，业务特性需自研 |
| 吞吐 | 十万级 | 百万级 |
| 回溯 | 支持按时间回溯 / 重放 | 按 offset 回溯 |
| 顺序 | 队列内有序，支持严格顺序消费 | 分区内有序 |
| 典型场景 | 电商、金融、订单、支付、国内业务系统 | 日志、埋点、监控、实时计算 |

## RocketMQ 怎么保证消息不重复消费（幂等）？

- RocketMQ 默认也是 at-least-once：网络超时重试、消费重试、Rebalance 都会重复投递；`MessageId` 也可能因重试而变化（生产端重试生成新 ID）。
- 消费端用**业务唯一键幂等**：业务订单号 / 事件 ID + 唯一索引去重表 / Redis SETNX / 状态机。
- 顺序消费重试时，阻塞同 key 的后续消息，避免乱序，但也要防“一条死循环卡死整个队列”——设置重试上限和监控。

## 高可用与集群部署？

- **早期（2.x ~ 4.4）**：Master / Slave 多组，主从同步或异步复制；**主节点挂了不能自动切主**，需要人工介入或依赖运维工具。
- **DLedger（4.5+）**：基于 Raft 的多副本实现，自动选主、自动故障转移，Master 挂了 Slave 自动接管。
- **5.x Controller 模式**：轻量选主组件，支持主从自动切换，更推荐。
- 消费端 Rebalance：队列在消费者组内重新分配，期间消费可能有短暂波动。
- 部署建议：至少 2 主 2 从、同步刷盘 / 同步复制、监控消息堆积、死信队列告警。

## 面试速答

- **“RocketMQ 事务消息怎么实现的？”** 半消息 + 本地事务 + 提交/回滚 + Broker 回查。解决本地事务和发消息的原子性。
- **“怎么保证消息不丢？”** 同步发送检查结果 + 同步刷盘/同步复制 + 消费成功再提交 offset；失败重试进死信。
- **“延迟消息怎么实现？”** 内部延迟 Topic + 定时投递；4.x 18 个延迟级别，5.x 任意时间。
- **“顺序消息怎么做？”** 同业务 key 发同一个队列 + `MessageListenerOrderly` 串行消费。
- **“消息积压怎么办？”** 扩容消费者（受队列数限制）、临时转投新 Topic 扩容、优化消费逻辑、监控告警。
- **“RocketMQ 为什么快？”** 所有 Topic 统一顺序写 CommitLog + 页缓存 + mmap / 零拷贝 + 异步刷盘 + 索引分离（ConsumeQueue）。
