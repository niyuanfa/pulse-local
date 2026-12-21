# Pulse 本地版

取自 Pulse 已发布的第 14 版，提交 `34d22d1151dcaa01d618b78db953bd16a123d330`。本地版增加 Node.js 启动入口、SQLite 存储适配和本地测试，沿用原图表、行情连接和模拟策略。现在也可以部署到 Cloudflare Workers。

## 快速开始

推荐安装 [Node.js 24](https://nodejs.org/)，本包使用内置的 node:sqlite、fetch 和 HTTP 服务。本地运行不需要 Cloudflare 账号、Python 或币安密钥。

1. 复制 `.env.example` 为 `.env`，填入登录账号、密码和 SiliconFlow API Key。
2. 打开终端进入包含 package.json 的 pulse-local 目录。
3. 运行下方命令，保持终端打开。

```sh
node -v
npm start
```

4. 用浏览器打开 [行情首页](http://127.0.0.1:3000/) 或 [模拟交易](http://127.0.0.1:3000/#paper)。请通过这个地址访问，直接打开 src/index.html 会缺少脚本和接口。
5. 按 Ctrl+C 停止。再次运行 npm start 会继续使用本地数据。

如端口 3000 已占用，macOS 或 Linux 运行 `PORT=3100 npm start`，Windows PowerShell 运行 `$env:PORT=3100; npm start`，再打开终端打印的新地址。服务仅监听本机。缺少 npm 时可直接运行 `node scripts/local.mjs`。如果提示找不到 node:sqlite，请使用 Node.js 24。部分版本会显示 SQLite 实验性功能提示，看到本地地址后即可访问。

## 登录

页面和接口都要先登录。默认账号是 `admin`。账号、密码分别读取 `AUTH_USER`、`AUTH_PASSWORD`，会话签名读取 `AUTH_SECRET`。未配置时站点返回“未配置登录账号或密码”。登录成功后写入 HttpOnly Cookie，右上角可退出。密码框右侧眼镜按钮可切换明文和隐藏。浏览器先取一次性挑战，再用密码做 HMAC 证明，请求体不发送密码原文。

本地把这些值写在 `.env` 或 `.dev.vars`。Cloudflare 上用 `npx wrangler secret put` 写入，不要提交到 Git。

## 行情与账本

- 浏览器直连币安公开行情。首页默认展示最近 240 根 K 线，向右拖动或点“更早”可加载历史，点“全部”可查看已获取的整段数据。切换图表周期不会更改模拟策略。
- 如遇网络错误，点击顶部行情状态查看诊断。实时数据依赖本机网络可访问 fapi.binance.com 和 fstream.binance.com。可手动选择演示模式查看界面，演示数据不会写入账本。快讯依赖外部 RSS 服务。
- 每个币种的模拟账本独立。首次在“模拟交易”页选择币种后等待自动同步，或点击“同步账本”。首次成功同步后创建该币种的本地记录。页面打开且自动更新开启时会同步当前币种。仅模拟，不执行实盘。
- 账本保存在 data/pulse.sqlite。备份时先停止服务，再复制 data 目录。迁移时把该目录放在新项目的 package.json 旁边。浏览器偏好单独保存在当前浏览器中。
- 本地启动不会导入或写入线上账本，也不会发送 Gmail 日报。PAPER_RUNBOOK.md 和 scripts/paper_sync.py 是原站点维护文件，指向原私有站点，本地运行无需执行。包内不含线上访问令牌、账户密钥或交易记录。

## 事件合约自动模拟

进入 [事件合约](http://127.0.0.1:3000/?coin=BTC#events)，只提供 BTC 和 ETH，期限为 10 分钟、30 分钟、1 小时或 1 天。页面顶部是指数 K 线：绿虚线是实时指数，灰虚线是本轮开仓价，价签画在右侧价格轴，不压住 K 线。用顶部 BTC/ETH 切换币种，账本区不再放第二套切换按钮。BTC 和 ETH 各有独立的 100 USDT。服务启动后两个账本自动开单，并持续做不计资金的 K 线训练。每单最少 5 USDT。样本不足 8 笔，或真实胜率未超过保本线时下 5 USDT；超过后按四分之一凯利加仓。10 分钟猜对盈利 80%，其他期限猜对盈利 85%；猜错扣除该笔下单金额，持平退回。已平仓列表按币安结算页展示：上涨绿色、下跌红色，右侧金额为猜对返还的本金加奖金，猜错为 0.00。页面用大号数字显示剩余权益，并显示可用、累计盈亏、训练样本和按真实胜率计算的 EV。80% 支付率下即使全胜，单笔净 EV 上限也只有 +80%，不能做到 +1000%，也不能做到 +10000%。1、5、15 分钟动量和模型方向不一致、行情过窄，或近期训练命中率未超过保本线时，本轮只训练、不下模拟单。每笔结算会写下失败原因、盘感笔记和回溯记录。「重新从 100U 开始」只重置当前币种，并继续自动训练，旧复盘仍可回溯。胜负只按真实指数结算，不改写结果。同一账本只保留一笔未结算预测和一笔未结算训练。点击「暂停自动训练」后仍会结算本轮。切换图表、关闭网页或在页面切换演示模式不会停止后台任务。停止本地服务会中断运行，重启后从 SQLite 恢复。部署到 Workers 后，由每分钟一次的 Cron 继续结算和开下一轮。

- 预测请求发到 `https://api.siliconflow.cn/v1/messages`，使用 Anthropic Messages 格式。密钥读取 `SILICONFLOW_API_KEY`，模型默认 `XingChenAGI/Xing4.1-Preview`，可用 `PULSE_MODEL` 覆盖。每轮发送公开行情、最近同币种同期限的模拟记录和本地模型分数，会消耗模型额度。调用失败页面显示错误，等待两分钟后重试，不使用替代信号下单。
- 模型返回方向和理由后，下一整分钟作为起点。用币安指数 1 分钟 K 线在起点和到期时刻的开盘价判断涨跌。指数缺失时按原时间补查，不用当前价格替代。模拟资金单独记账，不连接真实账户。下方历史策略测算独立运行。
- 每笔非持平结果更新独立的在线逻辑回归模型。特征取预测前 1、5、15、30、60 分钟动量，以及最近一根 K 线的实体、影线和近三根方向。训练样本和下单样本都会写入复盘；同一开仓时刻只学习一次。下一轮读取该分数、最近 12 笔下单和最近训练样本。效果用实际命中率跟踪，不保证持续提升。
- `scripts/event-agent.mjs` 负责预测、定时结算、复盘和学习，`src/event-agent.js` 负责展示。账本状态在 `event_agent`，下单在 `event_trials`，训练在 `event_drills`，回溯在 `event_journal`。本地由 Node 每 2 秒检查一次，线上由 Worker Cron 检查。

## Cloudflare Workers

部署步骤和必填配置见 [CLOUDFLARE.md](CLOUDFLARE.md)。Workers Free 的 CPU 时限较紧，模拟账本回测建议使用 Paid。Cron 最快每分钟一次，所以线上补开盘价、结算可能比本地慢不到一分钟。

## 开发

- `npm start` 与 `npm run dev` 都会重新组装源码再启动。编辑 src 后重启服务并刷新页面。
- `npm test` 执行图表、实时数据、策略、账本、登录与本地 HTTP 测试。测试账本使用内存或临时目录，测试结束自动清理。
- src/index.html、src/live.js、src/desk.js 负责主界面、行情及图表。src/dual.js、src/paper-engine.js、src/paper-worker.js 和 src/paper.js 负责双均线与模拟交易。src/api.js 包含接口路由，src/auth.js 负责登录。
- scripts/local.mjs 是本地入口，scripts/compose.mjs 将 src 组装为 worker/index.js。请修改 src 下的源文件，直接编辑生成文件会在下次启动时被覆盖。
- `npm run build` 需要 Bash，用于构建 Worker 产物。
