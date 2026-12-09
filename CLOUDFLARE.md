# Cloudflare Pages 部署速查（免费版）

本站用 Cloudflare Pages 免费托管，不需要 wrangler 命令行，全部在网页控制台完成。本文件是 README 第二步的速查版。

## 关键设置（连仓库时照填）

| 项目 | 填什么 |
|---|---|
| Production branch | `main`（或你仓库的默认分支） |
| Framework preset | None |
| Build command | `node build.mjs` |
| Build output directory | `dist` |
| Root directory | 留空（仓库根目录） |
| 环境变量 | 可选：`SITE_URL=https://你的项目.pages.dev`（不填则用 build.mjs 里的默认值） |

## 免费额度（Pages 免费版，足够本站长期使用）

- 静态请求：免费、不限量；带宽不限量。
- 构建：每月 500 次（本站每天自动提交 1 次 + 手动改稿，约 30–40 次/月）。
- 单站文件数上限 20,000 个（本站每条用例 1 个页面，攒到上万条才需要操心）。
- 免费地址：`<项目名>.pages.dev`，自动 HTTPS，不用买域名、不用管证书。

## 部署是怎么触发的

GitHub 仓库每次有新提交 → Cloudflare Pages 自动拉取 → 跑 `node build.mjs` → 把 `dist/` 发布上线。全程约 1–2 分钟，不需要任何人值守。每日采集机器人提交的数据变更也是这样上线的。

## Web Analytics（免费统计）

1. Cloudflare 控制台 → Web Analytics → Add a site，填 pages.dev 地址。
2. 拿到 token 后，按 `build.mjs` 中 `<head>` 里注释的示例，把 beacon 脚本的 token 填好并取消注释，提交仓库即可。
3. 之后在 Web Analytics 面板看访客数、来源、热门页面。

## 以后绑自有域名时（可选，约 $11.81/年）

1. 在任意注册商买好域名（如 useeverydayagents.com）。
2. Pages 项目 → Custom domains → Set up a custom domain，按提示改 DNS。
3. 把 `build.mjs` 里的 `SITE_URL` 改成新域名重新提交；Resend 的发信域名验证也在这个域名上做。

## 出问题先看哪里

- 部署失败：Pages 项目 → Deployments → 点开失败的那次看构建日志（多半是 build.mjs 报错，先在本地跑一遍 `node build.mjs` 复现）。
- 页面没更新：确认 GitHub 仓库真的有新提交；Pages 只对新提交自动部署。
- 采集没新增：GitHub 仓库 Actions 页看 `daily-collect-and-build` 的运行记录；没配 `GEMINI_API_KEY` 时采集步骤是干跑跳过，属正常。
