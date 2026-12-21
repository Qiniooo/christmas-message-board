# 圣诞留言板

中文 | [English](README.en.md)

免登录的圣诞树留言板：留言变成树上挂饰，带名字、点赞、敏感词自动打码、管理员删除。单容器部署，数据存 SQLite。

## 技术选型

| 部分 | 选型 | 说明 |
|---|---|---|
| 后端 | Node 24 + Fastify | 只有一个依赖，路由在 `server.js` |
| 数据库 | SQLite（Node 内置 `node:sqlite`） | 一个 `messages.db` 文件就是全部数据 |
| 前端 | 原生 HTML/CSS/JS | 在 `public/`，无构建步骤、无 CDN |
| 部署 | 单个 Docker 容器 | 前后端和数据库都在一个容器里，数据挂卷 |

## 部署

**第一步，改管理员令牌。** 打开 `docker-compose.yml`，把 `ADMIN_TOKEN` 的 `change-me` 改成自己的口令。删留言时要输这个，不改等于谁都能删。

**第二步，启动。** 在项目目录执行 `docker compose up -d --build`，然后打开 `http://服务器IP:3000`。

**第三步（可选），挂域名。** 在容器前面加一层 Caddy 或 Nginx 反代到 3000 端口即可，容器本身不用动。

## 配置

所有配置走环境变量，在 `docker-compose.yml` 的 `environment` 里改，改完 `docker compose up -d` 重启生效，不用重新构建镜像。

| 变量 | 默认值 | 作用 |
|---|---|---|
| `ADMIN_TOKEN` | 空（删除关闭） | 管理员令牌，删留言时校验 |
| `SITE_TITLE` | 圣诞留言板 | 页面标题 |
| `CLUB_NAME` |  | 页眉小字（可留空） |
| `SUBTITLE` | 把想说的话，挂到圣诞树上 | 副标题 |
| `MAX_NAME_LENGTH` | 20 | 昵称字数上限 |
| `MAX_CONTENT_LENGTH` | 200 | 留言字数上限 |
| `POST_LIMIT_PER_MINUTE` | 5 | 同一 IP 每分钟最多发几条 |
| `PORT` | 3000 | 容器内端口 |

## 删除留言

打开页面，点留言墙右上角的「管理员」，输入 `ADMIN_TOKEN`，每条留言下面会出现删除按钮。令牌只存在浏览器会话里，关掉页面就失效；后端每次删除都会校验令牌，不是只在前端藏按钮。

## 数据与备份

留言存在数据卷 `board-data` 的 `/data/messages.db` 里，容器删了重建数据还在。备份就是把这个文件拷出来；搬家时把文件放回新机器的数据卷即可。

## 本地跑（不用 Docker）

需要 Node 22.5 以上。在项目目录执行 `npm install`，然后 `ADMIN_TOKEN=你的口令 npm start`，打开 `http://localhost:3000`。本地数据存在 `data/messages.db`。

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/config` | 公开配置（标题、字数上限等） |
| GET | `/api/messages?limit=100` | 留言列表，新的在前 |
| POST | `/api/messages` | 发留言，body 为 `{name, content, color}` |
| POST | `/api/messages/:id/like` | 点赞 |
| POST | `/api/messages/:id/unlike` | 取消点赞 |
| DELETE | `/api/messages/:id` | 删留言，需请求头 `x-admin-token` |
| GET | `/healthz` | 健康检查 |

## 直接拉镜像运行

镜像发布在 GHCR（amd64 / arm64 双架构）：

```bash
docker run -d --name christmas-message-board -p 3000:3000 \
  -e ADMIN_TOKEN=改成你的口令 \
  -v board-data:/data \
  ghcr.io/qiniooo/christmas-message-board:latest
```

打开 http://localhost:3000 即可。

[![License: MITNC-1.0](https://img.shields.io/badge/License-MITNC--1.0-red.svg)](https://github.com/the-shop/mitnc/blob/main/LICENSE)
