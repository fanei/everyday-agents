# Everyday Agents（免费版）

**不会写代码，也能让 AI Agent 替你干活。**

一个面向普通人 / 非程序员的 AI Agent 真实用例目录站：收集真实的人用现成的 Agent（ChatGPT、Claude、Manus、Gemini、Grok、Muse）办成的真实事情，每条用例都是固定模板——**他们做了什么 / 结果如何 / 注意事项 / 一段可直接复制的 Prompt**——看完就能照着做。

这是本站的 **$0 免费部署版本**：纯静态站生成（零依赖 Node 脚本）+ GitHub + Cloudflare Pages，全程不花钱。站长本人不需要会编程，照下面步骤点鼠标即可上线。

---

## 一、这套免费方案由什么组成（总成本 $0）

| 环节 | 用什么 | 免费额度 | 说明 |
|---|---|---|---|
| 代码和数据 | GitHub 仓库 | 公开仓库免费 | 用例数据就是仓库里的 `data/cases.json`，改数据 = 改文件 |
| 网站托管 | Cloudflare Pages | 静态请求免费不限量、带宽不限 | 自带免费地址 `你的项目名.pages.dev`，不用买域名 |
| 每日采集 | GitHub Actions | 公开仓库免费不限分钟 | 每天北京时间约 07:23 自动跑 `scripts/collect.mjs` + 重新生成 |
| 访问统计 | Cloudflare Web Analytics | 免费、无 Cookie | 在 Cloudflare 控制台开通后把 token 填进 `build.mjs` 注释标出的位置 |
| Daily 5 邮件 | Resend 免费版 | 每月 3,000 封、每天最多 100 封 | 订阅不满 100 人时够用；超了换 Substack（发新闻信免费、不限人数） |
| 赞助收款 | Stripe | 无月费，只在成交时按笔抽成 | 没卖出就不产生任何费用 |
| 域名 | 暂时不买 | $0 | 先用 pages.dev 免费地址；这是以后第一笔值得花的钱（约 $11.81/年） |

## 二、上线步骤（站长照着做，约 20 分钟）

### 第 1 步：在 GitHub 建仓库
1. 打开 github.com，注册/登录（免费）。
2. 点右上角 **+ → New repository**，仓库名填 `everyday-agents`，选 **Public**，点 Create。
3. 把本文件夹的全部内容上传到这个仓库（网页上点 **uploading an existing file** 把文件拖进去也可以；会用 git 的直接 push）。

### 第 2 步：连 Cloudflare Pages
1. 打开 dash.cloudflare.com，注册/登录（免费，不绑卡）。
2. 左侧 **Workers & Pages → Create → Pages → Connect to Git**，授权并选中第 1 步的仓库。
3. 构建设置这样填：
   - **Build command（构建命令）**：`node build.mjs`
   - **Build output directory（输出目录）**：`dist`
   - Framework preset 选 **None** 即可。
4. 点 Save and Deploy，等一两分钟，Cloudflare 会给你一个 `https://everyday-agents.pages.dev` 之类的地址——**网站已经上线了**。
5. 以后每次仓库有新提交（包括机器人每天的自动提交），Pages 会自动重新部署，不用管。

### 第 3 步：（可选）给采集机器人配免费的大模型 Key
1. 去 Google AI Studio（aistudio.google.com）免费申请一个 Gemini API Key。
2. 回到 GitHub 仓库：**Settings → Secrets and variables → Actions → New repository secret**，名字填 `GEMINI_API_KEY`，值粘贴刚才的 Key。
3. 没配 Key 也没关系：采集脚本会自动以干跑模式安全跳过，网站照常每天重新生成，只是暂时不新增用例（真实采集功能在 `scripts/collect.mjs` 里是骨架，注释里写了完整流水线，接上 Key 并补完抓取部分后生效）。

### 第 4 步：确认 Actions 已启用
- 打开仓库的 **Actions** 标签页，如果提示启用，点一下启用。
- 里面能看到 `daily-collect-and-build` 工作流：每天定时跑，也可以点 **Run workflow** 手动跑一次验证。
- 仓库 **Settings → Actions → General → Workflow permissions** 选 **Read and write permissions**（机器人要把新数据提交回仓库）。

### 第 5 步：（可选）开通访问统计
- Cloudflare 控制台 → **Web Analytics** → 添加站点（填你的 pages.dev 地址）→ 拿到一段 token → 按 `build.mjs` 里注释的提示填进去，提交一次即可。之后在 Cloudflare 就能看每天多少人来、从哪来。

### 第 6 步：改两处上线占位
- `build.mjs` 顶部的 `SITE_URL`：改成你的 pages.dev 真实地址（影响 sitemap 和 canonical，可后改）。
- 首页「投稿 / 赞助申请」区的 GitHub 链接：改成你仓库的 Issues 地址（见下文「两道人工闸门」）。

## 三、日常运营（站长每天要做的事：基本没有）

- **采集与更新全自动**：Actions 每天跑，新增用例自动入库、自动重新部署。站长偶尔去 Actions 页看看有没有红叉即可。
- **Daily 5**：首页有「今日 Daily 5」板块；发邮件用 Resend 免费版（每月 3,000 封、每天 100 封上限）或 Substack，把当天 5 条发给订阅者。订阅入口在首页订阅区（静态版不在站内保存邮箱，订阅在新闻信页面完成）。
- **看数据**：Cloudflare Web Analytics 看访问量；GitHub 仓库的 **Insights → Traffic** 看仓库访问（注意只保留 14 天）。

## 四、两道人工闸门（免费版怎么实现，说实话版）

本站的规则和付费版一致：**投稿经站长审核才发布，赞助经站长批准才上线。** 区别只是免费静态版没有后台数据库，实现方式更土但同样有效：

1. **投稿**：读者点首页的投稿入口 → 跳到 GitHub Issues，按模板提交（标题、用的工具、做了什么、结果、Prompt）。站长在 Issues 里逐条看：合适的，手工整理成模板追加进 `data/cases.json` 并关闭 Issue（= 审核通过并发布）；不合适的直接关闭并说明（= 拒绝）。没有站长的手工入库，任何投稿都不会出现在网站上。
2. **赞助**：商家同样通过 Issues（或邮件）提交申请。站长审核内容是否合适 → 回复确认价格（起步 $99/周，每卖出一单下一单涨 $50/周）→ 通过 Stripe 收款链接收钱（Stripe 无月费、按笔抽成）→ 站长手工把赞助信息加到页面后才上线。没批准、没付款，赞助位不会出现。

## 五、免费额度的天花板，撞到了先升什么

| 先撞到的上限 | 大约在什么量级 | 第一步升级（按顺序） |
|---|---|---|
| Daily 5 发信 100 封/天（Resend 免费版） | 订阅者超过约 100 人 | 先换 Substack 免费发（不限人数）；或 Resend 付费版 |
| 没有自有域名，门面和发信验证受限 | 决定认真做的时候 | **买域名，约 $11.81/年**（如 useeverydayagents.com）——这是第一笔该花的钱 |
| Cloudflare Pages 构建次数 500 次/月 | 每天自动部署也只用约 30 次，极难撞到 | 撞到了再考虑付费版，不急 |
| Gemini 免费额度 | 每天整理几十条用例以内无压力 | 换其他免费层模型或少量付费 |
| GitHub Actions | 公开仓库不限分钟 | 私有仓库才需注意每月免费分钟 |

## 六、目录结构

```
build.mjs                  静态站生成器（零依赖）：data/ → dist/
data/cases.json            全部用例数据（站的“数据库”就是这个文件）
data/daily5.json           Daily 5 精选的 slug 列表
scripts/collect.mjs        每日采集脚本（骨架，默认干跑，注释含完整流水线说明）
.github/workflows/daily.yml 每日定时工作流（采集 → 生成 → 提交）
CLOUDFLARE.md              Cloudflare Pages 部署要点速查
dist/                      生成产物（部署用，不要手工改，已加入 .gitignore 时可不入库）
```

本地预览：`node build.mjs` 后用任意静态服务器打开 `dist/`（例如 `npx serve dist`，或直接双击 `dist/index.html` 也能看个大概，站内链接按根路径写，建议用服务器预览）。

## 七、内容原则

- 只收「真人实际用 Agent 办成某事」的用例，不收工具测评、不收广告。
- 每条用例用自己的话原创改写，Prompt 是通用化改写版，并标注来源。
- 追踪工具只有 6 个：ChatGPT、Claude、Manus、Gemini、Grok、Muse。
- 分类只有 8 个：办公文档、找工作、学习带娃、生活管家、做内容、小生意、钱与账、文件处理。
