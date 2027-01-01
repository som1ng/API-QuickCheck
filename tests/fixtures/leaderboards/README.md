# 排行榜同步回归夹具

这里的模型、实验室、网址和数值均为合成示例。失败的 [Actions 任务](https://github.com/som1ng/API-QuickCheck/actions/runs/53109523652/job/164460121059) 没有上传抓取文件，因此无法还原当次原文、HTTP 状态和重定向链。

## 复现旧故障

在提交 `7aa5e67` 的临时工作目录中，分别把本目录的 `aa-seven-columns.md` 与 `arena-index.md` 放到 `.firecrawl/aa-models.md` 与 `.firecrawl/arena-agent.md`。安装依赖后运行 `npm run sync:leaderboards`。旧版直接报告 AA 解析 0 行。AA 的七列表格被最少八列的判断跳过，Arena 的指数列表也不符合旧版至少十列的表格格式。用本地模拟服务返回这些 Markdown 时，Firecrawl CLI 1.32.0 的两个单 URL 抓取命令均以 0 退出并原样写入正文。

[11 月 13 日的成功运行](https://github.com/som1ng/API-QuickCheck/actions/runs/43387119896) 和 [11 月 16 日的失败运行](https://github.com/som1ng/API-QuickCheck/actions/runs/43825562924) 都是 Node 20.20.2、npm 10.8.2、Firecrawl CLI 1.29.0。两次都有引擎警告。旧快照中的 `16.3 min` 曾被当作 16,300,000 个输出词元，显示仅按列位置取值也可能产生错误数据。

## 验证当前流程

- `npm test` 通过 `mock-fetch.mjs` 在独立进程里模拟 [OpenRouter 公开模型目录](https://openrouter.ai/docs/api_reference/models) 和 [Arena 数据集分页](https://huggingface.co/docs/dataset-viewer/en/rows)。测试完全离线，不读取用户的抓取文件。
- `npm run sync:leaderboards -- --check` 请求真实数据并执行全部校验，保留磁盘上的文件和时间戳。
- `npm run sync:leaderboards` 校验通过后写入两份 JSON。只在两个快照都符合预期时提交这两个文件。旧版 HTML、Markdown 与错误页均不能作为新快照。

[OpenRouter 的指标说明](https://openrouter.ai/docs/client-sdks/python/components/modelbenchmarks) 要求转载时署名 Artificial Analysis。保留模型目录中至少有一项已展示指数的独立模型，按 `canonical_slug` 合并路由。仅智力指数有值时计算目录内排名，同分并列。上下文和每百万词元价格来自 OpenRouter。

[Arena 数据集](https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset) 采用 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。从 `agent_capability/latest` 取总榜名次、各项指数和总榜会话数，合并同一版本、同一日期、同一机构及模型的 `agent/latest` 费用和输出词元中位数。缺失的分项留空。保留快照和界面中的来源、署名及许可链接。
