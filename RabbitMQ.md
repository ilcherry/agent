# RabbitMQ

> RabbitMQ 面试核心：AMQP 模型（Producer → Exchange → Queue → Consumer）、4 种 Exchange 类型、消息确认与持久化、死信队列与延迟队列、prefetch 限流、高可用与集群、常见踩坑。

## RabbitMQ 的核心模型和概念是什么？

- 基于 **AMQP 协议**的消息中间件，角色：**Producer**（生产者）→ **Exchange**（交换机）→ **Binding**（绑定关系 + routing key）→ **Queue**（队列）→ **Consumer**（消费者）。
- 核心特性：
  - **解耦**：生产者和消费者不直接认识，靠 Exchange 和 Queue 路由。
  - **消息在队列里等待**，消费者拉取；**消费后确认（ack）才删除**。
  - 单条消息是二进制 body + headers + 属性；支持消息优先级、TTL、死信、延迟插件。
- **Connection 与 Channel**：一个 TCP 连接可以开多个 Channel，Channel 是轻量的虚拟连接，生产者 / 消费者都在 Channel 上操作，减少 TCP 开销。
- **VHost**：虚拟主机，做权限和资源隔离（类似命名空间）。

## Exchange 有哪几种类型？

| 类型 | 路由规则 | 典型场景 |
| --- | --- | --- |
| **direct** | routing key 精确匹配 | 按任务类型分发（如 order.create） |
| **topic** | 模式匹配：`*` 匹配一个词，`#` 匹配零个或多个词 | 按规则订阅（`order.#`、`*.paid`） |
| **fanout** | 忽略 routing key，广播到所有绑定队列 | 事件广播、缓存刷新 |
| **headers** | 按消息 header 属性匹配（少用） | 复杂条件路由 |

- 如果路由不到队列：消息会被丢弃（或配置 `mandatory=true` 返回给生产者，或用 alternate-exchange 兜底）——**这是常见丢消息的原因之一**。
- 交换机默认不持久化、不自动删除，生产环境要声明 `durable=true`。

## RabbitMQ 如何保证消息不丢？

三个环节都要管：

1. **生产端**：开启 **publisher confirm**（`confirm` 模式，Broker 确认收到；`mandatory + return` 处理不可路由消息），发送失败重试。
2. **Broker 端**：
   - 队列声明 `durable=true`（持久化队列）
   - 消息 `delivery_mode=2`（持久化消息）
   - 交换机持久化
   - 三者都做才不会因重启丢消息；最好用 **Quorum Queue**（Raft 复制，天然高可用）。
3. **消费端**：关闭自动确认（`autoAck=false`），**处理成功后手动 `basic_ack`**；处理失败 `basic_nack` / `basic_reject` 并不重新入队（转死信），或重新入队重试（注意重试次数，防死循环）。
   - 还可以配 `prefetch_count` 限制未确认数量。

## ack、nack、reject、prefetch 有什么区别？

- **自动确认 vs 手动确认**：
  - `autoAck=true`：消息一到消费者就认为已消费（ Broker 立刻删除），处理失败就丢了 → 生产禁止。
  - `autoAck=false`：手动 `basic_ack`（确认成功）、`basic_nack`（可批量、可 `requeue`）、`basic_reject`（单条拒绝）。
- **`prefetch_count`（QoS）**：消费者手上最多保留多少条未确认消息，超过就不给它推了 → 防止一个消费者被压垮，实现公平分发（配合手动 ack）。
- 消费者处理超时或连接断开：未 ack 的消息会被重新投递给其他消费者（可能导致重复消费 → 消费端要幂等）。

## 死信队列（DLX）和延迟队列怎么实现？

- **死信交换机（DLX）**：队列声明时配置 `x-dead-letter-exchange` 和 `x-dead-letter-routing-key`，消息在以下情况进入死信队列：
  - 消费者 `reject / nack` 且 `requeue=false`
  - 消息 TTL 过期
  - 队列达到最大长度（`x-max-length`）
- 用途：失败消息隔离、人工处理、重放。
- **延迟队列的两种做法**：
  1. **TTL + DLX**：消息发到一个没消费者的队列（设置 TTL），过期后自动转投目标交换机 → 实现延迟消费。缺点：不同延迟时间要建多个队列。
  2. **延迟插件**：`rabbitmq_delayed_message_exchange`，声明 `x-delayed-message` 类型的交换机，发送时带 `x-delay` 头，更灵活。
- 对比 RocketMQ：RabbitMQ 的延迟能力有限（TTL 队列头阻塞、插件依赖），大量延迟任务可考虑 RocketMQ 或 Redis ZSet / 数据库任务表。

## 如何保证消息顺序和幂等？

- **顺序**：RabbitMQ 队列内有序。保证关键点：
  - 一个队列只有一个消费者，且该消费者单线程处理；
  - 或者单队列 + 多消费者但按业务 key 做一致性哈希路由（不能靠多消费者并行）；
  - 拒绝后 `requeue` 重投会导致乱序，需要业务容忍或严格串行。
- **幂等**：手动 ack 模式下重复投递很常见（消费者处理完没来得及 ack 就断线），用数据库唯一约束 / 去重表 / Redis SETNX / 状态机保证同一消息只处理一次。

## RabbitMQ 集群和高可用怎么做？

- **普通集群**：元数据（交换机、绑定）同步，队列数据只存在声明它的节点上，其他节点只做转发；节点挂了数据就不可用。
- **镜像队列（Classic Queue Mirroring）**：主从副本同步到多个节点（旧方案，3.9+ 已标记废弃）。
- **Quorum Queue（推荐）**：基于 Raft 复制的持久化队列，天然高可用、防脑裂，新项目优先用。
- **Stream**（3.9+）：类似 Kafka 的日志模型，支持回溯和大量消息堆积。
- 前置做负载均衡（HAProxy / Nginx / LB），客户端连接集群节点。
- 队列持久化 + 消息持久化 + Quorum Queue 才能保证重启和节点故障不丢。

## 消息积压 / 消费变慢怎么排查？

- 看管理控制台：队列 Ready（待消费）和 Unacked（已投递未确认）消息数、消费者数量、消息速率。
- 常见原因：
  - 消费者太少或挂了；
  - 单条处理慢（慢 SQL、外部接口超时）；
  - `prefetch` 太小导致吞吐上不去，或太大压垮下游；
  - 大量重复投递（消费者频繁断线没 ack）；
  - 队列设置了 `x-max-length` 丢消息。
- 解决：扩消费者 + 优化处理逻辑；临时把积压消息转投到临时交换机用更多消费者处理；设置 TTL / 丢弃非核心消息；加监控告警。

## RabbitMQ 和 Kafka 有什么区别？怎么选？

| 维度 | RabbitMQ | Kafka |
| --- | --- | --- |
| 模型 | 传统消息代理，消息消费后删除 | 分布式日志，按 offset 保留，可重放 |
| 吞吐 | 万级 | 百万级 |
| 延迟 | 微秒 ~ 毫秒 | 毫秒 |
| 路由能力 | Exchange 多种路由、灵活 | 简单（按主题 / 分区） |
| 回溯重放 | 不支持 | 支持（按 offset / 时间） |
| 延迟 / 事务消息 | 插件 / TTL+DLX、AMQP 事务弱 | 不原生支持延迟，事务 + 幂等强 |
| 适用 | 业务异步、复杂路由、任务分发、低延迟 | 日志、埋点、流处理、事件总线、大数据 |

## 面试速答

- **“RabbitMQ 怎么保证消息不丢？”** 生产端 confirm、队列 / 交换机 / 消息都持久化（或 Quorum Queue）、消费端手动 ack + 失败重试和死信。
- **“怎么保证消息不被重复消费？”** 无解，只能消费端幂等：唯一键去重表 / Redis SETNX / 状态机。
- **“死信队列有什么用？”** 接收被拒绝、TTL 过期、队列满的消息，做失败隔离、延迟处理和重放。
- **“prefetch 有什么用？”** 限制消费者未确认消息数量，防止压垮消费者并实现公平分发。
- **“队列里的消息能重放吗？”** Classic / Quorum 队列消费后即删除，不能重放；要重放需要业务自存或换 Kafka / Stream。
