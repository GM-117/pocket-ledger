# 华为云 ECS 部署指南

## 1. 准备条件

- 华东上海 ECS，建议至少 2 核 4 GB、40 GB 磁盘，Ubuntu 24.04 LTS 或兼容的 Linux。
- 安装 Docker Engine 和 Compose 插件，使用 SSH 密钥登录。
- 安全组仅开放 80、443；22 仅允许你的固定管理 IP。不要开放 3000、5432。
- 正式使用前准备域名并完成 ICP 备案。公网 IP HTTP 仅用于无真实数据联调。

### 当前服务器安装记录（2026-11-28）

- Ubuntu 24.04.5 LTS，2 核 CPU、约 1.7 GiB 内存、40 GB 系统盘。
- 已通过华为云 apt 镜像安装 Docker Engine 29.8.2、Compose 5.5.1、Buildx 和 containerd。
- Git 2.43.0 已安装；Docker 与 containerd 均为 active 且 enabled。
- 已创建 `/swapfile` 2 GB 并写入 `/etc/fstab`，降低 2 GB 内存服务器构建时 OOM 的风险；原 fstab 已备份为 `/etc/fstab.pocket-ledger.bak`。
- Docker 官方仓库与 Docker Hub 直连不可用时，apt 改用 `repo.huaweicloud.com`，镜像拉取配置 `docker.m.daocloud.io` 加速。
- `docker run --rm hello-world` 和 Compose 实际启动测试均成功，测试容器与临时 Compose 文件已清理。
- 目前只安装和验证了运行环境，尚未克隆项目、创建 `.env`、启动业务容器或导入真实数据。
- 安全组限制、域名、ICP 备案、HTTPS、数据库备份及恢复演练仍是上线前必做项。

### 当前应用部署记录（2026-11-28）

- 项目目录：`/opt/pocket-ledger`，分支 `deploy/server`。
- Docker Compose 已启动 `pocket-ledger-db-1`、`pocket-ledger-api-1`、`pocket-ledger-web-1`，三者均为 healthy。
- 数据库使用命名卷 `pocket-ledger_postgres_data`，业务数据不会随容器重建丢失。
- 初始 migration 已应用，管理员账号已创建。
- 访问地址：`http://115.120.210.69:7890`，公网首页 200，登录与 Session 验证通过，未登录同步接口返回 401。
- 服务器本机 UFW 已放行 TCP 7890；仍需在华为云安全组放行 TCP 7890，建议限制来源 IP。
- 管理员随机密码保存在服务器 `/root/pocket-ledger-admin-password`（权限 600），部署配置 `/opt/pocket-ledger/.env`（权限 600）。不得输出、复制进仓库或发送到聊天。
- 当前为 HTTP 联调状态，未导入真实账目；配置 HTTPS 域名前不要把此地址作为正式长期入口。
- 首次 `pg_dump` 备份已生成到 `/opt/pocket-ledger/backups/daily/`，并通过 gzip 完整性检查。
- 已配置 `/etc/cron.d/pocket-ledger-backup`，每天服务器本地时间 18:17 自动备份，日志写入 `/var/log/pocket-ledger-backup.log`；目前仅存本机，仍需按上线要求配置 OBS 或异机副本。
- 容器日志会提示 Prisma 未检测到 OpenSSL CLI；当前 migration、登录和数据库读写均已验证正常，属于已知非阻塞警告。后续在 Node 22 环境升级 Prisma 时再统一处理。

常用运维命令：

```bash
cd /opt/pocket-ledger
docker compose ps
docker compose logs --tail=100 api
docker compose restart api
docker compose down          # 不删除持久卷
docker compose up -d
```


## 2. 配置应用

```bash
git clone <你的仓库地址>
cd pocket-ledger
git checkout deploy/server
cp .env.example .env
chmod 600 .env
```

用密码管理器分别生成 `POSTGRES_PASSWORD` 和 `ADMIN_PASSWORD`，两者不得相同。管理员密码至少 12 位。`.env` 不得提交或发到聊天、日志中。

使用公网 IP 联调时，`.env` 至少确认：

```dotenv
HTTP_PORT=7890
COOKIE_SECURE=false
```

访问地址为：

```text
http://115.120.210.69:7890
```

需要在华为云安全组放行入方向 TCP 7890，来源最好限制为你当前使用的公网 IP。公网 HTTP 会明文传输管理员密码和账目，只能用于无真实数据的联调，不能作为正式使用环境。配置域名和 HTTPS 后，必须将 `COOKIE_SECURE` 改为 `true`，并关闭公网 HTTP 登录入口。

## 3. 启动和升级

```bash
docker compose build --pull
docker compose up -d
docker compose ps
docker compose logs --tail=100 api
curl --fail http://127.0.0.1/health/ready
```

API 启动会自动执行 `server/prisma/migrations` 中的迁移。首次启动根据 `.env` 创建唯一管理员；后续修改 `ADMIN_PASSWORD` 不会重置已有管理员密码。

升级：

```bash
git pull
scripts/backup-db.sh
docker compose build
docker compose up -d
docker compose ps
```

destructive migration 必须先额外完成恢复演练；备份失败不得继续。数据库迁移不能只靠回滚旧容器撤销，应在开发阶段使用 expand/contract 兼容策略。

## 4. 域名与 HTTPS

1. 在华为云域名服务完成实名认证和 ICP 备案。
2. 为 `ledger.example.com` 添加 A 记录到 ECS 公网 IP。
3. 使用 Caddy、华为云证书服务或 Certbot 终止 TLS，再反向代理到本机 Web 端口。
4. 配置 HTTP → HTTPS、证书自动续期；确认后再开启 HSTS。
5. 生产环境 API Cookie 自动带 `Secure`，不要通过 HTTP 输入真实管理员密码。

若使用 Certbot，可将 80/443 交给宿主机 Nginx，并让它反向代理 `127.0.0.1:8080`，同时设置 `.env` 的 `HTTP_PORT=8080`。证书私钥权限应仅 root 可读。

## 5. 数据备份

```bash
chmod +x scripts/backup-db.sh scripts/restore-db.sh
scripts/backup-db.sh
```

建议 cron 每日执行：

```cron
17 18 * * * cd /opt/pocket-ledger && /usr/bin/bash scripts/backup-db.sh >> /var/log/pocket-ledger-backup.log 2>&1
```

上述时间为服务器本地时间，请根据时区调整。默认本地保留 7 份日备份和 4 份周备份。配置加密的 rclone OBS remote 后，可设置 `OBS_REMOTE=obs:bucket/pocket-ledger` 自动上传。OBS 凭据不得写入仓库。

## 6. 恢复演练

恢复会清空目标库现有对象，必须停止写入并先确认备份文件：

```bash
gzip -t backups/daily/<备份文件>.sql.gz
CONFIRM_RESTORE=yes scripts/restore-db.sh backups/daily/<备份文件>.sql.gz
```

生产恢复前先在临时 Compose 项目或临时 PostgreSQL 实例演练。恢复后检查账本、账户、流水数量及收支汇总，确认无误再恢复访问。只有成功恢复的备份才是有效备份。

## 7. 上线检查

- `docker compose ps` 全部 healthy，`/health/ready` 成功。
- 未登录访问 `/api/sync/bootstrap` 返回 401。
- HTTPS 登录、退出、刷新页面和重启浏览器正常。
- 断网新增/编辑/删除后重开浏览器数据仍存在，联网后只同步一次。
- 两个浏览器同时编辑同一记录会出现冲突，不会静默覆盖。
- 老 localStorage 和旧 JSON 迁移后记录数、金额一致。
- 数据库 5432 无公网监听，备份已恢复演练，真实数据上云前已下载完整 JSON。
