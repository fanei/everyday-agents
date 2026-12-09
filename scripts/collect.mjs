// Everyday Agents 每日采集脚本（正式版）
// ============================================================================
// 每天自动从公开网络收集「普通人 / 非程序员用 AI Agent 办成的真实事情」，
// 整理成站内统一模板，追加到 data/cases.json，并重选 Daily 5。
//
// 流水线：
// 1) 抓取候选：Hacker News 公开搜索接口 + Reddit 公开版块（均免密钥）。
// 只收「真人实际用 Agent 办成某事」的帖子；偏编程/开发的内容直接过滤，
// 保持本站「普通人 / 非程序员」定位。
// 2) 去重：按来源链接 + 标题相似度与 data/cases.json 比对。
// 3) 起草：把候选发给 Gemini 免费层 API（密钥从环境变量 GEMINI_API_KEY
// 读取，由 GitHub Secrets 注入），按固定 JSON 模板产出一条新用例。
// 原创改写，不照抄原帖文字；不是真实日常用例的，模型返回 skip 丢弃。
// 4) 入库：每天最多新增 3 条，append 到 data/cases.json，
// source 字段填写原帖链接供溯源。
// 5) Daily 5：按日期取最新 5 条写入 data/daily5.json。
// 6) 之后由 GitHub Actions 运行 build.mjs 并提交数据变更，
// Cloudflare 随即自动更新站点。
//
// 运行模式：
// - 有 GEMINI_API_KEY（Actions 里由 Secrets 注入）→ 正式采集。
// - 没有密钥 → 打印跳过原因并以 0 退出（不让每日工作流变红）。
// - 带 --dry-run → 只抓取并打印候选，不调用模型、不改文件。
//
// 两道人工闸门不受本脚本影响：投稿与赞助仍走 GitHub Issues → 站长审核。
// ============================================================================

import { readFileSync, writeFileSync, existsSync} from 'node:fs';
import { dirname, join} from 'node:path';
import { fileURLToPath} from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const apiKey = process.env.GEMINI_API_KEY || '';
let preferredModel = 0; // 记住上次成功的模型，后续候选优先用它

const CATEGORIES = ['办公文档', '找工作', '学习带娃', '生活管家', '做内容', '小生意', '钱与账', '文件处理'];
const TOOLS = ['ChatGPT', 'Claude', 'Manus', 'Gemini', 'Grok', 'Muse'];
const MAX_NEW_PER_DAY = 3;
const UA = 'EverydayAgentsBot/1.0 (daily public-post collector; contact via GitHub repo fanei/everyday-agents)';

// 偏编程/开发的关键词：命中则过滤（本站只收普通人日常场景）
const DEV_WORDS = ['github', 'programming', 'coding', 'developer', 'software engineer', ' api ', 'sdk', 'open source repo', 'pull request', 'debug', 'javascript', 'python script', 'leetcode', 'devops'];
const TOOL_WORDS = ['chatgpt', 'claude', 'gemini', 'grok', 'manus', 'ai agent', 'ai assistant', 'gpt-'];

function loadJson(p, fallback) {
if (!existsSync(p)) return fallback;
return JSON.parse(readFileSync(p, 'utf8'));
}

function todayShanghai() {
return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai'}).format(new Date());
}

function normalizeTitle(t) {
return String(t || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, ' ').trim();
}

function titleSimilar(a, b) {
const wa = new Set(normalizeTitle(a).split(' ').filter((w) => w.length > 2));
const wb = new Set(normalizeTitle(b).split(' ').filter((w) => w.length > 2));
if (!wa.size ||!wb.size) return false;
let hit = 0;
for (const w of wa) if (wb.has(w)) hit++;
return hit / Math.min(wa.size, wb.size) > 0.6;
}

// ---------- 1) 抓取候选 ----------

async function fetchHackerNews() {
const queries = ['ChatGPT helped me', 'ChatGPT saved me', 'used ChatGPT to', 'Claude helped me', 'AI agent workflow', 'automated my workflow AI', 'Gemini helped me', 'Grok helped me'];
const since = Math.floor(Date.now() / 1000) - 30 * 24 * 3600;
const out = [];
for (const q of queries) {
const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(q)}&tags=story&hitsPerPage=15&numericFilters=${encodeURIComponent('created_at_i>' + since)}`;
try {
const res = await fetch(url, { headers: { 'User-Agent': UA}});
if (!res.ok) continue;
const data = await res.json();
for (const h of data.hits || []) {
const link = h.url || `https://news.ycombinator.com/item?id=${h.objectID}`;
out.push({
title: h.title || '',
text: (h.story_text || '').replace(/<[^>]+>/g, ' ').slice(0, 1500),
url: link,
sourceName: 'Hacker News',
});
}
} catch { /* 单个来源失败不影响其他来源 */}
}
try {
const askUrl = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent('AI agent')}&tags=ask_hn&hitsPerPage=20&numericFilters=${encodeURIComponent('created_at_i>' + since)}`;
const res = await fetch(askUrl, { headers: { 'User-Agent': UA } });
if (res.ok) {
const data = await res.json();
for (const h of data.hits || []) {
out.push({
title: h.title || '',
text: (h.story_text || '').replace(/<[^>]+>/g, ' ').slice(0, 1500),
url: `https://news.ycombinator.com/item?id=${h.objectID}`,
sourceName: 'Hacker News Ask HN',
});
}
}
} catch { /* 补充来源失败不影响主来源 */ }
return out;
}

async function fetchReddit() {
const subs = ['ChatGPT', 'ClaudeAI', 'GeminiAI', 'grok'];
const out = [];
for (const sub of subs) {
const url = `https://www.reddit.com/r/${sub}/top.json?t=day&limit=20&raw_json=1`;
try {
const res = await fetch(url, { headers: { 'User-Agent': UA}});
if (!res.ok) continue;
const data = await res.json();
for (const child of data?.data?.children || []) {
const p = child.data || {};
if (p.stickied) continue;
out.push({
title: p.title || '',
text: String(p.selftext || '').slice(0, 1500),
url: `https://www.reddit.com${p.permalink || ''}`,
sourceName: `Reddit r/${sub}`,
});
}
} catch { /* Reddit 偶尔限流，跳过即可 */}
}
return out;
}

function looksLikeEverydayCase(c) {
const hay = `${c.title} ${c.text}`.toLowerCase();
if (c.title.length < 12) return false;
if (!TOOL_WORDS.some((w) => hay.includes(w))) return false;
if (DEV_WORDS.some((w) => hay.includes(w))) return false;
return true;
}


// 候选正文太短时，抓取链接页面的可见文字补全（供模型判断），失败则保留原样
async function enrichText(c) {
if (c.text && c.text.length > 200) return c;
try {
const ctrl = new AbortController();
const timer = setTimeout(() => ctrl.abort(), 8000);
const res = await fetch(c.url, { headers: { 'User-Agent': UA }, signal: ctrl.signal, redirect: 'follow' });
clearTimeout(timer);
if (!res.ok) return c;
const html = await res.text();
const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 4000);
if (text.length > (c.text || '').length) c.text = text;
} catch { /* 抓不到就用标题判断 */ }
return c;
}

// ---------- 2) 用 Gemini 起草一条用例 ----------

async function draftCase(candidate) {
const prompt = `你是一个中文编辑，为网站「Everyday Agents」整理用例。这个网站只收录普通人/非程序员用现成 AI Agent 办成真实事情的案例（办公、找工作、学习带娃、生活、做内容、小生意、钱与账、文件处理等日常场景），不收编程开发、工具测评、广告和纯观点帖。

下面是一篇公开帖子。请先判断：它是不是「某个真人实际用 AI Agent 办成了一件具体日常事情」的真实案例？判断标准从宽：只要帖子里有真人把一件具体日常事（哪怕很小）交给了 Agent 并得到了结果，就算合格；只有纯讨论、提问、测评、编程开发、广告才不合格。
- 如果不是（例如只是讨论、提问、测评、编程相关、信息太少），只输出 {"skip":true}
- 如果是，请用你自己的中文原创改写（不要照抄原文句子），输出一个 JSON 对象，字段如下：
{
"slug": "英文小写连字符短链，如 invoice-photos-to-expense-sheet",
"title": "中文标题，一句话说清办成了什么事，15字以内为佳",
"category": "只能从这 8 个里选一个：办公文档/找工作/学习带娃/生活管家/做内容/小生意/钱与账/文件处理",
"tool": "只能从这 6 个里选一个：ChatGPT/Claude/Manus/Gemini/Grok/Muse（按帖子里实际用的工具；帖子没明说就按最贴合的选）",
"summary": "一句话摘要，30字左右",
"what": "他们做了什么：具体步骤，2-3句",
"how": "结果如何：办成了什么、省了多少时间或效果，2-3句（帖子没说清的不要编造数字，用定性描述）",
"worth": "注意事项：容易踩的坑或需要人工核对的地方，1-2句",
"prompt": "照着做：一段可直接复制到该工具里用的中文 Prompt，把具体内容换成占位"
}
只输出 JSON，不要输出任何其他文字。

帖子标题：${candidate.title}
帖子来源：${candidate.sourceName}
帖子正文：${candidate.text || '（无正文，仅标题）'}`;

// 模型按顺序尝试：前一个被下线（404）就自动换下一个。
// 2026-12 核对：gemini-2.0-flash 已于 2026-06-01 关停、gemini-2.5-flash 于
// 2026-12-01 关停；现行免费层可用 gemini-3.5-flash-lite / gemini-3.8-flash。
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.1-flash-lite'];
let res = null;
const ordered = [...MODELS.slice(preferredModel), ...MODELS.slice(0, preferredModel)];
for (const model of ordered) {
const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
res = await fetch(url, {
method: 'POST',
headers: { 'Content-Type': 'application/json'},
body: JSON.stringify({
contents: [{ parts: [{ text: prompt}]}],
generationConfig: { temperature: 0.4, responseMimeType: 'application/json'},
}),
});
if (res.ok) { preferredModel = MODELS.indexOf(model); break; }
if ([404, 400, 429, 500, 503].includes(res.status)) {
console.log(`[collect] 模型 ${model} 暂不可用（HTTP ${res.status}），换下一个模型重试。`);
await new Promise((r) => setTimeout(r, 10000));
continue;
}
break;
}
if (!res || !res.ok) {
console.log(`[collect] Gemini 调用失败（HTTP ${res ? res.status : '无响应'}），跳过该候选。`);
return null;
}
const data = await res.json();
const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
let obj;
try { obj = JSON.parse(text);} catch { return null;}
if (!obj || obj.skip) return null;

// 严格校验：字段齐全、分类/工具在白名单内、slug 合法
const fields = ['slug', 'title', 'category', 'tool', 'summary', 'what', 'how', 'worth', 'prompt'];
for (const f of fields) if (typeof obj[f]!== 'string' ||!obj[f].trim()) return null;
if (!CATEGORIES.includes(obj.category) ||!TOOLS.includes(obj.tool)) return null;
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(obj.slug)) return null;
if (obj.prompt.length < 20 || obj.what.length < 15) return null;

return {
slug: obj.slug,
title: obj.title.trim(),
category: obj.category,
tool: obj.tool,
date: todayShanghai(),
summary: obj.summary.trim(),
what: obj.what.trim(),
how: obj.how.trim(),
worth: obj.worth.trim(),
prompt: obj.prompt.trim(),
source: candidate.url,
};
}

// ---------- 3) 主流程 ----------

async function main() {
const casesPath = join(ROOT, 'data/cases.json');
const daily5Path = join(ROOT, 'data/daily5.json');
const cases = loadJson(casesPath, []);
console.log(`[collect] 现有用例 ${cases.length} 条。`);

const raw = [...(await fetchHackerNews())]; // Reddit 对数据中心 IP 封禁严重，暂不使用
console.log(`[collect] 抓到原始候选 ${raw.length} 条。`);

const existingUrls = new Set(cases.map((c) => c.source));
const existingSlugs = new Set(cases.map((c) => c.slug));
const candidates = [];
for (const c of raw) {
if (!looksLikeEverydayCase(c)) continue;
if (existingUrls.has(c.url)) continue;
if (cases.some((e) => titleSimilar(e.title, c.title))) continue;
if (candidates.some((e) => e.url === c.url || titleSimilar(e.title, c.title))) continue;
candidates.push(c);
}
console.log(`[collect] 过滤+去重后候选 ${candidates.length} 条。`);

if (dryRun) {
for (const c of candidates.slice(0, 10)) console.log(` - [${c.sourceName}] ${c.title} (${c.url})`);
console.log('[collect] 干跑完成 ✅ 没有调用模型、没有修改文件。');
return;
}

if (!apiKey) {
console.log('[collect] 未设置 GEMINI_API_KEY，本次跳过正式采集（站长在 GitHub Secrets 添加后自动生效）。');
return;
}

const added = [];
for (const c of candidates) {
if (added.length >= MAX_NEW_PER_DAY) break;
// 免费层限速约 10 次/分钟：调用间隔 7 秒，避免触发 429
if (candidates.indexOf(c) > 0) await new Promise((r) => setTimeout(r, 7000));
await enrichText(c);
const drafted = await draftCase(c);
if (!drafted) continue;
if (existingSlugs.has(drafted.slug)) drafted.slug = `${drafted.slug}-${todayShanghai().replaceAll('-', '')}`;
existingSlugs.add(drafted.slug);
added.push(drafted);
console.log(`[collect] 新增：${drafted.title}（${drafted.tool} / ${drafted.category}）`);
}

if (!added.length) {
console.log('[collect] 今天没有合格的新用例，数据文件保持不变。');
return;
}

const merged = [...cases,...added];
writeFileSync(casesPath, JSON.stringify(merged, null, 2) + '\n');
const daily5Slugs = [...merged].sort((a, b) => (a.date < b.date? 1: -1)).slice(0, 5).map((c) => c.slug);
writeFileSync(daily5Path, JSON.stringify({ date: todayShanghai(), slugs: daily5Slugs }, null, 2) + '\n');
console.log(`[collect] 已写入 ${added.length} 条新用例，Daily 5 已更新。`);
}

main().catch((err) => {
console.error('[collect] 出错：', err);
process.exit(1);
});
