# LangChain 与 LangGraph

> 高频考点：LangChain 的核心抽象、LCEL、Tool 与 Agent 循环、为什么需要 LangGraph、StateGraph 的 State / Node / Edge、Checkpointer 与中断恢复、流式输出、以及“什么时候该手写”。

## LangChain 是什么？解决什么问题？

- 一个 LLM 应用开发框架：把“调模型、拼 Prompt、解析输出、检索文档、调工具、记忆、编排”这些常见能力封装成统一接口。
- 好处：换模型 / 换向量库只改少量代码；生态丰富（文档加载器、向量库、Tool、回调、LangSmith 观测与评估）。
- 被吐槽的点：抽象层多、调试链路长、版本迭代快（0.x → 1.x API 有变化）、简单场景引入的复杂度不值得。
- 使用建议：**核心循环（步数、超时、上下文裁剪、日志）最好自己心里有数甚至自己写**；框架用来省对接成本。

## LangChain 的核心抽象有哪些？

| 抽象 | 作用 | 常见类 |
| --- | --- | --- |
| ChatModel | 统一的模型调用接口 | `ChatOpenAI`、`ChatAnthropic`、`ChatTongyi` |
| Message | 对话消息 | `SystemMessage`、`HumanMessage`、`AIMessage`、`ToolMessage` |
| Prompt | 把变量拼成消息 / 文本 | `ChatPromptTemplate`、`PromptTemplate` |
| Output Parser | 把模型输出转成结构化数据 | `StrOutputParser`、`PydanticOutputParser` |
| Document | 检索出来的文档片段 | `Document(page_content, metadata)` |
| Retriever | 检索接口 | `vectorstore.as_retriever()` |
| Tool | 工具定义 | `@tool`、`StructuredTool`、`ToolNode` |
| Embeddings | 文本向量化接口 | `OpenAIEmbeddings`、`HuggingFaceEmbeddings` |
| VectorStore | 向量库封装 | `PGVector`、`Chroma`、`Milvus`、`Qdrant` |
| Callbacks | 生命周期钩子 | 日志、追踪、token 统计 |

面试常问：**ChatModel（面向消息列表）和 LLM（面向单个字符串）的区别**——现在的模型基本都用 ChatModel。

## 什么是 LCEL？核心概念是什么？

LCEL（LangChain Expression Language）用管道符 `|` 把组件串成链，所有组件都实现 `Runnable` 接口，统一拥有 `invoke` / `batch` / `stream` / `ainvoke` / `astream`。

```python
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.output_parsers import StrOutputParser
from langchain_openai import ChatOpenAI

prompt = ChatPromptTemplate.from_messages([
    ("system", "你是一个简洁的助手"),
    ("human", "{question}"),
])

chain = prompt | ChatOpenAI(model="gpt-4o-mini", temperature=0) | StrOutputParser()

chain.invoke({"question": "什么是 RAG？"})
```

常用的 Runnable：

- `RunnableParallel` / `RunnableDict`：并行执行多路（如同时做检索和改写）。
- `RunnablePassthrough`：原样传递，常用于给下一环节带上输入。
- `RunnableLambda`：把普通函数包装成 Runnable。
- `RunnableBranch`：条件分支。
- `RunnableWithMessageHistory`：带记忆的链，按 `session_id` 读取历史消息。
- `chain.batch([...])` 并行批处理、`chain.stream(...)` 流式输出。

## LangChain 里怎么做 Tool 和 Agent？

```python
from langchain_core.tools import tool

@tool
def kb_search(query: str) -> str:
    """在内部知识库中搜索资料，返回最相关的内容片段。参数 query 为检索关键词。"""
    docs = retriever.invoke(query)
    return "\n\n".join(d.page_content for d in docs)

tools = [kb_search]
model_with_tools = ChatOpenAI(model="gpt-4o-mini").bind_tools(tools)
```

- **`@tool` 装饰器**：函数名 = 工具名，**docstring = 工具描述**，参数类型注解 = 参数的 JSON Schema。
- **`StructuredTool.from_function(...)`** 或 `args_schema=PydanticModel`：参数复杂、需要强校验时用。
- Agent 的调用循环：
  - 旧写法：`AgentExecutor` + `create_react_agent` / `create_tool_calling_agent` + `AgentExecutor(agent=..., tools=...)`（1.x 已不推荐）。
  - 新写法（1.x）：`create_agent(model, tools)`，底层是基于 LangGraph 的运行时，支持 checkpointer、中断、流式。
  - 手动写：`model_with_tools.invoke(messages)` → 检查 `tool_calls` → 执行工具 → 追加 `ToolMessage` → 再调用，即上文的 ReAct 循环。
- 注意点：工具描述写清楚、工具数量别太多、给 `max_iterations` / 超时、处理模型不调工具或调错的情况。

## LangChain 的记忆是怎么做的？

- `InMemoryChatMessageHistory` / `RunnableWithMessageHistory`：按 `session_id` 保存消息历史。
- `ConversationBufferMemory`（旧）：全量保存；`ConversationSummaryBufferMemory`：超长做摘要。1.x 中旧的 Memory 类已弱化，推荐直接用 **LangGraph 的 checkpointer** 管理状态。
- 实践中更推荐：**自己管理上下文**（DB 存消息 + Redis 存热状态 + 摘要 / 裁剪策略），框架只负责“读取历史并拼进 prompt”。
- 无论哪种方式，都要处理：窗口裁剪、摘要压缩、多租户 / 多会话隔离、上下文里的 token 预算。

## LangGraph 是什么？和 LangChain 是什么关系？

- LangGraph 是**有状态的图编排框架**，是 LangChain 生态的一部分（也是 LangChain 1.x 的运行时）。
- 它把流程建模成一个**状态机 / 图**：节点（Node）读写共享状态（State），边（Edge）决定下一步去哪；支持循环、分支、持久化、断点续跑、人工干预。
- LangChain 的 Chain / Agent 适合“线性或简单循环”的流程；当流程需要**条件分支、循环、多角色、暂停恢复**时，用 LangGraph 更自然、更可控。
- 一句话：**LangChain 给组件，LangGraph 给状态机和运行时。**

## LangGraph 的核心概念：State、Node、Edge

```python
from typing import Annotated, TypedDict
from langgraph.graph import StateGraph, START, END
from langgraph.graph.message import add_messages

class State(TypedDict):
    messages: Annotated[list, add_messages]   # reducer：新消息追加而不是覆盖
    intent: str

def classify(state: State) -> dict:
    intent = classify_intent(state["messages"][-1].content)
    return {"intent": intent}

def build_graph():
    g = StateGraph(State)
    g.add_node("classify", classify)
    g.add_node("kb", kb_node)
    g.add_node("agent", agent_node)

    g.add_edge(START, "classify")
    g.add_conditional_edges("classify", lambda s: s["intent"], {
        "faq": "kb",
        "task": "agent",
    })
    g.add_edge("kb", END)
    g.add_edge("agent", END)

    return g.compile()
```

- **State**：一个 `TypedDict`（或 Pydantic / dataclass），节点返回“要更新的字段”做增量合并。
- **Reducer（Annotated）**：同一个字段多次更新怎么合并——`add_messages` 追加消息；自定义 reducer 可以累加、取并集等。
- **Node**：普通函数或异步函数，签名 `def node(state) -> dict`，返回值合并进 State。
- **Edge**：
  - 普通边 `add_edge("a", "b")`。
  - 条件边 `add_conditional_edges("a", router_fn, mapping)`：根据 State 动态路由。
  - **`Command(goto=..., update=...)`**：节点内部直接决定跳转目标并更新状态。
- 特殊节点：`START`、`END`。
- 编译：`graph.compile()` 得到可执行对象，支持 `invoke` / `ainvoke` / `stream` / `astream`。

## ReAct Agent 在 LangGraph 里怎么搭？

```python
from langgraph.prebuilt import ToolNode, tools_condition

def call_model(state):
    return {"messages": [model_with_tools.invoke(state["messages"])]}

g = StateGraph(State)
g.add_node("agent", call_model)
g.add_node("tools", ToolNode(tools))

g.add_edge(START, "agent")
g.add_conditional_edges("agent", tools_condition)   # 有 tool_calls → tools，否则 → END
g.add_edge("tools", "agent")

app = g.compile()
```

这就是 ReAct 循环的图版本：`agent → tools → agent → …`，`tools_condition` 判断模型有没有发起工具调用。再配上 `recursion_limit`（最大步数）和 checkpointer（持久化）就是一个生产可用的 Agent 骨架。

## Checkpointer（持久化）和中断（human-in-the-loop）

```python
from langgraph.checkpoint.memory import MemorySaver
from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from langgraph.types import interrupt, Command

# 1. 编译时带 checkpointer（生产用 Postgres / Redis，测试用 MemorySaver）
app = graph.compile(checkpointer=AsyncPostgresSaver(pool))

# 2. 同一对话线程用同一个 thread_id
config = {"configurable": {"thread_id": session_id}}
await app.ainvoke({"messages": [HumanMessage(content="...")]}, config)

# 3. 节点里中断，等待人工审批
def review_node(state):
    approved = interrupt({"question": "是否同意退款 128 元？"})
    return {"approved": approved}

result = await app.ainvoke(inputs, config)   # 遇到 interrupt 暂停并返回
await app.ainvoke(Command(resume=True), config)  # 人工确认后从断点恢复
```

- **Checkpointer**：每一步执行后保存 State 快照，按 `thread_id` 索引。
  - 作用：多轮对话的记忆、暂停后恢复、故障后重放、时间旅行（查看 / 回到历史某一步）。
  - 实现：`MemorySaver`（内存，仅测试）、`SqliteSaver`、`AsyncPostgresSaver`、`RedisSaver`（社区）。
- **interrupt / Command(resume=...)**：在节点内发起中断，状态会被持久化，外部审批后带 `Command(resume=...)` 从断点继续——这就是“敏感操作人工确认”的标准实现方式。
- 状态也可以用 `get_state` / `update_state` 来查询和人工修改（人工编辑后继续）。

## LangGraph 的流式输出怎么做？

- `graph.stream(inputs, config, stream_mode="updates")`：每个节点完成后推送其返回的更新。
- `stream_mode` 可选：`values`（完整状态）、`updates`（节点增量）、`messages`（LLM token 流，配合 `astream_events`）、`custom`（节点内手动 `get_stream_writer()` 推送）、`debug`。
- 多个模式可同时用：`stream_mode=["updates", "messages"]`。
- 给前端的典型做法：图跑在服务端，用 `astream` 消费，转成 **SSE** 推给浏览器（事件类型：`token`、`tool_start`、`tool_end`、`node_done`、`done`）。

## LangSmith 是什么？

- LangChain 官方的可观测性与评估平台：记录每条链 / Agent 的 trace（每一步输入输出、耗时、token、工具调用）。
- 常用能力：trace 调试、prompt 版本管理、dataset + 评测（`evaluate`）、在线反馈（赞踩）、告警。
- 替代方案：Langfuse（开源可自部署）、Phoenix / Arize、Helicone，或自己用 OpenTelemetry + ClickHouse 搭建。
- 面试角度：知道“Agent 必须有 trace，不然没法排查”比知道某个具体工具更重要。

## 什么时候用 LangGraph，什么时候手写状态机？

- **手写状态机（代码 + Redis + DB）**：
  - 流程固定、状态少、转移规则明确（信息收集、表单填写、预约流程）。
  - 要求极致可控、低延迟、少依赖、好测试。
  - 做法：状态存 Redis（热状态 + TTL）+ DB（关键节点落盘），每个状态一个处理函数，转移条件用代码判断，模型只负责“理解话术 / 抽取槽位”。
- **LangGraph**：
  - 流程有不确定分支、需要循环（ReAct）、多角色协作、需要中断审批和恢复。
  - 团队已经在用 LangChain 生态、需要 LangSmith 观测。
- 不必二选一：外层用代码状态机编排固定流程，某个节点内部用 LangGraph 跑一个子图 / Agent。
- 面试官更想听的是：**你知道为什么这么选**（可控性、复杂度、成本、团队熟悉度），而不是“LangGraph 是标准答案”。

## 和其他框架的对比（简述）

| 框架 | 定位 | 特点 |
| --- | --- | --- |
| LangChain | LLM 应用组件库 | 抽象全、生态大；Agent 编排能力交给 LangGraph |
| LangGraph | 有状态图编排 | 状态机、循环、持久化、中断恢复，可控性强 |
| LlamaIndex | 数据 / RAG 框架 | 数据连接器、索引、检索、查询引擎强，RAG 生态好 |
| Dify / Coze | 低代码平台 | 可视化编排、开箱即用，适合快速验证，深度定制受限 |
| AutoGen / CrewAI | 多 Agent 框架 | 角色扮演、群聊、任务协作；适合研究和多 Agent 场景 |
| 自研 | 贴合业务 | 循环和工具调用代码量不大，完全可控 |

## LangChain 常见踩坑点

- **版本/API 变化快**：0.x 的 `AgentExecutor`、`initialize_agent`、Memory 类与 1.x 的 `create_agent` / LangGraph 写法不同，看文档要认准版本。
- **Prompt 拼接不透明**：拆开看实际发给模型的消息（`prompt.invoke(...).to_messages()` 或看 trace），不要盲调。
- **工具描述决定调用质量**：docstring 写得太简略，模型就选错工具或传错参数。
- **runnable 里的阻塞调用**：在 `async` 链路里调同步模型 / 同步工具会卡住事件循环，用 `ainvoke` / `to_thread`。
- **上下文膨胀**：`messages` 全量保留很容易超窗口，需要裁剪 / 摘要；工具返回结果要精简。
- **忘了设步数 / 超时**：`recursion_limit`、`max_iterations`、超时和 token 预算都要设。
- **checkpointer 的 `thread_id` 冲突**：不同用户 / 租户的会话必须隔离；多实例部署要用共享存储（Postgres / Redis）而不是 MemorySaver。

## 面试速答

- **“LangChain 的 Chain 和 Agent 有什么区别？”** Chain 是固定流程的调用链；Agent 由模型决定下一步调哪个工具，是循环的、动态的。
- **“为什么我选 LangGraph 而不是自己写循环？”** 流程复杂到有分支、暂停恢复、多角色、持久化时，图编排和 checkpointer 能省掉大量状态管理代码；简单循环手写更直观。
- **“LangGraph 的 State 怎么更新？”** 节点返回部分字段，框架按 reducer 合并；`Annotated[list, add_messages]` 支持追加消息而不是覆盖。
- **“怎么做 Agent 的人工审批？”** 节点里 `interrupt` 暂停并持久化，审批后用 `Command(resume=...)` 继续。
- **“怎么把流式输出给前端？”** LangGraph 用 `stream_mode="messages"` / `custom` 拿事件，服务端转 SSE；LangChain 链用 `.stream()` / `astream_events`。