# Pulse 本地版

取自 Pulse 已发布的第 14 版，提交 `34d22d1151dcaa01d618b78db953bd16a123d330`。本地版增加 Node.js 启动入口、SQLite 存储适配和本地测试，沿用原图表、行情连接和模拟策略。

## 快速开始

推荐安装 [Node.js 24](https://nodejs.org/)，本包使用内置的 node:sqlite、fetch 和 HTTP 服务。无需 npm install、Cloudflare 账号、Python 或币安密钥。

1. 解压后，打开终端进入包含 package.json 的 pulse-local 目录。
2. 运行下方命令，保持终端打开。

```sh
node -v
npm start
```

3. 用浏览器打开 [行情首页](http://127.0.0.1:3000/) 或 [模拟交易](http://127.0.0.1:3000/#paper)。请通过这个地址访问，直接打开 src/index.html 会缺少脚本和接口。
4. 按 Ctrl+C 停止。再次运行 npm start 会继续使用本地数据。

如端口 3000 已占用，macOS 或 Linux 运行 `PORT=3100 npm start`，Windows PowerShell 运行 `$env:PORT=3100; npm start`，再打开终端打印的新地址。服务仅监听本机。缺少 npm 时可直接运行 `node scripts/local.mjs`。如果提示找不到 node:sqlite，请使用 Node.js 24。部分版本会显示 SQLite 实验性功能提示，看到本地地址后即可访问。

## 行情与账本

- 浏览器直连币安公开行情。首页默认展示最近 240 根 K 线，向右拖动或点“更早”可加载历史，点“全部”可查看已获取的整段数据。切换图表周期不会更改模拟策略。
- 如遇网络错误，点击顶部行情状态查看诊断。实时数据依赖本机网络可访问 fapi.binance.com 和 fstream.binance.com。可手动选择演示模式查看界面，演示数据不会写入账本。快讯依赖外部 RSS 服务。
- 每个币种的模拟账本独立。首次在“模拟交易”页选择币种后等待自动同步，或点击“同步账本”。首次成功同步后创建该币种的本地记录。页面打开且自动更新开启时会同步当前币种。仅模拟，不执行实盘。
- 账本保存在 data/pulse.sqlite。备份时先停止服务，再复制 data 目录。迁移时把该目录放在新项目的 package.json 旁边。浏览器偏好单独保存在当前浏览器中。
- 本地启动不会导入或写入线上账本，也不会启动云端定时任务或发送 Gmail 日报。PAPER_RUNBOOK.md 和 scripts/paper_sync.py 是原站点维护文件，指向原私有站点，本地运行无需执行。包内不含线上访问令牌、账户密钥或交易记录。

## Claude 事件合约模拟

进入 [事件合约](http://127.0.0.1:3000/?coin=BTC#events)，选择 BTC 或 ETH 和 10 分钟、30 分钟、1 小时或 1 天。新账本默认暂停。启动后，同一账本只保留一笔未结算预测。点击「暂停自动开单」后仍会结算本轮。切换图表、关闭网页或在页面切换演示模式不会停止后台任务。停止本地服务会中断运行，重启后从 SQLite 恢复。

- 本地 Node 服务使用用户配置的 Claude CLI，优先读取环境变量 `PULSE_CLAUDE` 指定的可执行文件路径，否则尝试 `~/.local/bin/claude` 和 PATH。可通过 CC Switch 配置代理。每轮发送公开行情、最近同币种同期限的模拟记录和本地模型分数，会消耗模型额度。调用失败页面显示错误，等待两分钟后重试，不使用替代信号下单。
- Claude 返回方向和理由后，下一整分钟作为起点。用币安指数 1 分钟 K 线在起点和到期时刻的开盘价判断涨跌。指数缺失时按原时间补查，不用当前价格替代。只记录方向命中，不涉及资金、奖金或真实委托。下方历史策略测算独立运行。
- 每笔非持平结果更新独立的在线逻辑回归模型。特征取预测前 1、5、15、30、60 分钟动量。下一轮 Claude 读取该分数和最近 12 笔结果，包含最近 3 笔理由。Claude 权重不变，效果用实际命中率跟踪，不保证持续提升。
- `scripts/event-agent.mjs` 负责预测、定时结算和学习，`src/event-agent.js` 负责展示。在本地账本的 `event_agent` 和 `event_trials` 表持久化。仅本地 Node 服务支持，不依赖浏览器定时器。

## 开发

- `npm start` 与 `npm run dev` 都会重新组装源码再启动。编辑 src 后重启服务并刷新页面。
- `npm test` 执行图表、实时数据、策略、账本与本地 HTTP 测试。测试账本使用内存或临时目录，测试结束自动清理。
- src/index.html、src/live.js、src/desk.js 负责主界面、行情及图表。src/dual.js、src/paper-engine.js、src/paper-worker.js 和 src/paper.js 负责双均线与模拟交易。src/api.js 包含接口路由。
- scripts/local.mjs 是本地入口，scripts/compose.mjs 将 src 组装为 worker/index.js。请修改 src 下的源文件，直接编辑生成文件会在下次启动时被覆盖。
- 原站点打包命令 npm run build 需要 Bash，仅用于构建 Worker 产物，本地启动不需要执行。
