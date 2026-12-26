# Nginx

> 后端面试里的 Nginx：进程模型、反向代理与负载均衡、`location` 匹配、常见配置（WebSocket / SSE / 缓存 / 限流 / HTTPS）、502 排障与平滑重启。

## Nginx 是什么？为什么性能高？

- 高性能的 HTTP 服务器、反向代理、负载均衡器，也常用来做静态资源服务、HTTPS 终止、限流、缓存和网关。
- 性能高的原因：
  - **事件驱动 + 异步非阻塞**：基于 `epoll`（Linux）/ `kqueue`（macOS）的 IO 多路复用，一个 worker 用少量线程处理上万连接。
  - **master-worker 多进程模型**：每个 worker 单线程事件循环，进程间几乎不共享，避免锁竞争。
  - **C 语言编写**，内存占用低；静态文件用 `sendfile` 零拷贝。
  - 配置上是“配置驱动”，运行时不做复杂的业务逻辑。

## Nginx 的进程模型是怎样的？

- **master 进程**：读取和校验配置、管理 worker（启动 / 平滑重启 / 异常拉起）、绑定端口、处理信号（`reload`、`quit`、`reopen`）。
- **worker 进程**：真正处理请求，数量一般设为 CPU 核数（`worker_processes auto;`），每个 worker 绑定一个 CPU 核减少切换。
- **cache manager / cache loader**：管理 `proxy_cache` 的缓存索引、过期清理。
- 稳定性：单个 worker 崩溃，master 会拉起新的 worker；某个 worker 处理完已有请求后可以平滑退出。

## Nginx 的常用配置结构是怎样的？

```nginx
# 全局块（main）
worker_processes auto;
events {
    worker_connections 10240;    # 每个 worker 的最大连接数
    use epoll;
}
http {
    include       mime.types;
    sendfile      on;
    tcp_nopush    on;
    keepalive_timeout 65;
    client_max_body_size 20m;
    gzip on;
    gzip_types text/plain text/css application/json application/javascript;

    upstream api_backend {
        server 127.0.0.1:8000 weight=2;
        server 127.0.0.1:8001 weight=1;
    }

    server {
        listen 80;
        server_name api.example.com;

        location /api/ {
            proxy_pass http://api_backend/;
        }
        location / {
            root /var/www/dist;
            index index.html;
            try_files $uri $uri/ /index.html;   # 前端 SPA 路由
        }
    }
}
```

- 作用域是嵌套继承的：`http` → `server` → `location`；子块覆盖父块。
- 常用检查命令：`nginx -t`（校验配置）、`nginx -s reload`（平滑重载）、`nginx -s stop / quit`。

## 正向代理和反向代理有什么区别？

- **正向代理**：代理客户端的请求（如科学上网、公司出口代理），服务端不知道真实客户端，客户端需要配置代理地址。
- **反向代理**：代理服务端的服务，客户端不知道后端真实服务器，把请求按规则转发给 upstream 的一组服务。
- Nginx 主流的用法是后者：**反向代理 + 负载均衡 + HTTPS 终止 + 静态资源**。
- 反向代理要传必要的头，否则后端拿不到客户端信息：

```nginx
proxy_set_header Host $host;
proxy_set_header X-Real-IP $remote_addr;
proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
proxy_set_header X-Forwarded-Proto $scheme;
```

## Nginx 的负载均衡策略有哪些？

| 策略 | 说明 |
| --- | --- |
| 轮询（默认） | 按顺序分发，可配 `weight` 加权 |
| `ip_hash` | 按客户端 IP 哈希，同一 IP 固定到同一台（会话保持，基本不推荐） |
| `least_conn` | 分给当前连接数最少的后端 |
| `hash key` | 按自定义 key（如 URL、用户 ID）哈希，适合缓存一致性 |
| `random` | 随机（可带 `two` 参数做最少连接） |
| `fair` 等 | 第三方模块，按响应时间分配 |

```nginx
upstream api_backend {
    least_conn;
    server 10.0.0.1:8000 weight=3 max_fails=3 fail_timeout=30s;
    server 10.0.0.2:8000 max_fails=3 fail_timeout=30s;
    keepalive 64;                 # 与后端的连接池
}

location /api/ {
    proxy_pass http://api_backend;
    proxy_http_version 1.1;
    proxy_set_header Connection "";   # 配合 keepalive
}
```

- 健康检查：开源版默认是**被动健康检查**（`max_fails` 失败后摘除，`fail_timeout` 内不再分配，超时后重新尝试）；主动健康检查需要商业版或 `nginx_upstream_check_module` / 网关层做。
- 会话保持：优先用无状态 JWT / Redis 共享 Session，而不是 `ip_hash`。

## `location` 的匹配规则和优先级是什么？

```nginx
location = /login        { }   # 1. 精确匹配（优先级最高）
location ^~ /static/     { }   # 2. 前缀匹配，命中后不再匹配正则
location ~* \.(jpg|png)$ { }   # 3. 正则匹配（~ 区分大小写，~* 不区分），按配置顺序先到先得
location /api/           { }   # 4. 普通前缀匹配，取最长前缀
```

优先级：`=` 精确 > `^~` 最长前缀（阻止正则） > `~` / `~*` 正则（按出现顺序） > 普通的最长前缀。

## `root`、`alias` 和 `try_files` 有什么区别？

- `root`：把 `location` 的路径拼在根目录后面（`/static/a.js` → `/var/www/static/a.js`）。
- `alias`：把 `location` 的匹配部分替换为指定目录（`location /static/ { alias /data/files/; }` → `/data/files/a.js`）。
- `try_files`：按顺序尝试文件，用于 SPA 路由回退、静态资源回退。

```nginx
location / {
    root /var/www/dist;
    try_files $uri $uri/ /index.html;   # 文件不存在就回退到 index.html
}
location /static/ {
    alias /data/static/;
    expires 30d;
    add_header Cache-Control "public, immutable";
}
location /uploads/ {
    alias /data/uploads/;
    try_files $uri =404;                 # 找不到直接 404，不要回退到 index.html
}
```

## `proxy_pass` 末尾带不带斜杠有什么区别？

| 写法 | 结果 |
| --- | --- |
| `location /api/ { proxy_pass http://backend; }` | 原样转发：`/api/users` → `http://backend/api/users` |
| `location /api/ { proxy_pass http://backend/; }` | 去掉匹配前缀：`/api/users` → `http://backend/users` |
| `location /api/ { proxy_pass http://backend/other/; }` | 替换前缀：`/api/users` → `http://backend/other/users` |

- 带变量（`proxy_pass http://$backend`）时不做前缀替换，需要自己用 `rewrite` 处理。
- 常见坑：后端路由是 `/api/v1/...`，而 Nginx 配成带斜杠的 `/`，就会把 `/api` 前缀吃掉，导致 404。

## 常用转发配置：WebSocket、SSE、gzip 怎么配？

**WebSocket**（需要 HTTP/1.1 升级协议头）：

```nginx
location /ws/ {
    proxy_pass http://backend;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 3600s;
}
```

**SSE / LLM 流式输出**（不能让 Nginx 把响应攒起来，也不能缓存）：

```nginx
location /api/chat/stream {
    proxy_pass http://backend;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_buffering off;          # 关闭响应缓冲，逐块转发
    proxy_cache off;
    chunked_transfer_encoding on;
    proxy_read_timeout 300s;
    add_header X-Accel-Buffering no;   # 也可以由后端返回这个头
}
```

**gzip**（JSON、JS、CSS 等文本类型）：

```nginx
gzip on;
gzip_comp_level 5;
gzip_min_length 1024;
gzip_types text/plain text/css application/json application/javascript application/xml image/svg+xml;
```

- 图片 / 视频 / 字体已经是压缩格式，不要再 gzip。
- 压缩也可以在后端做（FastAPI 的 `GZipMiddleware`），但 Nginx 层统一处理更省事。

## 怎么做反向代理缓存？命中情况怎么看？

```nginx
proxy_cache_path /data/nginx/cache levels=1:2 keys_zone=api_cache:50m max_size=2g inactive=10m use_temp_path=off;

location /api/public/ {
    proxy_cache api_cache;
    proxy_cache_key "$scheme$request_method$host$request_uri";
    proxy_cache_valid 200 302 5m;
    proxy_cache_valid 404 1m;
    proxy_cache_bypass $http_authorization;      # 带登录态不读缓存
    no_cache $http_pragma $http_authorization;   # 带登录态不写缓存
    proxy_cache_lock on;                         # 并发回源只放一个请求
    proxy_cache_use_stale error timeout updating http_500 http_502 http_503 http_504;
    add_header X-Cache-Status $upstream_cache_status;
}
```

- `$upstream_cache_status`：`MISS`、`HIT`、`EXPIRED`、`BYPASS`、`STALE`、`UPDATING`。
- 缓存 key 默认不包含 Cookie / Authorization，带用户态的数据要加 `proxy_cache_bypass` 或换 key，避免串用户数据。
- `proxy_cache_use_stale`：后端异常时用旧缓存兜底。

## Nginx 怎么做限流？

```nginx
# 定义限流区：按客户端 IP，每秒 10 个请求
limit_req_zone $binary_remote_addr zone=api_limit:10m rate=10r/s;
limit_conn_zone $binary_remote_addr zone=conn_limit:10m;

server {
    location /api/ {
        limit_req zone=api_limit burst=20 nodelay;   # 允许突发 20 个，超出立即拒绝
        limit_conn conn_limit 20;                    # 每个 IP 最多 20 个并发连接
        limit_req_status 429;
        proxy_pass http://api_backend;
    }
}
```

- `limit_req` 是**漏桶算法**：`rate` 定义速率，`burst` 是桶容量（允许突发），`nodelay` 表示突发请求立即处理而不是排队。
- 后端也要有自己的限流（按用户 / 租户 / 接口），Nginx 层只能按 IP 粗略限流。

## HTTPS 怎么配置？

```nginx
server {
    listen 443 ssl http2;
    server_name example.com;

    ssl_certificate     /etc/nginx/certs/fullchain.pem;
    ssl_certificate_key /etc/nginx/certs/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers on;
    ssl_session_cache shared:SSL:10m;
    ssl_session_timeout 10m;

    add_header Strict-Transport-Security "max-age=31536000" always;
}
server {
    listen 80;
    server_name example.com;
    return 301 https://$host$request_uri;
}
```

- TLS 加密一般终止在 Nginx（或云 LB），后端内网走 HTTP；需要时再加 `proxy_set_header X-Forwarded-Proto https;`。
- 证书续期：Let's Encrypt + certbot（`certbot --nginx` 自动改配置并配置 `reload`）。

## 常见状态码：502、504、499、413 怎么排查？

| 状态码 | 含义 | 常见原因 | 排查 |
| --- | --- | --- | --- |
| **502** Bad Gateway | Nginx 连接上游失败 | 后端没起、端口不对、应用崩溃、上游连接被拒、请求头过大 | `curl` 直接打后端、看后端日志、看 `error.log` |
| **504** Gateway Timeout | 上游响应超时 | 后端处理慢（慢 SQL / 阻塞）、`proxy_read_timeout` 太短 | 看后端耗时、调超时或分析慢请求 |
| **499** | 客户端主动断开 | 用户取消、前端超时、后端响应太慢 | 排查后端慢接口；SSE/大响应尤其常见 |
| **413** | 请求体过大 | 超过 `client_max_body_size` | 调大限制，或改直传对象存储 |
| **404** | 路径没匹配 | `proxy_pass` 斜杠错误、静态资源路径错 | 看 Nginx access log 里的 URI |
| **405** | 方法不允许 | 静态资源拒绝了 POST，或后端路由方法不对 | 看 `location` 与后端路由方法 |

- 关键日志：`error.log`（`upstream timed out`、`connect() failed`、`upstream prematurely closed connection`）、`access.log`（状态码、`request_time`、`upstream_response_time`）。
- 建议在 `log_format` 里加上 `$request_time $upstream_response_time $upstream_status $upstream_addr`，能直接区分是 Nginx 慢还是后端慢。

## 平滑重启和热更新是怎么做的？

- `nginx -s reload`：master 校验新配置 → 启动新 worker（加载新配置）→ 通知旧 worker 处理完手上的请求后退出，**不中断现有连接**。
- 常见问题：reload 后没生效 → 配置没改对文件 / 被 `include` 覆盖 / 用错了 Nginx 实例（`nginx -T` 看完整生效配置）；端口被占用（旧进程没退干净）。
- `nginx -s reopen`：重新打开日志文件（配合 logrotate）；`nginx -s quit` 优雅退出。
- 升级二进制用 `kill -USR2`（平滑升级进程），日常主要是 `reload`。

## Nginx 和网关 / 负载均衡的其它常见考点

- **四层 vs 七层负载均衡**：L4（TCP/UDP，如 LVS、云 CLB 四层）只按连接转发、性能高；L7（HTTP，如 Nginx、APISIX、云 ALB）能按 URL / Header / Cookie 路由、改包、鉴权、限流。
- **高可用**：Nginx 本身是单点 → 两台 + Keepalived VIP 主备，或每台前面再挂云 LB / DNS 轮询。
- **Nginx 配置跨域**：`add_header Access-Control-Allow-Origin ...`、OPTIONS 直接 `return 204`；但更推荐在后端（FastAPI 的 CORSMiddleware）统一处理，避免两处重复配置。
- **Nginx 常用模块**：`http_proxy`、`http_upstream`、`http_ssl`、`http_gzip`、`http_limit_req`、`http_limit_conn`、`http_v2`、`http_realip`（拿到真实客户端 IP）。
- **日志切割**：logrotate 按天切割 + `nginx -s reopen`，避免日志文件无限增长。
- **静态资源优化**：`sendfile on`、`expires` / `Cache-Control`、带 hash 文件名长期缓存、`open_file_cache`。

## 一道综合配置题

> 要求：`/api/` 转发到 FastAPI 后端；`/` 返回前端 SPA；`/api/chat/stream` 支持 SSE；对 `/api/` 按 IP 限流；支持 WebSocket。

```nginx
limit_req_zone $binary_remote_addr zone=api_limit:10m rate=20r/s;

upstream fastapi {
    server 127.0.0.1:8000;
    keepalive 32;
}

server {
    listen 80;
    server_name example.com;

    location /api/chat/stream {
        proxy_pass http://fastapi;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 3600s;
    }

    location /ws/ {
        proxy_pass http://fastapi;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 3600s;
    }

    location /api/ {
        limit_req zone=api_limit burst=40 nodelay;
        proxy_pass http://fastapi;
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location / {
        root /var/www/dist;
        try_files $uri $uri/ /index.html;
    }
}
```

## 面试速答

- **“Nginx 为什么用多进程 + 事件驱动？”** 每个 worker 单线程跑事件循环、无锁竞争，多进程吃满多核，且 worker 独立、出错可拉起，稳定性好。
- **“Nginx 和后端网关的区别？”** Nginx 偏接入层（TLS、静态资源、反向代理、粗粒度限流），业务网关（APISIX / Kong / Spring Cloud Gateway）偏业务鉴权、动态路由、服务发现、熔断。
- **“SSE 为什么会被 Nginx 卡住？”** 默认开启 `proxy_buffering` 和缓存，会把响应攒起来；关闭缓冲、调大 `proxy_read_timeout`、设置 `X-Accel-Buffering: no`。
- **“怎么在 Nginx 里做灰度？”** 按 `ip_hash`、cookie、header（`map $http_x_gray $backend`）或权重分流到不同的 upstream。
- **“Nginx 如何获取真实客户端 IP？”** 前置代理用 `real_ip_header X-Forwarded-For; set_real_ip_from ...;` 从可信代理头里取，再透传 `X-Real-IP`。