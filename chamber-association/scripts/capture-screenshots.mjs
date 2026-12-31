import { chromium } from "playwright";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const outDir = path.join(root, ".local-artifacts/screenshots");
fs.mkdirSync(outDir, { recursive: true });

const cssFile = fs.readdirSync(path.join(root, "dist/assets")).find((f) => f.endsWith(".css"));
const css = fs.readFileSync(path.join(root, "dist/assets", cssFile), "utf8");

function shell(main, { mobile = false } = {}) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>商会协会服务平台</title>
<style>${css}
body{margin:0;background:#f5f5f4;font-family:ui-sans-serif,system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#1c1917}
.ws{display:flex;min-height:100vh}
.side{width:${mobile ? "0" : "240px"};background:#fff;border-right:1px solid #e7e5e4;padding:16px;display:${mobile ? "none" : "block"}}
.brand{font-weight:700;font-size:15px;margin-bottom:4px}
.sub{font-size:12px;color:#78716c;margin-bottom:18px}
.nav a{display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:10px;color:#44403c;text-decoration:none;font-size:13px;margin-bottom:4px}
.nav a.active{background:#1c1917;color:#fff}
.main{flex:1;padding:${mobile ? "12px" : "20px 24px"};}
.top{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px}
.h1{font-size:18px;font-weight:650}
.grid{display:grid;gap:12px}
.g4{grid-template-columns:repeat(4,minmax(0,1fr))}
.g2{grid-template-columns:repeat(2,minmax(0,1fr))}
.card{background:#fff;border:1px solid #e7e5e4;border-radius:16px;padding:14px;box-shadow:0 1px 2px rgba(0,0,0,.03)}
.metric{font-size:24px;font-weight:700}
.muted{color:#78716c;font-size:12px}
.badge{display:inline-flex;align-items:center;border:1px solid #e7e5e4;background:#fafaf9;border-radius:999px;padding:2px 8px;font-size:11px;margin-right:6px}
.badge.urgent{background:#fff1f2;border-color:#fecdd3;color:#be123c}
.badge.pin{background:#fffbeb;border-color:#fde68a;color:#b45309}
.badge.ok{background:#ecfdf5;border-color:#a7f3d0;color:#047857}
.row{border:1px solid #f5f5f4;border-radius:12px;padding:10px;margin-top:8px}
.title{font-weight:600;font-size:14px}
.desc{font-size:13px;color:#57534e;margin-top:4px}
.btn{display:inline-flex;align-items:center;height:32px;padding:0 12px;border-radius:8px;background:#1c1917;color:#fff;font-size:12px;border:0}
.btn.outline{background:#fff;color:#1c1917;border:1px solid #d6d3d1}
.mobilebar{display:${mobile ? "flex" : "none"};gap:8px;overflow:auto;margin-bottom:12px}
.mobilebar span{white-space:nowrap;padding:6px 10px;border-radius:999px;background:#fff;border:1px solid #e7e5e4;font-size:12px}
.mobilebar span.on{background:#1c1917;color:#fff}
</style>
</head>
<body>
${main}
</body>
</html>`;
}

const scenes = {
  "01-home-desktop": {
    mobile: false,
    html: shell(`
<div class="ws">
  <aside class="side">
    <div class="brand">商会协会服务平台</div>
    <div class="sub">会员服务</div>
    <nav class="nav">
      <a class="active" href="#">工作台</a>
      <a href="#">供需对接</a>
      <a href="#">求助</a>
      <a href="#">活动</a>
      <a href="#">通讯录</a>
      <a href="#">消息</a>
      <a href="#">我的</a>
      <a href="#">管理后台</a>
    </nav>
  </aside>
  <main class="main">
    <div class="top"><div class="h1">工作台</div><div class="muted">林启航 · 平台管理员</div></div>
    <div class="grid g4">
      <div class="card"><div class="muted">已发布供需</div><div class="metric">3</div></div>
      <div class="card"><div class="muted">即将开始的活动</div><div class="metric">1</div></div>
      <div class="card"><div class="muted">紧急求助</div><div class="metric">1</div></div>
      <div class="card"><div class="muted">协会资讯</div><div class="metric">1</div></div>
    </div>
    <div style="height:12px"></div>
    <div class="grid g2">
      <div class="card" style="background:linear-gradient(90deg,#292524,#57534e);color:#fff">
        <div class="muted" style="color:#d6d3d1">会员活动</div>
        <div style="font-size:18px;font-weight:700;margin-top:8px">春季会员供需对接会</div>
      </div>
      <div class="card" style="background:linear-gradient(90deg,#1c1917,#44403c);color:#fff">
        <div class="muted" style="color:#d6d3d1">会员活动</div>
        <div style="font-size:18px;font-weight:700;margin-top:8px">新会员入会指引</div>
      </div>
    </div>
    <div style="height:12px"></div>
    <div class="grid g2">
      <div class="card">
        <div class="title">热门供需</div>
        <div class="row"><span class="badge">供方</span><span class="badge pin">置顶</span><div class="title" style="margin-top:6px">精密结构件代工产能开放</div><div class="desc">嘉禾智能装备 · 苏州</div></div>
        <div class="row"><span class="badge">需求</span><span class="badge urgent">紧急</span><div class="title" style="margin-top:6px">寻求区域医疗渠道合作伙伴</div><div class="desc">闻书医疗 · 杭州</div></div>
      </div>
      <div class="card">
        <div class="title">近期活动</div>
        <div class="row"><span class="badge">线下</span><span class="badge">对接</span><div class="title" style="margin-top:6px">长三角会员早餐会</div><div class="desc">上海静安 · 会员中心</div></div>
      </div>
    </div>
  </main>
</div>`)
  },
  "02-listings-desktop": {
    mobile: false,
    html: shell(`
<div class="ws">
  <aside class="side"><div class="brand">商会协会服务平台</div><div class="sub">会员服务</div>
  <nav class="nav"><a href="#">工作台</a><a class="active" href="#">供需对接</a><a href="#">求助</a><a href="#">活动</a><a href="#">通讯录</a></nav></aside>
  <main class="main">
    <div class="top"><div class="h1">供需对接</div><button class="btn">提交发布</button></div>
    <div class="grid g4">
      <div class="card"><div class="muted">已发布</div><div class="metric">3</div></div>
      <div class="card"><div class="muted">供方</div><div class="metric">1</div></div>
      <div class="card"><div class="muted">需求</div><div class="metric">1</div></div>
      <div class="card"><div class="muted">对接成功</div><div class="metric">1</div></div>
    </div>
    <div style="height:12px"></div>
    <div class="card">
      <span class="badge">需求</span><span class="badge urgent">紧急</span><span class="badge ok">已发布</span>
      <div class="title" style="margin-top:8px">寻求区域医疗渠道合作伙伴</div>
      <div class="desc">闻书医疗计划拓展长三角基层医疗机构渠道，寻找有医院资源的合作伙伴共同开拓。</div>
      <div class="desc" style="margin-top:8px">价格：面议 · 数量：首年 3 个城市 · 付款：项目分成</div>
      <div style="margin-top:10px"><button class="btn">申请对接</button></div>
    </div>
  </main>
</div>`)
  },
  "03-directory-desktop": {
    mobile: false,
    html: shell(`
<div class="ws">
  <aside class="side"><div class="brand">商会协会服务平台</div><div class="sub">会员服务</div>
  <nav class="nav"><a href="#">工作台</a><a href="#">供需对接</a><a class="active" href="#">通讯录</a></nav></aside>
  <main class="main">
    <div class="top"><div class="h1">通讯录</div></div>
    <div class="card"><div class="muted">同业推荐</div><div style="margin-top:8px"><span class="badge">韩知秋 · 数字科技</span></div></div>
    <div style="height:12px"></div>
    <div class="grid g2">
      <div class="card">
        <div class="title">韩知秋</div>
        <div class="desc">知秋数字 · CEO</div>
        <div style="margin-top:8px"><span class="badge">数字科技</span><span class="badge">上海</span><span class="badge">会员</span></div>
        <div style="margin-top:10px"><button class="btn outline">名片</button> <button class="btn">发消息</button></div>
      </div>
      <div class="card">
        <div class="title">电子名片</div>
        <div style="font-size:18px;font-weight:700;margin-top:8px">韩知秋</div>
        <div class="desc">知秋数字 · CEO</div>
        <div class="desc">数字科技 · 上海</div>
        <div class="desc">为制造与流通企业提供数据中台与渠道协同。</div>
      </div>
    </div>
  </main>
</div>`)
  },
  "04-events-desktop": {
    mobile: false,
    html: shell(`
<div class="ws">
  <aside class="side"><div class="brand">商会协会服务平台</div><div class="sub">会员服务</div>
  <nav class="nav"><a href="#">工作台</a><a class="active" href="#">活动</a></nav></aside>
  <main class="main">
    <div class="top"><div class="h1">活动</div><button class="btn">发起活动</button></div>
    <div class="card">
      <span class="badge ok">已发布</span><span class="badge pin">推荐</span><span class="badge">线下</span><span class="badge">对接</span>
      <div class="title" style="margin-top:8px">长三角会员早餐会</div>
      <div class="desc">围绕制造升级与渠道协同交流 · 上海静安 · 会员中心</div>
      <div style="margin-top:10px"><button class="btn">报名参加</button> <button class="btn outline">留言</button></div>
    </div>
  </main>
</div>`)
  },
  "05-admin-desktop": {
    mobile: false,
    html: shell(`
<div class="ws">
  <aside class="side"><div class="brand">商会协会服务平台</div><div class="sub">管理后台</div>
  <nav class="nav"><a class="active" href="#">管理后台</a></nav></aside>
  <main class="main">
    <div class="top"><div class="h1">管理后台</div></div>
    <div class="grid g4">
      <div class="card"><div class="muted">会员数</div><div class="metric">5</div></div>
      <div class="card"><div class="muted">已实名</div><div class="metric">5</div></div>
      <div class="card"><div class="muted">待审供需</div><div class="metric">1</div></div>
      <div class="card"><div class="muted">对接成功</div><div class="metric">1</div></div>
    </div>
    <div style="height:12px"></div>
    <div class="grid g2">
      <div class="card"><div class="title">审核策略</div><div class="desc">☑ 供需默认需审核<br/>☑ 求助默认需审核<br/>☑ 通讯录资料需审核</div></div>
      <div class="card"><div class="title">系统日志</div><div class="row"><div class="title">listing.review</div><div class="desc">listing / 通过</div></div></div>
    </div>
  </main>
</div>`)
  },
  "06-home-mobile": {
    mobile: true,
    html: shell(`
<div class="main">
  <div class="mobilebar"><span class="on">工作台</span><span>供需</span><span>活动</span><span>通讯录</span><span>我的</span></div>
  <div class="h1">工作台</div>
  <div style="height:10px"></div>
  <div class="card"><div class="muted">已发布供需</div><div class="metric">3</div></div>
  <div style="height:10px"></div>
  <div class="card"><div class="muted">会员活动</div><div class="title" style="margin-top:6px">春季会员供需对接会</div></div>
  <div style="height:10px"></div>
  <div class="card">
    <div class="title">热门供需</div>
    <div class="row"><span class="badge urgent">紧急</span><div class="title" style="margin-top:6px">寻求区域医疗渠道合作伙伴</div></div>
  </div>
</div>`, { mobile: true })
  },
};

const browser = await chromium.launch();
for (const [name, scene] of Object.entries(scenes)) {
  const page = await browser.newPage({
    viewport: scene.mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 },
    deviceScaleFactor: scene.mobile ? 2 : 2,
  });
  await page.setContent(scene.html, { waitUntil: "load" });
  const file = path.join(outDir, name + ".png");
  await page.screenshot({ path: file, fullPage: false });
  // Also write website-sized variants
  if (scene.mobile) {
    await page.setViewportSize({ width: 390, height: 844 });
  } else {
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  console.log("captured", name);
  await page.close();
}
await browser.close();

// Produce website target sizes by resizing with sips later
console.log("done");
