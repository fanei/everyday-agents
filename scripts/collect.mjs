// Everyday Agents 每日采集脚本（骨架版）
// ============================================================================
// 设计目标：每天自动从公开网络收集「普通人 / 非程序员用 AI Agent 办成的真实事情」，
// 整理成站内的统一模板（做了什么 / 结果如何 / 注意事项 / 可复制 Prompt），
// 追加到 data/cases.json，并重选 Daily 5 写入 data/daily5.json。
//
// 完整流水线（计划实现，逐步打开）：
//   1) 抓取候选：从公开来源找新帖子——例如 Hacker News / Reddit 的公开接口、
//      RSS 源、站长维护的来源清单（data/sources.json，后续添加）。
//      注意：只收录「真人实际用 Agent 办成某事」的帖子，不收工具测评和广告。
//   2) 去重：把候选的标题/链接与 data/cases.json 里已有的 slug、标题做比对，
//      已收录过的、同一件事被多人转述的，只保留信息最完整的一条。
//   3) 起草：把候选原文发给免费额度的 LLM API（默认 Gemini 免费层，
//      API Key 从环境变量 GEMINI_API_KEY 读取，由 GitHub Secrets 注入），
//      按固定 JSON 模板产出一条新用例：title / category（限站内 8 类）/
//      tool（限站内 6 个工具）/ summary / what / how / worth / prompt。
//      Prompt 必须是站长原创改写的通用版，不照抄原帖文字。
//   4) 入库：新用例 append 到 data/cases.json（不覆盖、不删除已有条目），
//      source 字段填写原帖链接，供读者溯源。
//   5) Daily 5：从「最近 7 天新增 + 历史高收藏」里挑 5 条，
//      把 slug 列表写入 data/daily5.json，首页和邮件都读这个文件。
//   6) 之后由 GitHub Actions 继续运行 `node build.mjs` 重新生成 dist/，
//      并把 data/ 的变更 commit 回仓库，Cloudflare Pages 随即自动更新。
//
// 两道人工闸门不受本脚本影响：投稿和赞助仍然走 GitHub Issues → 站长审核 →
// 手工入库，本脚本只负责「公开网络采集」这一条线。
//
// 安全默认：
//   - 不带任何参数、或带 --dry-run 运行 = 干跑模式：只打印计划、读一遍现有
//     数据做自检，不发任何网络请求、不调用 LLM、不改任何文件，正常退出（0）。
//   - 只有显式带 --live 且环境变量里有 GEMINI_API_KEY 时，才会进入真实采集
//     （目前真实采集尚未实现，--live 会明确报错退出，避免误以为已经在采集）。
// ============================================================================

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const live = args.includes('--live');
const dryRun = !live; // 默认干跑

const CATEGORIES = ['办公文档', '找工作', '学习带娃', '生活管家', '做内容', '小生意', '钱与账', '文件处理'];
const TOOLS = ['ChatGPT', 'Claude', 'Manus', 'Gemini', 'Grok', 'Muse'];

function loadCases() {
  const p = join(ROOT, 'data/cases.json');
  if (!existsSync(p)) return [];
  return JSON.parse(readFileSync(p, 'utf8'));
}

// 占位：抓取候选帖子（后续实现时在这里接入公开接口 / RSS）
// async function fetchCandidates() { ... return []; }

// 占位：用免费额度 LLM 起草一条用例（后续实现时调用 Gemini API）
// async function draftCase(candidate, apiKey) { ... return null; }

// 占位：重选 Daily 5（后续实现时写入 data/daily5.json）
// function refreshDaily5(cases) { ... }

async function main() {
  const cases = loadCases();
  console.log(`[collect] 现有用例 ${cases.length} 条（分类 ${CATEGORIES.length} 个，工具 ${TOOLS.length} 个）`);

  if (dryRun) {
    console.log('[collect] 干跑模式（--dry-run 或未指定 --live）：');
    console.log('  1) 将从公开来源抓取候选帖子（已跳过，未发网络请求）');
    console.log('  2) 将与 data/cases.json 去重（已跳过）');
    console.log('  3) 将调用免费额度 LLM 起草新用例（已跳过，未调用 API）');
    console.log('  4) 将把新用例追加到 data/cases.json（已跳过，未改文件）');
    console.log('  5) 将重选 Daily 5 写入 data/daily5.json（已跳过）');
    console.log('[collect] 干跑完成 ✅ 没有修改任何文件。');
    return;
  }

  // --live 分支：真实采集尚未实现，宁可明确失败，也不要假装成功。
  if (!process.env.GEMINI_API_KEY) {
    console.error('[collect] --live 需要先设置环境变量 GEMINI_API_KEY（GitHub Secrets 注入）。已退出，未做任何修改。');
    process.exit(1);
  }
  console.error('[collect] 真实采集（抓取 + LLM 起草）尚未实现，当前只有骨架。已退出，未做任何修改。');
  process.exit(1);
}

main().catch((err) => {
  console.error('[collect] 出错：', err);
  process.exit(1);
});
