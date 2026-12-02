# Next Terminal（增强版）

轻量级的运维堡垒机 / 远程访问网关。本项目基于 [dushixiang/next-terminal](https://github.com/dushixiang/next-terminal) **v1.3.9**（上游最后一个开源版本）进行二次开发，在原有的资产管理、Web 终端与会话审计之上，补充了数据库管理与审计能力。

> 本项目为社区二次开发版本，与上游作者及其后续商业版本无关。

## 新增特性

| 特性 | 说明 |
|---|---|
| 数据库资产 | 统一纳管 MySQL，浏览器内图形化查询与管理 |
| 资产即跳板机 | 接入网关可直接选用已有的 SSH 资产 |
| SQL 审计 | 每一条执行的 SQL 可追溯，历史记录自动归档 |

### 数据库资产与图形化管理

- 数据库账号密码加密存储，支持连通性检测，可经 SSH 接入网关访问内网数据库
- 库表树浏览，在当前库内按表名快速检索，查看表结构
- SQL 编辑器（`Ctrl/⌘ + Enter` 执行，高度可调），结果支持按列排序
- **预执行**：只做语法检查与执行计划分析，并对无 `WHERE` 的 `UPDATE`/`DELETE`、`DROP`、`TRUNCATE` 等操作给出风险提示
- 单次最多返回 1000 行，执行超时 30 秒；相关接口仅管理员可用

![数据库资产](screenshots/database-assets.png)

![数据库查询](screenshots/database-query.png)

### 选择已有资产作为跳板机

- 新建接入网关时“从资产选择”一个 SSH 资产，主机与凭据在服务端带入，无需重复录入
- SSH 连接保活探测，断开后自动重连

![接入网关](screenshots/access-gateway.png)

### SQL 审计

- 记录执行时间、数据库资产、操作人、来源 IP、库名、SQL、行数、耗时、结果与错误信息
- 超过 30 天的记录先归档为 CSV（`data/audit-backup/`）再从数据库清理，归档文件可下载

> 截图中的主机、名称与时间均为演示数据。

## 技术栈

Go 1.20（Echo、GORM、SQLite / MySQL） · React 18 + Ant Design 4 · Docker

## 本地开发

```bash
cp config.yml.example config.yml
```

将 `config.yml` 中的 `server.addr` 改为 `0.0.0.0:10034`（前端开发环境默认请求该端口），然后启动后端：

```bash
go run .
```

另开一个终端启动前端（http://localhost:3000）：

```bash
cd web && yarn install && yarn start
```

初始账号与密码均为 `admin`，**首次登录后请立即修改**。

## 构建与部署

构建 `linux/amd64` 镜像并推送到你自己的仓库（需先 `docker login`）：

```bash
make release DOCKER_USER=yourname
```

只在本机构建镜像用 `make image`。默认构建代理为 `http://host.docker.internal:7890`，不需要代理时追加 `BUILD_PROXY=`。Dockerfile 默认使用国内的 Go 与 apk 镜像源，可按需修改。

服务器目录结构：

```
/opt/next-terminal/
├── docker-compose.yml   # 取自 deploy/docker-compose.yml
├── config.yml           # 取自 deploy/config.yml.example
└── data/                # 数据库、录屏、审计归档
```

```bash
NT_IMAGE=yourname/next-terminal:latest docker compose up -d
```

compose 默认只监听 `127.0.0.1:8088`，请在前面用 Nginx / Caddy 提供 HTTPS，并转发 WebSocket（终端依赖它）：

```nginx
location / {
    proxy_pass http://127.0.0.1:8088;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_read_timeout 3600s;
}
```

使用 1Panel 时参考 `deploy/docker-compose.1panel.yml`。RDP / VNC 等图形协议需要另行部署 guacd。

## 安全须知

1. 修改默认 `admin` 密码。
2. 在 `config.yml` 中设置 `encryption-key`（`openssl rand -hex 32`）。未设置时会使用公开的默认值，等同于未加密；密钥丢失或更换后，已保存的密码无法解密。
3. 定期备份 `data/`。
4. 不要将 8088 端口直接暴露到公网。

## 致谢与许可

感谢 [dushixiang](https://github.com/dushixiang) 开源的 Next Terminal，上游代码版权归原作者所有。本项目沿用上游 v1.3.9 的 [GNU AGPL-3.0](LICENSE) 许可证；修改后对外分发或通过网络提供服务时，须按该协议公开对应源码。
