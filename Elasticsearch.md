# Elasticsearch

> Elasticsearch 面试核心：倒排索引与分词、Mapping（text / keyword）、写入流程与近实时、查询流程与相关性、bool 查询、深分页、聚合、与 MySQL 同步（binlog / Canal）、集群与分片、和 MySQL / 向量库的边界。

## Elasticsearch 是什么？核心概念有哪些？

- 基于 **Lucene** 的分布式搜索和分析引擎，常用于全文检索、日志分析（ELK / EFK）。
- 概念对应关系（对比关系型数据库）：

| ES | 关系型数据库 | 说明 |
| --- | --- | --- |
| Index（索引） | 表 | 7.x 起一个索引只有一个 `_doc` 类型 |
| Document（文档） | 行 | JSON 格式 |
| Field + Mapping | 列 + 表结构 | 定义字段类型和分词方式 |
| Shard（分片） | 分库分表 | 索引拆成多个主分片，分布在多个节点 |
| Replica（副本） | 备份 | 主分片的副本，提供高可用和读扩展 |

- 写入时按 `hash(_routing) % 主分片数` 决定文档进哪个分片；默认 7.x 起是 1 主分片 + 1 副本，生产一般按数据量规划分片数（分片不能随意改，只能 split / shrink / reindex）。
- 节点角色：Master（管理集群元数据，7.x 起叫 master-eligible）、Data（存数据）、Coordinating（协调查询）。

## 倒排索引是什么？为什么比 MySQL 的 LIKE 快？

- **倒排索引**：把“文档 → 内容”反过来建立“**词 → 出现的文档列表（posting list）**”，查询时按词直接定位文档，不用逐行扫描。
- 组成：**Term Dictionary**（词项词典，常用 FST 压缩，放内存）、**Posting List**（文档 ID 列表 + 词频 / 位置，用于排序和高亮）、Term Index。
- 对比 `LIKE '%xx%'`：`LIKE` 前置通配符不走索引，全表扫描；倒排索引按词查、支持分词、相关性评分、水平扩展、近实时检索。
- 正排信息：排序和聚合用 **doc_values**（列式存储）；`text` 字段默认关闭 fielddata，不能直接聚合 / 排序。

## Mapping 里 text 和 keyword 有什么区别？分词器怎么选？

- **text**：会分词，用于全文检索（`match`）；**keyword**：不分词，整体存，用于精确匹配（`term`）、排序、聚合、过滤。
- 常用组合：`{"type": "text", "fields": {"keyword": {"type": "keyword"}}}`——一个字段同时支持全文搜和精确聚合。
- **分词器（Analyzer）** = Character Filter + Tokenizer + Token Filter；中文默认 `standard` 按单字切，效果差，需要 **IK Analyzer**：
  - `ik_max_word`：最细粒度拆分（索引时用，召回高）
  - `ik_smart`：粗粒度（搜索时用）
  - 自定义词典解决专有名词。
- 动态 Mapping：新字段会自动推断类型，但容易把数字 / 日期推成 text 或者日期格式解析失败——**生产建议显式定义 mapping**，关掉或限制 `dynamic`。
- 常见坑：对 text 字段用 `term` 查整句查不到（应该用 `keyword` 或 `match`）；数字 / ID 被映射成 text 无法范围查询和排序。

## 一条数据的写入流程是怎样的？为什么是“近实时”？

1. 客户端请求到协调节点 → 按 `_routing` 路由到主分片所在节点。
2. 主分片：先写 **translog**（事务日志，保证宕机恢复）+ 写入 **内存 buffer**；同步到副本分片。
3. **Refresh**（默认每 1 秒）：内存 buffer 写到文件系统缓存，生成新的 **Segment**（不可变），此时文档才能被搜索到 → 所以叫**近实时**。`?refresh=true` 可以强制立即刷新（写多场景别滥用）。
4. **Flush**：每 30 分钟或 translog 满时，fsync 落盘并清空 translog。
5. **Merge**：后台把多个小 segment 合并成大 segment，真正删除被标记删除的文档。

- 更新 / 删除文档本质是**标记删除 + 写入新版本**，不是原地改 → 更新成本高，不适合当频繁更新的主存储。
- 为什么不用实时：每次写入都刷新 segment 代价太大，1 秒延迟换来吞吐。

## 一次搜索的流程是什么？相关性怎么算？

- 流程（query then fetch）：
  1. **Query Phase**：协调节点把请求发给每个分片，各分片查本地得到 top N（doc id + 分数）返回；
  2. 协调节点汇总、排序取全局 top N；
  3. **Fetch Phase**：去对应分片取 `_source` 内容返回客户端。
- 相关性评分：5.x 之后默认 **BM25**（之前是 TF-IDF）；考虑词频、逆文档频率、字段长度。
- `filter` 上下文**不算分、可缓存**，适合状态、时间范围这类条件；`must` / `should` 参与打分。

## 常用的查询方式有哪些？

- `match`：分词后匹配（全文检索）。
- `term`：不分词精确匹配（keyword、数值、日期、布尔）。
- `match_phrase`：短语匹配（要求词序和位置）。
- `bool`：组合查询——`must`、`should`、`must_not`、`filter`。
- `range`：范围；`exists`：是否存在；`wildcard`：通配符（性能差，慎用）。
- `multi_match`：多字段搜索。
- 示例：

```json
{
  "query": {
    "bool": {
      "must": [{ "match": { "title": "Redis 缓存" } }],
      "filter": [
        { "term": { "status": "published" } },
        { "range": { "created_at": { "gte": "2026-01-01" } } }
      ]
    }
  }
}
```

## 深分页怎么解决？

- `from + size` 默认受 `index.max_result_window = 10000` 限制；越往后翻，协调节点要排序的数据越多，内存和延迟都会爆炸。
- 方案：
  - **`search_after`**（推荐）：用上一页最后一条的排序值作为游标，配合排序字段（且要有唯一 tie-breaker 如 `_id`）+ **PIT（Point In Time）** 保证快照一致。
  - **`scroll`**：生成快照游标，适合导出 / 全量遍历，不适合用户实时翻页，用完要 `clear_scroll`。
  - 业务限制：限制最多翻 100 页，或者改成“上拉加载”式的游标。
- 随机跳页需求可以“限制页数 + 二次查询”。

## 聚合分析怎么用？

- 桶聚合：`terms`（按字段分桶）、`date_histogram`（按时间直方图）、`range`、`nested` 等。
- 指标聚合：`avg`、`sum`、`max`、`cardinality`（去重计数）等，可嵌套。
- 底层基于 **doc_values**（列式存储），所以聚合字段要用 `keyword` / 数值类型，不能对 `text` 直接聚合。
- 高基数字段聚合（如 user_id 上亿）容易内存爆 → 用 `cardinality`（近似）或预聚合 / 采样。

## 怎么把 MySQL 数据同步到 ES？

- 双写：业务代码同时写 MySQL 和 ES，简单但耦合、可能不一致、事务没法覆盖。
- **binlog 订阅（常用）**：Canal / Debezium 订阅 MySQL binlog → 发到 MQ → 消费端写入 ES；保证最终一致、对业务零侵入。
- 定时任务：全量重刷 + 按 `updated_at` 增量；适合小数据量或兜底。
- 写入时用业务主键作为 ES 的 `_id`（保证更新 / 删除幂等）；加版本号防乱序覆盖。
- 一致性：ES 是近实时的，写后要立刻查（read-after-write）可以按 `_id` 查或短暂刷新 / 走缓存。

## ES 集群高可用和性能要注意什么？

- **副本**：主分片挂了，副本升主；保证高可用和读扩展。
- **分片规划**：分片太多（每个分片是 Lucene 实例，有内存和文件句柄开销）、太少（无法水平扩展）；经验：单个分片 10 ~ 50GB，控制每节点分片数。
- **脑裂**：7.x 之前靠 `discovery.zen.minimum_master_nodes` 防止；7.x 起内置基于 quorum 的集群协调，无需配置。
- 写入优化：批量 `bulk`、合理 refresh 间隔（秒级甚至 `-1` 导入时）、副本数在导入阶段设为 0 再恢复。
- 查询优化：用 `filter` 缓存、避免 `wildcard` 前缀通配、避免深分页、限制 `_source` 返回字段、冷热分离。
- 监控：集群健康（green / yellow / red）、JVM 堆内存、GC、磁盘水位（85% 警戒）、线程池队列。

## ES 和 MySQL、向量库分别是什么边界？

- ES 擅长**全文检索 + 日志分析 + 过滤聚合**；不支持事务、join 弱、更新成本高 → **不能当主存储**，业务主数据放 MySQL，ES 做检索副本。
- `text` 全文检索 / BM25 和向量语义检索是两回事：语义相似度 / RAG 场景用 **dense_vector + kNN**（ES 8.x）或专门的向量库（Milvus / Qdrant / pgvector）；也可以二者混合检索（关键词召回 + 向量召回 + rerank）。
- ES 8.x 也有 kNN 搜索能力，但生态和调优成熟度上专门的向量库更强，按规模选型。

## 面试速答

- **“ES 为什么快？”** 倒排索引按词查 + 水平分片并行 + 页缓存 / 文件系统缓存 + filter 缓存。
- **“为什么是近实时？”** 写入先进内存 buffer 和 translog，默认 1 秒 refresh 生成 segment 后才能被搜到。
- **“text 和 keyword 的区别？”** text 分词用于全文检索；keyword 不分词用于精确匹配和聚合排序。
- **“深分页怎么处理？”** `search_after` + PIT；导出用 `scroll`；限制页数。
- **“怎么同步 MySQL 到 ES？”** binlog 订阅（Canal / Debezium）→ MQ → 消费写 ES，业务主键当 `_id`，再配合全量重刷兜底。
- **“ES 和数据库怎么分工？”** 数据库是事实来源负责事务和写入，ES 负责检索和聚合，异步同步接受最终一致。
