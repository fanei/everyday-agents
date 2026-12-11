// Everyday Agents 每日采集脚本（正式版 v4（扩源版））
// ============================================================================
// 每天自动从公开网络收集「普通人 / 非程序员用 AI Agent 办成的真实事情」，
// 整理成站内统一模板，追加到 data/cases.json，并重选 Daily 5。
//
// 流水线：
// 1) 抓取候选：Hacker News 公开搜索接口（故事 + Ask HN + 评论，免密钥）。
//    评论里常有真人分享「我用 ChatGPT 办成了某件日常事」，是故事帖之外
//    最贴近本站定位的来源。只收真人实际办成事的帖子；偏编程/开发的
//    内容直接过滤，保持本站「普通人 / 非程序员」定位。
// 2) 排序：按「像真人日常案例」的程度给候选打分（正文长度、第一人称、
//    具体日常词），先评估最有希望的，最多评估 70 条（免费额度约 250 次/天）。
//    打分以「完成式叙述」（I used X to / helped me 等）为最强信号，
//    没有完成式叙述的候选分数封顶，避免长篇观点帖挤占评估名额。
// 3) 去重：按来源链接 + 标题相似度与 data/cases.json 比对。
// 4) 起草：把候选发给 Gemini 免费层 API（密钥从环境变量 GEMINI_API_KEY
//    读取，由 GitHub Secrets 注入），按固定 JSON 模板产出一条新用例。
//    原创改写，不照抄原帖文字；不是真实日常用例的，模型返回 skip 丢弃。
//    遇到 429/500/503 这类临时错误：同模型退避重试一次，再换下一个模型；
//    记住上次成功的模型，后续优先用它。
// 5) 入库：每天最多新增 5 条。每新增一条就立刻写回数据文件（增量保存），
//    这样即使后面超时或出错，已采到的也不会丢。
// 6) 时间预算：开始评估新候选前若已运行超过 20 分钟则停下收尾，
//    保证工作流在合理时间内结束、提交步骤能跑到。
// 7) Daily 5：按日期取最新 5 条写入 data/daily5.json。
// 8) 之后由 GitHub Actions 运行 build.mjs 并提交数据变更，
//    Cloudflare 随即自动更新站点。
//
// 运行模式：
// - 有 GEMINI_API_KEY（Actions 里由 Secrets 注入）→ 正式采集。
// - 没有密钥 → 打印跳过原因并以 0 退出（不让每日工作流变红）。
// - 带 --dry-run → 只抓取、排序并打印候选，不调用模型、不改文件。
//
// 两道人工闸门不受本脚本影响：投稿与赞助仍走 GitHub Issues → 站长审核。
// ============================================================================

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const apiKey = process.env.GEMINI_API_KEY || '';
let preferredModel = 0; // 记住上次成功的模型，后续候选优先用它

const CATEGORIES = ['办公文档', '找工作', '学习带娃', '生活管家', '做内容', '小生意', '钱与账', '文件处理'];
const TOOLS = ['ChatGPT', 'Claude', 'Manus', 'Gemini', 'Grok', 'Muse'];
const MAX_NEW_PER_DAY = 5; // 每天最多新增 5 条（站长要求提高产量）
const MAX_EVAL_PER_DAY = 90; // 每天最多评估的候选数（免费额度约 250 次/天，留足重试余量）
const TIME_BUDGET_MS = 25 * 60 * 1000; // 超过则不再开始评估新候选（公开仓库 Actions 免费不限分钟）
const UA = 'EverydayAgentsBot/1.0 (daily public-post collector; contact via GitHub repo fanei/everyday-agents)';

// 偏编程/开发的关键词：命中则过滤（本站只收普通人日常场景）
const DEV_WORDS = ['github', 'programming', 'coding', 'developer', 'software engineer', ' api ', 'sdk', 'open source repo', 'pull request', 'debug', 'javascript', 'python script', 'leetcode', 'devops', 'claude code', 'vibecod', 'vibe cod', 'coding agent', 'copilot', 'codex', 'cursor ai'];
const TOOL_WORDS = ['chatgpt', 'claude', 'gemini', 'grok', 'manus', 'ai agent', 'ai assistant', 'gpt-'];
// 日常生活信号词：命中越多越像真人日常案例（用于候选排序）
const EVERYDAY_WORDS = ['spreadsheet', 'invoice', 'resume', 'cv ', 'meal', 'recipe', 'shopping', 'budget', 'expense', 'email', 'meeting', 'homework', 'kids', 'mom', 'wife', 'husband', 'family', 'trip', 'travel', 'flight', 'contract', 'tax', 'bill', 'rent', 'job', 'interview', 'notes', 'pdf', 'photo', 'receipt', 'subscription', 'calendar', 'workout', 'diet', 'gift', 'wedding', 'school', 'teacher', 'small business', 'shop', 'customer', 'landlord', 'refund', 'grandma', 'grandmother', 'parents', 'elderly', 'negotiate', 'insurance', 'mortgage', 'visa', 'passport', 'doctor', 'dentist', 'vet', 'dog', 'cat'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadJson(p, fallback) {
  if (!existsSync(p)) return fallback;
  return JSON.parse(readFileSync(p, 'utf8'));
}

// 每次正式运行都写一份运行记录到 data/last-run.json（哪怕零产出），
// 工作流据此每次都会提交，站长/Muse 可从提交记录直接看出「跑没跑、采了几条」。
function writeLastRun(obj) {
  try {
    writeFileSync(join(ROOT, 'data', 'last-run.json'), JSON.stringify({ ranAt: new Date().toISOString(), date: todayShanghai(), ...obj }, null, 2) + '\n');
  } catch { /* 记录写失败不影响采集本身 */ }
}

function todayShanghai() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date());
}

function normalizeTitle(t) {
  return String(t || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g, ' ').trim();
}

function titleSimilar(a, b) {
  const wa = new Set(normalizeTitle(a).split(' ').filter((w) => w.length > 2));
  const wb = new Set(normalizeTitle(b).split(' ').filter((w) => w.length > 2));
  if (!wa.size || !wb.size) return false;
  let hit = 0;
  for (const w of wa) if (wb.has(w)) hit++;
  return hit / Math.min(wa.size, wb.size) > 0.6;
}

function stripHtml(s) {
  return String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

// ---------- 1) 抓取候选 ----------

async function hnSearch(query, tags, hitsPerPage, since) {
  const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=${tags}&hitsPerPage=${hitsPerPage}&numericFilters=${encodeURIComponent('created_at_i>' + since)}`;
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) return [];
  const data = await res.json();
  return data.hits || [];
}

async function fetchHackerNews() {
  const since = Math.floor(Date.now() / 1000) - 120 * 24 * 3600; // 近 120 天：日常案例不怕旧（去重防重复），排序给新帖加分，旧帖作后备池（v4 扩源）
  const out = [];

  // 故事帖：标题里带「helped me / used ... to」这类真人叙述的优先
  const storyQueries = ['ChatGPT helped me', 'ChatGPT saved me', 'used ChatGPT to', 'Claude helped me', 'AI agent workflow', 'automated my workflow AI', 'Gemini helped me', 'Grok helped me', 'AI helped me', 'I used AI to', 'ChatGPT planned', 'AI agent booked', 'used Claude to write', 'ChatGPT for my family', 'AI tutor', 'Manus agent task', 'ChatGPT for my business', 'AI for my small business', 'ChatGPT wedding', 'AI meal planner', 'ChatGPT tax', 'AI helped my mom', 'ChatGPT landlord', 'AI negotiate', 'ChatGPT itinerary help', 'AI for my parents', 'Claude for my family', 'Gemini trip planner'];
  for (const q of storyQueries) {
    try {
      for (const h of await hnSearch(q, 'story', 20, since)) {
        out.push({
          title: h.title || '',
          text: stripHtml(h.story_text).slice(0, 1500),
          url: h.url || `https://news.ycombinator.com/item?id=${h.objectID}`,
          createdAt: h.created_at_i || 0,
          sourceName: 'Hacker News',
        });
      }
    } catch { /* 单个来源失败不影响其他来源 */ }
  }

  // Ask HN：真人提问/分享里常有日常用法
  try {
    for (const h of await hnSearch('AI agent', 'ask_hn', 30, since)) {
      out.push({
        title: h.title || '',
        text: stripHtml(h.story_text).slice(0, 1500),
        url: `https://news.ycombinator.com/item?id=${h.objectID}`,
        createdAt: h.created_at_i || 0,
        sourceName: 'Hacker News Ask HN',
      });
    }
  } catch { /* 补充来源失败不影响主来源 */ }

  // 评论：真人在评论里讲「我用 X 办成了某事」，正文即案例本身
  const commentQueries = ['I used ChatGPT to', 'ChatGPT helped me', 'I used Claude to', 'used AI to', 'AI saved me', 'my mom ChatGPT', 'ChatGPT for my', 'ChatGPT spreadsheet', 'ChatGPT resume', 'Claude helped me write', 'Gemini helped me', 'AI agent for my', 'ChatGPT meal plan', 'ChatGPT budget', 'used Claude to', 'my wife ChatGPT', 'ChatGPT homework', 'ChatGPT contract', 'my dad ChatGPT', 'my parents ChatGPT', 'ChatGPT helped my', 'AI planned my trip', 'used Gemini to', 'ChatGPT translated', 'AI helped me write', 'ChatGPT itinerary', 'my kid ChatGPT', 'ChatGPT cover letter', 'AI booked my', 'my grandmother ChatGPT', 'my grandma AI', 'ChatGPT helped my mom', 'ChatGPT helped my dad', 'AI helped my parents', 'ChatGPT wedding speech', 'AI gift ideas', 'ChatGPT workout plan', 'AI diet plan', 'ChatGPT tax return', 'AI refund', 'ChatGPT landlord email', 'Claude spreadsheet', 'Gemini spreadsheet', 'Claude resume', 'Gemini itinerary', 'Grok helped me', 'AI for my business', 'ChatGPT small business', 'ChatGPT recipe', 'AI homework help', 'ChatGPT study plan', 'Claude meal plan', 'ChatGPT insurance', 'AI visa application'];
  for (const q of commentQueries) {
    try {
      for (const h of await hnSearch(q, 'comment', 20, since)) {
        const text = stripHtml(h.comment_text).slice(0, 1500);
        if (text.length < 80) continue; // 太短的评论没有案例信息
        out.push({
          title: (h.story_title || text.slice(0, 60)).trim(),
          text,
          url: `https://news.ycombinator.com/item?id=${h.objectID}`,
          createdAt: h.created_at_i || 0,
          sourceName: 'Hacker News 评论',
        });
      }
    } catch { /* 评论来源失败不影响其他来源 */ }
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

// 候选打分：越像「真人把日常事交给 Agent 办成」分越高，优先评估
// 关键信号是「完成式叙述」：I used X to / helped me / saved me / I asked ... to
// 这类句式；长篇观点帖即使有第一人称和日常词，也不是案例，要压下去。
const DONE_PATTERNS = [
  /\bi (used|asked|got)\b[^.]{0,50}\b(chatgpt|claude|gemini|grok|manus)\b/i,
  /\b(chatgpt|claude|gemini|grok|manus)\b[^.]{0,40}\b(helped|saved|wrote|made|generated|created|planned|drafted|summarized|summarised|translated|organized|organised|booked|found)\b/i,
  /\b(helped me|saved me)\b/i,
  /\bi use (ai|chatgpt|claude|gemini|grok)\b[^.]{0,40}\bto\b/i,
  /\b(successfully used|used an agent|agent helped)\b[\s\S]{0,80}\b(booked|planned|trip|flight|hotel|table|dinner)\b/i,
  /\b(meal plan|spreadsheet|resume|budget|itinerary|shopping list)\b[^.]{0,40}\b(chatgpt|claude|gemini|ai)\b/i,
];
const OPINION_WORDS = ['i think', 'i believe', 'should be', 'in my opinion', 'the problem with', 'will replace', 'is going to', 'the future of', 'regulation', 'society', 'politics', 'election', 'starship', 'spacex', 'openai trails', 'revenue'];
function candidateScore(c) {
  const hay = `${c.title} ${c.text}`.toLowerCase();
  const text = (c.text || '').toLowerCase();
  let score = 0;
  score += Math.min((c.text || '').length, 1500) / 200; // 有正文可判断（权重降低，长帖不再占便宜）
  if (/\b(i|my|we|our)\b/.test(hay)) score += 2; // 第一人称真人叙述
  for (const w of EVERYDAY_WORDS) if (hay.includes(w)) score += 1;
  if (c.sourceName.includes('评论')) score += 1; // 评论多为亲身经历
  // 新鲜度加分（v4）：窗口放宽到 120 天后，新帖优先、旧帖作后备
  if (c.createdAt) {
    const ageDays = (Date.now() / 1000 - c.createdAt) / 86400;
    if (ageDays < 7) score += 3; else if (ageDays < 30) score += 2; else if (ageDays < 60) score += 1;
  }
  for (const p of DONE_PATTERNS) if (p.test(text)) score += 6; // 完成式叙述：最强信号
  for (const w of OPINION_WORDS) if (hay.includes(w)) score -= 3; // 观点/新闻帖压下去
  if (/\b(i agree|i disagree|i think|i believe|in my opinion|honestly,? the whole)\b/.test(text)) score -= 8;
  if (/\bi used to\b/.test(text)) score -= 5; // 「以前用过」是习惯回忆，不是办成事的案例 // 纯表态评论不是案例
  if (/^show hn/i.test(c.title)) score -= 4; // Show HN 多为开发者自荐产品
  if (/\b(self-host|local model|open weights|fine-tun|llama|ollama)\b/.test(hay)) score -= 4; // 本地模型折腾偏技术
  // 分层封顶：没有完成式叙述的候选，分数再高也不进第一梯队，
  // 避免长篇观点帖靠日常词堆分挤占评估名额（2026-12-10 干跑实测的教训）
  const hasDone = DONE_PATTERNS.some((p) => p.test(text));
  if (!hasDone) score = Math.min(score, 8);
  return score;
}

// 候选正文太短时，抓取链接页面的可见文字补全（供模型判断），失败则保留原样
async function enrichText(c) {
  if (c.text && c.text.length > 200) return c;
  if (!/^https?:\/\//.test(c.url)) return c;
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

// 返回 { status: 'ok'|'skip'|'error'|'invalid', case? }
async function draftCase(candidate, stats) {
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

  // 模型按顺序尝试：临时错误（429/500/503）同模型退避重试一次，再换下一个；
  // 模型被下线（404/400）直接换下一个。
  // 2026-12 核对：gemini-2.0-flash 已于 2026-06-01 关停、gemini-2.5-flash 于
  // 2026-12-01 关停；现行免费层可用 gemini-3.5-flash-lite / gemini-3.8-flash。
  const MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']; // 3.8 判断与写作质量更好，放首位；503 时自动退避换模型
  const ordered = [...MODELS.slice(preferredModel), ...MODELS.slice(0, preferredModel)];
  let res = null;
  outer:
  for (const model of ordered) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.4, responseMimeType: 'application/json' },
          }),
        });
      } catch (err) {
        console.log(`[collect] 模型 ${model} 网络错误（${err.message}），退避后重试。`);
        stats.modelErrors++;
        await sleep(15000);
        continue;
      }
      if (res.ok) { preferredModel = MODELS.indexOf(model); break outer; }
      if ([429, 500, 503].includes(res.status)) {
        console.log(`[collect] 模型 ${model} 暂不可用（HTTP ${res.status}），${attempt === 0 ? '退避重试一次' : '换下一个模型'}。`);
        stats.modelErrors++;
        await sleep(attempt === 0 ? 20000 : 10000);
        continue;
      }
      if ([404, 400].includes(res.status)) {
        console.log(`[collect] 模型 ${model} 不可用（HTTP ${res.status}），换下一个模型。`);
        stats.modelErrors++;
        break; // 换下一个模型
      }
      break outer; // 其他状态码（如 401/403 密钥问题）重试也没用
    }
  }
  if (!res || !res.ok) {
    console.log(`[collect] Gemini 调用失败（HTTP ${res ? res.status : '无响应'}），跳过该候选。`);
    return { status: 'error' };
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  let obj;
  try { obj = JSON.parse(text); } catch { return { status: 'invalid' }; }
  if (!obj || obj.skip) return { status: 'skip' };

  // 严格校验：字段齐全、分类/工具在白名单内、slug 合法
  const fields = ['slug', 'title', 'category', 'tool', 'summary', 'what', 'how', 'worth', 'prompt'];
  for (const f of fields) if (typeof obj[f] !== 'string' || !obj[f].trim()) return { status: 'invalid' };
  if (!CATEGORIES.includes(obj.category) || !TOOLS.includes(obj.tool)) return { status: 'invalid' };
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(obj.slug)) return { status: 'invalid' };
  if (obj.prompt.length < 20 || obj.what.length < 15) return { status: 'invalid' };

  return {
    status: 'ok',
    case: {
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
    },
  };
}

// ---------- 3) 主流程 ----------

function saveProgress(casesPath, daily5Path, cases) {
  writeFileSync(casesPath, JSON.stringify(cases, null, 2) + '\n');
  const daily5Slugs = [...cases].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5).map((c) => c.slug);
  writeFileSync(daily5Path, JSON.stringify({ date: todayShanghai(), slugs: daily5Slugs }, null, 2) + '\n');
}

async function main() {
  const startedAt = Date.now();
  const casesPath = join(ROOT, 'data/cases.json');
  const daily5Path = join(ROOT, 'data/daily5.json');
  const cases = loadJson(casesPath, []);
  console.log(`[collect] 现有用例 ${cases.length} 条。`);

  const raw = await fetchHackerNews(); // Reddit 对数据中心 IP 封禁严重，暂不使用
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
  candidates.sort((a, b) => candidateScore(b) - candidateScore(a));
  console.log(`[collect] 过滤+去重后候选 ${candidates.length} 条（已按日常案例可能性排序）。`);

  if (dryRun) {
    for (const c of candidates.slice(0, 15)) console.log(` - [${c.sourceName}] (分 ${candidateScore(c).toFixed(1)}) ${c.title} (${c.url})\n   ${(c.text || '').slice(0, 160)}`);
    console.log('[collect] 干跑完成 ✅ 没有调用模型、没有修改文件。');
    return;
  }

  if (!apiKey) {
    console.log('[collect] 未设置 GEMINI_API_KEY，本次跳过正式采集（站长在 GitHub Secrets 添加后自动生效）。');
    writeLastRun({ status: 'skipped-no-key', candidates: candidates.length, added: 0 });
    return;
  }

  const stats = { evaluated: 0, skipped: 0, modelErrors: 0, invalid: 0 };
  const added = [];
  for (const c of candidates) {
    if (added.length >= MAX_NEW_PER_DAY) break;
    if (stats.evaluated >= MAX_EVAL_PER_DAY) { console.log('[collect] 已达今日评估上限，收尾。'); break; }
    if (Date.now() - startedAt > TIME_BUDGET_MS) { console.log('[collect] 已超时间预算，收尾（已采到的已保存）。'); break; }
    // 免费层限速约 10 次/分钟：调用间隔 7 秒，避免触发 429
    if (stats.evaluated > 0) await sleep(7000);
    await enrichText(c);
    stats.evaluated++;
    const r = await draftCase(c, stats);
    if (r.status === 'skip') { stats.skipped++; continue; }
    if (r.status === 'invalid') { stats.invalid++; continue; }
    if (r.status !== 'ok') continue; // error 已在 draftCase 里计数
    const drafted = r.case;
    if (existingSlugs.has(drafted.slug)) drafted.slug = `${drafted.slug}-${todayShanghai().replaceAll('-', '')}`;
    existingSlugs.add(drafted.slug);
    cases.push(drafted);
    added.push(drafted);
    saveProgress(casesPath, daily5Path, cases); // 增量保存：后面出错也不丢
    console.log(`[collect] 新增并已保存：${drafted.title}（${drafted.tool} / ${drafted.category}）`);
  }

  console.log(`[collect] 本次汇总：评估 ${stats.evaluated} 条，模型判不合格 ${stats.skipped} 条，模型错误 ${stats.modelErrors} 次，格式不合格 ${stats.invalid} 条，新增 ${added.length} 条。`);
  writeLastRun({ status: 'ok', candidates: candidates.length, evaluated: stats.evaluated, skipped: stats.skipped, modelErrors: stats.modelErrors, invalid: stats.invalid, added: added.length, addedTitles: added.map((a) => a.title) });
  if (!added.length) console.log('[collect] 今天没有合格的新用例，数据文件保持不变。');
}

main().catch((err) => {
  console.error('[collect] 出错：', err);
  process.exit(1);
});
