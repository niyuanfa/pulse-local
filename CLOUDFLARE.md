# Cloudflare Worker 部署配置

本地 `npm start` 不需要 Cloudflare。只有要把站点放到 Workers 上时，才按下面配置。

## 你需要准备

- Cloudflare 账号
- Node.js 24
- 本仓库目录
- 登录账号、登录密码、会话密钥、SiliconFlow API Key

不要把密码和 API Key 写进 Git、README 或 `wrangler.jsonc`。

## 1. 登录 Wrangler

```sh
npx wrangler login
npx wrangler whoami
```

`whoami` 能看到账号后，再继续。

## 2. 创建 D1，并填 database_id

```sh
npx wrangler d1 create pulse-local
```

命令会返回一段配置，里面有 `database_id`。打开 `wrangler.jsonc`，确认 `database_id` 是你刚创建的真实值。下面这些保持不变：

- Worker 名称：`pulse-local`
- 入口：`worker/index.js`
- D1 绑定名：`DB`
- 数据库名：`pulse-local`
- 迁移目录：`drizzle`
- Cron：`* * * * *`，每分钟一次

绑定名必须是 `DB`，代码里读的是 `env.DB`。

## 3. 把表结构同步到线上 D1

```sh
npx wrangler d1 migrations apply pulse-local --remote
```

这会执行 `drizzle/0001_paper_session.sql`、`drizzle/0002_event_agent.sql`、`drizzle/0003_event_books.sql` 和 `drizzle/0004_event_drills.sql`。本地 SQLite 不会自动变成线上数据。

## 4. 写入密钥

逐个执行，按提示粘贴值：

```sh
npx wrangler secret put AUTH_USER
npx wrangler secret put AUTH_PASSWORD
npx wrangler secret put AUTH_SECRET
npx wrangler secret put SILICONFLOW_API_KEY
```

| 名称 | 填什么 |
| --- | --- |
| `AUTH_USER` | 登录账号，当前本地是 `admin` |
| `AUTH_PASSWORD` | 登录密码 |
| `AUTH_SECRET` | 会话签名密钥，用一长串随机字符，不要和密码相同 |
| `SILICONFLOW_API_KEY` | SiliconFlow 的 API Key |

可选：如果要换模型，再写：

```sh
npx wrangler secret put PULSE_MODEL
```

不写时，默认模型是 `XingChenAGI/Xing4.1-Preview`。预测请求发到 `https://api.siliconflow.cn/v1/messages`。

币安会拒绝 Cloudflare 出口访问指数 K 线，线上必须再配一个非 Cloudflare 中继。`relay` 目录部署到 Vercel 香港节点，只转发 BTC/ETH 的 1 分钟指数 K 线，并用 `PROXY_SECRET` 校验请求。然后写入：

```sh
npx wrangler secret put BINANCE_PROXY
npx wrangler secret put BINANCE_PROXY_SECRET
```

| 名称 | 填什么 |
| --- | --- |
| `BINANCE_PROXY` | 中继地址，例如 `https://pulse-binance-relay.vercel.app` |
| `BINANCE_PROXY_SECRET` | 与 Vercel 环境变量 `PROXY_SECRET` 相同的随机串 |

本地 `npm start` 不需要这两个值，继续直连币安。

本地开发如果用 `wrangler dev`，同样的值写在 `.dev.vars`，这个文件已被 Git 忽略。

## 5. 构建并部署

```sh
npm run build
npx wrangler deploy
```

`npm run build` 需要 Bash。它会把 `src` 组装成 `worker/index.js`，再复制到 `dist`。

部署成功后，Wrangler 会给出 `https://pulse-local.<你的子域>.workers.dev`。打开后先登录，再进事件合约页。

## 6. 可选：用 GitHub 自动部署

在 Cloudflare 把仓库 `niyuanfa/pulse-local` 连到这个 Worker：

- 构建命令：`npm run build`
- 部署命令：`npx wrangler deploy`

密钥仍然用 `wrangler secret put` 或 Cloudflare 控制台的 Secrets 配置，不要写进仓库。

## 7. 上线后检查

- 未登录访问页面会进入登录页
- 登录后能打开事件合约，且只有 BTC 和 ETH
- 事件合约会自动开单和训练，账本区没有第二套切币按钮
- 自动开单能读到 D1 里的记录
- Cron 每分钟跑一次。补开盘价和结算可能比本地慢不到一分钟

## 注意

- `wrangler.jsonc` 里的 `database_id` 必须是你自己的 D1 数据库，不要填别人的库。
- Workers Free 的 CPU 时限较紧。模拟账本回测更适合 Paid。
- 事件合约里 BTC 和 ETH 各有独立的 100 USDT，每单最少 5 USDT，只记在 D1，不会向币安下真实订单。
- 10 分钟支付率 80% 时，即使全胜，单笔净 EV 上限也只有 +80%。页面上的 EV 只按真实结算计算。

目标账本新增 `drizzle/0005_goal.sql`，仅创建独立表和索引。首次上线后核对事件合约页与登录后的 `/api/events/goal`。每个币种的新一轮预测才会产生新记录。检查记录的 recorded 早于 start，未结算记录的 pnl 为空。Cloudflare Cron 负责训练和结算，关闭浏览器无需暂停。

启动雷达需要 `drizzle/0006_radar.sql` 和中继的 `/radar` 路由。沿用 BINANCE_PROXY 和 BINANCE_PROXY_SECRET，不向浏览器暴露。Worker 每五分钟采集并持久化，登录后可从 `/api/radar` 查询最近扫描及至多 20 条提醒。本地服务配置 SiliconFlow 密钥后直接获取公开行情。
