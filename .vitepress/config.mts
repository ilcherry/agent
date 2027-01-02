import { defineConfig } from "vitepress";

// https://vitepress.dev/reference/site-config
export default defineConfig({
  base: "/agent/",
  title: "Agent 开发面试总结",
  description: "前端、Python、Agent 三个方向的面试知识点总结",
  themeConfig: {
    // https://vitepress.dev/reference/default-theme-config
    nav: [
      { text: "前端", link: "/JS 理论基础" },
      { text: "Python", link: "/Python 基础" },
      { text: "Agent", link: "/Agent 开发" },
    ],

    docFooter: {
      prev: "上一页",
      next: "下一页",
    },

    outline: {
      label: "章节目录",
    },

    sidebar: [
      {
        text: "前端",
        items: [
          { text: "JS 理论基础", link: "/JS 理论基础" },
          { text: "TypeScript", link: "/TypeScript" },
          { text: "React & Vue", link: "/React" },
          { text: "Webpack & Vite", link: "/Webpack" },
          { text: "CSS", link: "/Css" },
          { text: "网络协议", link: "/网络协议" },
          { text: "手写题", link: "/手写题" },
          { text: "算法题", link: "/算法题" },
          { text: "AI 应用前端开发", link: "/AI 应用前端开发" },
        ],
      },
      {
        text: "Python",
        items: [
          { text: "Python 基础", link: "/Python 基础" },
          { text: "并发与异步", link: "/Python 并发与异步" },
          { text: "FastAPI 框架", link: "/FastAPI" },
          { text: "Web 与后端", link: "/Python Web 与后端" },
          { text: "Nginx", link: "/Nginx" },
          { text: "Docker", link: "/Docker" },
          {
            text: "数据库",
            collapsed: false,
            items: [
              { text: "MySQL", link: "/MySQL" },
              { text: "PostgreSQL", link: "/PostgreSQL" },
              { text: "SQLite", link: "/SQLite" },
              { text: "Redis", link: "/Redis" },
            ],
          },
          {
            text: "后端常用中间件",
            link: "/后端常用中间件",
            collapsed: false,
            items: [
              { text: "消息队列", link: "/消息队列" },
              { text: "Kafka", link: "/Kafka" },
              { text: "RabbitMQ", link: "/RabbitMQ" },
              { text: "RocketMQ", link: "/RocketMQ" },
              { text: "Elasticsearch", link: "/Elasticsearch" },
              { text: "对象存储 MinIO / S3", link: "/对象存储" },
              { text: "注册中心与分布式协调", link: "/注册中心与分布式协调" },
              { text: "API 网关", link: "/API 网关" },
              { text: "任务队列 Celery / ARQ", link: "/任务队列" },
            ],
          },
        ],
      },
      {
        text: "Agent",
        items: [
          { text: "大模型基础", link: "/大模型基础" },
          { text: "Agent 开发", link: "/Agent 开发" },
          { text: "RAG 知识库", link: "/RAG 知识库" },
          { text: "LangChain & LangGraph", link: "/LangChain 与 LangGraph" },
        ],
      },
    ],

    socialLinks: [
      { icon: "github", link: "https://github.com/ilcherry/agent" },
    ],
  },
});