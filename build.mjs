// Everyday Agents 静态站生成器（零依赖，纯 Node.js）
// 用法：node build.mjs
// 读取 data/cases.json（和 data/daily5.json），把整站生成到 dist/ 目录。
// 生成内容：首页、用例详情页 case/<slug>.html、分类页 category/<slug>.html、
// 工具页 tool/<slug>.html、sitemap.xml、robots.txt。
// 部署到 Cloudflare Pages 时：构建命令填 `node build.mjs`，输出目录填 `dist`。

import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync} from 'node:fs';
import { dirname, join} from 'node:path';
import { fileURLToPath} from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const DIST = join(ROOT, 'dist');

// 站点正式上线后，把这里改成真实地址（例如 https://everyday-agents.faneizn.workers.dev 或自有域名）。
// 只影响 sitemap.xml 和页面里的 canonical 链接，不影响页面打开。
const SITE_URL = (process.env.SITE_URL || 'https://everyday-agents.faneizn.workers.dev').replace(/\/$/, '');
const SITE_NAME = 'Everyday Agents';
// Cloudflare Web Analytics token（免费访问统计）：站长在 Cloudflare 后台
// Analytics & Logs → Web Analytics 添加站点后获得，填在这里即可全站生效；
// 留空则不加载统计脚本。这个 token 本来就会公开出现在网页源码里，不是密钥。
const CF_ANALYTICS_TOKEN = '62e0f18472ec449bb0dcb724f88d9c8e';
const TAGLINE = '不会写代码，也能让 AI Agent 替你干活——真实的人、用现成的 Agent、办成的真实事情。看完就能照着做。';

// 固定的 8 个生活分类（顺序即首页展示顺序）
const CATEGORIES = ['办公文档', '找工作', '学习带娃', '生活管家', '做内容', '小生意', '钱与账', '文件处理'];
// 固定的 6 个被追踪的 Agent 工具
const TOOLS = ['ChatGPT', 'Claude', 'Manus', 'Gemini', 'Grok', 'Muse'];
// 赞助阶梯定价：起步价与每单涨幅（美元/周）
const SPONSOR_BASE_USD = 99;
const SPONSOR_STEP_USD = 50;
// 订阅入口（新闻信地址）。免费版用 Substack / Resend 的订阅页链接，先用站内锚点占位，上线时替换为真实链接。
const NEWSLETTER_URL = '#subscribe';

const catSlug = (name) => 'cat-' + CATEGORIES.indexOf(name);
const toolSlug = (name) => name.toLowerCase().replace(/\s+/g, '-');

function esc(s = '') {
return String(s)
.replaceAll('&', '&amp;')
.replaceAll('<', '&lt;')
.replaceAll('>', '&gt;')
.replaceAll('"', '&quot;');
}

function loadJson(rel) {
return JSON.parse(readFileSync(join(ROOT, rel), 'utf8'));
}

const cases = loadJson('data/cases.json');
let daily5 = { slugs: []};
if (existsSync(join(ROOT, 'data/daily5.json'))) daily5 = loadJson('data/daily5.json');
const daily5Slugs = Array.isArray(daily5)? daily5: (daily5.slugs || []);
const daily5Cases = daily5Slugs.map((s) => cases.find((c) => c.slug === s)).filter(Boolean);
const daily5Show = daily5Cases.length? daily5Cases: cases.slice(0, 5);

// ---------- 通用页面骨架 ----------
function page({ title, desc, path, body}) {
return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | ${SITE_NAME}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${SITE_URL}/${path}">
<style>
:root{--bg:#fffaf3;--card:#ffffff;--ink:#2b2118;--muted:#7a6a58;--line:#f0e2cf;--accent:#e8590c;--accent-soft:#fff1e6;--radius:14px}
*{box-sizing:border-box}
body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif;background:var(--bg);color:var(--ink);line-height:1.65}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}
.wrap{max-width:1020px;margin:0 auto;padding:0 18px}
header.site{border-bottom:1px solid var(--line);background:#fffdf9}
header.site.wrap{display:flex;align-items:center;gap:14px;padding-top:14px;padding-bottom:14px;flex-wrap:wrap}
.logo{font-weight:800;font-size:22px;color:var(--ink)}
.logo span{color:var(--accent)}
nav.main{display:flex;gap:16px;flex-wrap:wrap;font-size:15px}
nav.main a{color:var(--ink)}
.hero{padding:38px 0 8px}
.hero h1{font-size:32px;line-height:1.3;margin:0 0 10px}
.hero p{color:var(--muted);font-size:17px;margin:0;max-width:720px}
.stats{display:flex;gap:18px;flex-wrap:wrap;margin:18px 0 4px;color:var(--muted);font-size:14px}
.stats b{color:var(--ink);font-size:18px}
section{padding:22px 0}
h2.sec{font-size:22px;margin:0 0 6px}
p.sec-desc{color:var(--muted);margin:0 0 14px}
.controls{display:flex;gap:10px;flex-wrap:wrap;margin:14px 0}
.controls input[type=search]{flex:1 1 220px;padding:10px 14px;border:1px solid var(--line);border-radius:999px;font-size:15px;background:#fff}
.controls select{padding:10px 12px;border:1px solid var(--line);border-radius:999px;font-size:15px;background:#fff}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:14px}
.card{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:16px;display:flex;flex-direction:column;gap:8px}
.card h3{margin:0;font-size:17px;line-height:1.45}
.card h3 a{color:var(--ink)}
.card p{margin:0;color:var(--muted);font-size:14px;flex:1}
.meta{display:flex;gap:8px;flex-wrap:wrap;font-size:12px}
.tag{background:var(--accent-soft);color:var(--accent);border-radius:999px;padding:2px 10px;font-weight:600}
.tag.gray{background:#f5efe6;color:var(--muted)}
.chips{display:flex;gap:8px;flex-wrap:wrap}
.chips a{border:1px solid var(--line);background:#fff;border-radius:999px;padding:6px 14px;color:var(--ink);font-size:14px}
.chips a:hover{border-color:var(--accent);text-decoration:none}
.panel{background:var(--card);border:1px solid var(--line);border-radius:var(--radius);padding:20px}
.panel h2{margin-top:0}
.prompt{background:#2b2118;color:#ffe8d6;border-radius:10px;padding:14px 16px;white-space:pre-wrap;font-size:14px;line-height:1.7}
button.copy{border:0;background:var(--accent);color:#fff;border-radius:999px;padding:8px 18px;font-size:14px;cursor:pointer}
button.copy:active{transform:scale(.97)}
.cta-row{display:flex;gap:10px;flex-wrap:wrap;margin-top:12px}
.btn{display:inline-block;background:var(--accent);color:#fff;border-radius:999px;padding:10px 22px;font-weight:600}
.btn.ghost{background:#fff;color:var(--accent);border:1px solid var(--accent)}
.btn:hover{text-decoration:none;opacity:.92}
.price{font-size:30px;font-weight:800;color:var(--accent)}
.small{font-size:13px;color:var(--muted)}
article.case h1{font-size:28px;line-height:1.35}
article.case h2{font-size:19px;margin:26px 0 6px}
article.case p{margin:0 0 8px}
footer.site{border-top:1px solid var(--line);margin-top:30px;padding:22px 0 40px;color:var(--muted);font-size:13px}
.empty{display:none;color:var(--muted);padding:20px 0}
@media (max-width:640px){.hero h1{font-size:25px}article.case h1{font-size:23px}}
</style>
<!-- Cloudflare Web Analytics：在 Cloudflare 控制台开通 Web Analytics 后，
把下面这行脚本的 data-cf-beacon token 换成你自己的 token 即可启用（免费、无 Cookie）。
-->
${CF_ANALYTICS_TOKEN ? `<script defer src='https://static.cloudflareinsights.com/beacon.min.js' data-cf-beacon='{"token": "${CF_ANALYTICS_TOKEN}"}'></script>` : ''}
</head>
<body>
<header class="site"><div class="wrap">
<a class="logo" href="/">${SITE_NAME}<span>.</span></a>
<nav class="main">
<a href="/">全部用例</a>
<a href="/#daily5">Daily 5</a>
<a href="/#sponsor">赞助</a>
<a href="/#submit">投稿</a>
</nav>
</div></header>
<main class="wrap">
${body}
</main>
<footer class="site"><div class="wrap">
<p>${SITE_NAME} — 普通人 / 非程序员用 AI Agent 干活的真实用例目录。每天自动采集公开网络上的新用例，按统一模板原创整理；投稿与赞助均经站长人工审核后才发布。</p>
<p>本站为静态免费版：托管于 Cloudflare Pages，代码与数据在 GitHub 仓库公开。</p>
</div></footer>
</body>
</html>
`;
}

function cardHtml(c, prefix = '') {
return `<div class="card" data-title="${esc(c.title)}" data-summary="${esc(c.summary)}" data-category="${esc(c.category)}" data-tool="${esc(c.tool)}" data-prompt="${esc(c.prompt)}">
<div class="meta"><span class="tag">${esc(c.category)}</span><span class="tag gray">${esc(c.tool)}</span></div>
<h3><a href="${prefix}case/${c.slug}.html">${esc(c.title)}</a></h3>
<p>${esc(c.summary)}</p>
<div class="meta"><span>${esc(c.date || '')}</span><span>来源：${esc(c.source || '首批收录')}</span></div>
</div>`;
}

// ---------- 首页 ----------
function indexHtml() {
const catChips = CATEGORIES.map((n) => {
const count = cases.filter((c) => c.category === n).length;
return `<a href="category/${catSlug(n)}.html">${esc(n)}（${count}）</a>`;
}).join('');
const toolChips = TOOLS.map((n) => {
const count = cases.filter((c) => c.tool === n).length;
return `<a href="tool/${toolSlug(n)}.html">${esc(n)}（${count}）</a>`;
}).join('');
const catOptions = CATEGORIES.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
const toolOptions = TOOLS.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
const dailyCards = daily5Show.map((c) => cardHtml(c)).join('');
const allCards = cases.map((c) => cardHtml(c)).join('');

const body = `
<div class="hero">
<h1>不会写代码，也能让 AI Agent 替你干活</h1>
<p>${TAGLINE}</p>
<div class="stats">
<span><b>${cases.length}</b> 条真实用例</span>
<span><b>${CATEGORIES.length}</b> 个生活分类</span>
<span><b>${TOOLS.length}</b> 个免代码 Agent</span>
<span>最近更新 <b>${esc(cases.map((c) => c.date || '').sort().pop() || '')}</b></span>
</div>
</div>

<section>
<h2 class="sec">按分类逛</h2>
<div class="chips">${catChips}</div>
<h2 class="sec" style="margin-top:18px">按工具逛</h2>
<div class="chips">${toolChips}</div>
</section>

<section id="daily5">
<h2 class="sec">今日 Daily 5</h2>
<p class="sec-desc">每天从最新用例里精选 5 条，适合早上花 3 分钟看完、挑一条今天就试。订阅后可通过邮件接收（见下方订阅区）。</p>
<div class="grid">${dailyCards}</div>
</section>

<section>
<h2 class="sec">全部用例</h2>
<div class="controls">
<input type="search" id="q" placeholder="搜索：报销、简历、机票、错题……（标题、摘要、Prompt 都能搜）">
<select id="f-cat"><option value="">全部分类</option>${catOptions}</select>
<select id="f-tool"><option value="">全部工具</option>${toolOptions}</select>
</div>
<div class="grid" id="grid">${allCards}</div>
<p class="empty" id="empty">没有符合条件的用例，换个关键词试试。</p>
</section>

<section id="subscribe">
<div class="panel">
<h2>订阅 Daily 5（免费）</h2>
<p>订阅后，每个工作日早上收到一封邮件：5 条精选新用例 + 每条可直接复制的 Prompt。</p>
<p>本静态免费版不在站内保存邮箱：订阅通过我们的新闻信页面办理（Resend / Substack 托管，可随时退订）。点下面的按钮去订阅页留下邮箱即可，这里的表单只是入口说明，不会把你的邮箱发到任何地方。</p>
<form id="sub-form">
<input type="email" required placeholder="你的邮箱" style="padding:10px 14px;border:1px solid var(--line);border-radius:999px;font-size:15px;min-width:240px">
<button class="copy" type="submit">去订阅</button>
</form>
<p class="small" id="sub-msg"></p>
</div>
</section>

<section id="sponsor">
<div class="panel">
<h2>赞助这个站</h2>
<p>赞助位包含：Daily 5 邮件顶部「Sponsored by」一行（一周） + 全站底部赞助条（一周）。</p>
<p><span class="price">$${SPONSOR_BASE_USD} / 周</span> 起步价</p>
<p>阶梯规则：每卖出一单赞助，下一单涨价 $${SPONSOR_STEP_USD} / 周（第 1 单 $${SPONSOR_BASE_USD}，第 2 单 $${SPONSOR_BASE_USD + SPONSOR_STEP_USD}，以此类推）。先到先得，价格以站长确认为准。</p>
<p>所有赞助都先经站长人工审核、确认内容合适后才上线和收款，谢绝夸大宣传的产品。</p>
<div class="cta-row"><a class="btn" href="#submit">提交赞助申请</a></div>
</div>
</section>

<section id="submit">
<div class="panel">
<h2>投稿 / 赞助申请</h2>
<p>你用 Agent 办成了一件真实的事？欢迎投稿。免费版通过 GitHub Issues 表单提交（点下方按钮，在仓库的 Issues 里选对应模板填写）。</p>
<p>两道人工闸门（和本站的运营规则一致）：<b>投稿经站长逐条审核后才发布；赞助经站长批准后才上线。</b>不会自动上架任何内容。</p>
<div class="cta-row">
<a class="btn ghost" href="https://github.com/" rel="noopener">去 GitHub 提交（上线后把此链接换成仓库 Issues 地址）</a>
</div>
</div>
</section>

<script>
const q = document.getElementById('q');
const fc = document.getElementById('f-cat');
const ft = document.getElementById('f-tool');
const cards = [...document.querySelectorAll('#grid.card')];
const empty = document.getElementById('empty');
function apply(){
const kw = q.value.trim().toLowerCase();
let shown = 0;
for (const el of cards){
const hay = (el.dataset.title + ' ' + el.dataset.summary + ' ' + el.dataset.prompt + ' ' + el.dataset.category + ' ' + el.dataset.tool).toLowerCase();
const ok = (!kw || hay.includes(kw)) && (!fc.value || el.dataset.category === fc.value) && (!ft.value || el.dataset.tool === ft.value);
el.style.display = ok? '': 'none';
if (ok) shown++;
}
empty.style.display = shown? 'none': 'block';
}
[q, fc, ft].forEach(el => el.addEventListener('input', apply));
document.getElementById('sub-form').addEventListener('submit', (e) => {
e.preventDefault();
document.getElementById('sub-msg').textContent = '订阅请通过新闻信页面完成：' + '${NEWSLETTER_URL}' + '（站长上线时替换为真实订阅链接；本表单不会发送或保存你的邮箱）';
});
</script>`;
return page({ title: '普通人用 AI Agent 干活的真实用例库', desc: TAGLINE, path: '', body});
}

// ---------- 用例详情页 ----------
function caseHtml(c) {
const sourceHtml = /^https?:\/\//.test(c.source || '')
? `<a href="${esc(c.source)}" rel="noopener">查看原文</a>`
: esc(c.source || '首批收录');
const body = `
<article class="case">
<p class="meta"><span class="tag">${esc(c.category)}</span> <span class="tag gray">${esc(c.tool)}</span> <span>${esc(c.date || '')}</span></p>
<h1>${esc(c.title)}</h1>
<p>${esc(c.summary)}</p>
<h2>他们做了什么（What they did）</h2>
<p>${esc(c.what)}</p>
<h2>结果如何（How it went）</h2>
<p>${esc(c.how)}</p>
<h2>注意事项（Worth knowing）</h2>
<p>${esc(c.worth)}</p>
<h2>照着做（Try it yourself）</h2>
<p>把下面这段 Prompt 复制到 ${esc(c.tool)} 里，把里的内容换成你自己的情况就能开始：</p>
<div class="prompt" id="prompt-text">${esc(c.prompt)}</div>
<div class="cta-row"><button class="copy" id="copy-btn">复制 Prompt</button></div>
<p class="small" style="margin-top:16px">来源：${sourceHtml}</p>
<p><a href="/">← 返回全部用例</a> · <a href="../category/${catSlug(c.category)}.html">更多「${esc(c.category)}」用例</a> · <a href="../tool/${toolSlug(c.tool)}.html">更多 ${esc(c.tool)} 用例</a></p>
</article>
<script>
document.getElementById('copy-btn').addEventListener('click', async () => {
const t = document.getElementById('prompt-text').innerText;
try { await navigator.clipboard.writeText(t); document.getElementById('copy-btn').textContent = '已复制 ✓';}
catch { document.getElementById('copy-btn').textContent = '复制失败，请长按文本手动复制';}
setTimeout(() => document.getElementById('copy-btn').textContent = '复制 Prompt', 2000);
});
</script>`;
return page({ title: c.title, desc: c.summary, path: `case/${c.slug}.html`, body});
}

// ---------- 分类页 / 工具页 ----------
function listHtml({ heading, desc, items, path}) {
const cards = items.map((c) => cardHtml(c, '../')).join('');
const body = `
<div class="hero"><h1>${esc(heading)}</h1><p>${esc(desc)}</p>
<div class="stats"><span><b>${items.length}</b> 条用例</span></div></div>
<section><div class="grid">${cards || '<p>这个分类暂时还没有用例，采集流水线每天都在新增。</p>'}</div></section>
<p><a href="/">← 返回首页</a></p>`;
return page({ title: heading, desc, path, body});
}

// ---------- 生成 ----------
rmSync(DIST, { recursive: true, force: true});
mkdirSync(join(DIST, 'case'), { recursive: true});
mkdirSync(join(DIST, 'category'), { recursive: true});
mkdirSync(join(DIST, 'tool'), { recursive: true});

writeFileSync(join(DIST, 'index.html'), indexHtml());
for (const c of cases) writeFileSync(join(DIST, 'case', `${c.slug}.html`), caseHtml(c));
for (const name of CATEGORIES) {
const items = cases.filter((c) => c.category === name);
writeFileSync(join(DIST, 'category', `${catSlug(name)}.html`),
listHtml({ heading: `${name}：普通人用 Agent 办成的事`, desc: `「${name}」分类下的全部真实用例，全部零代码、看完就能照着做。`, items, path: `category/${catSlug(name)}.html`}));
}
for (const name of TOOLS) {
const items = cases.filter((c) => c.tool === name);
writeFileSync(join(DIST, 'tool', `${toolSlug(name)}.html`),
listHtml({ heading: `${name} 用例：${items.length} 个真实例子`, desc: `普通人用 ${name}（不用写代码）办成的真实事情合集。`, items, path: `tool/${toolSlug(name)}.html`}));
}

const urls = ['',...cases.map((c) => `case/${c.slug}.html`),
...CATEGORIES.map((n) => `category/${catSlug(n)}.html`),
...TOOLS.map((n) => `tool/${toolSlug(n)}.html`)];
const today = new Date().toISOString().slice(0, 10);
writeFileSync(join(DIST, 'sitemap.xml'),
`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
urls.map((u) => ` <url><loc>${SITE_URL}/${u}</loc><lastmod>${today}</lastmod></url>`).join('\n') +
`\n</urlset>\n`);
writeFileSync(join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n`);

console.log(`✅ 生成完成：首页 1 + 用例页 ${cases.length} + 分类页 ${CATEGORIES.length} + 工具页 ${TOOLS.length} + sitemap.xml + robots.txt → dist/`);
