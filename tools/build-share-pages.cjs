#!/usr/bin/env node
/**
 * build-share-pages.cjs
 * ---------------------------------------------------------------------------
 * สร้างไฟล์ static สำหรับ "แชร์ผลสุ่มเมนูลง Facebook" (ไม่ต้องมี backend):
 *   og/<id>.jpg        รูปการ์ดผลสุ่ม 1200x630 ต่อ 1 เมนู  (รูปที่ FB แสดงในโพสต์)
 *   og/default.jpg     รูปการ์ดกลาง (ใช้กับลิงก์หน้าแรก / เมนูที่ผู้ใช้เพิ่มเอง)
 *   share/<id>.html    หน้า landing ที่มี OG tags ของเมนูนั้น แล้ว redirect เข้าเกม
 *   share/manifest.json  { "<ชื่อเมนู>": "<id>" } ให้ index.html ใช้ตัดสินใจ
 * และอัปเดตบล็อก OG ใน index.html (ระหว่าง <!-- OG:BEGIN --> และ <!-- OG:END -->)
 *
 * วิธีใช้:
 *   SITE_URL=https://your-domain.example/ node tools/build-share-pages.cjs
 *   (ถ้าเว็บอยู่ใต้ sub-path เช่น https://x.github.io/kinraidee-party/ ให้ใส่ path ให้ครบ)
 *
 * ต้องมี Playwright + Chromium (global) และฟอนต์ Noto Color Emoji ในเครื่อง
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const { chromium } = require('playwright');

const ROOT = path.resolve(__dirname, '..');
const INDEX_FILE = path.join(ROOT, 'index.html');
const OG_DIR = path.join(ROOT, 'og');
const SHARE_DIR = path.join(ROOT, 'share');
const FONT_DIR = path.join(__dirname, 'fonts');

const DEFAULT_SITE_URL = 'https://kinraidee-party.web.app/';
const SITE_URL = (process.env.SITE_URL || DEFAULT_SITE_URL).replace(/\/*$/, '/');
if (!/^https?:\/\//.test(SITE_URL)) {
    console.error('SITE_URL ต้องขึ้นต้นด้วย http:// หรือ https://');
    process.exit(1);
}

const CAT_LABELS = {
    noodle: 'เมนูเส้น', rice: 'ข้าวตามสั่ง', north: 'อาหารเหนือ',
    isan: 'อาหารอีสาน', south: 'อาหารใต้', central: 'อาหารกลาง'
};

// ---------- 1) อ่านรายการเมนูจาก index.html (single source of truth) ----------
function loadMenus(html) {
    const start = html.indexOf('const INITIAL_FOOD_MENU = [');
    const end = html.indexOf('function loadMenuLibrary');
    if (start < 0 || end < 0) throw new Error('ไม่พบ INITIAL_FOOD_MENU / loadMenuLibrary ใน index.html');
    const snippet = html.slice(start, end);
    const ctx = {};
    vm.createContext(ctx);
    vm.runInContext(`${snippet}\nresult = FULL_DEFAULT_DB.filter(m => isCleanMenu(m.name));`, ctx);
    return ctx.result;
}

function menuId(name) {
    return crypto.createHash('sha1').update(name, 'utf8').digest('hex').slice(0, 10);
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// ฝังเป็น JSON ใน <script> อย่างปลอดภัย
const jsonForScript = (v) => JSON.stringify(v).replace(/</g, '\\u003c').split(String.fromCharCode(0x2028)).join('\\u2028').split(String.fromCharCode(0x2029)).join('\\u2029');

// ---------- 2) เทมเพลตรูปการ์ด 1200x630 ----------
function fontCss() {
    const face = (family, file, weight, range) => {
        const b64 = fs.readFileSync(path.join(FONT_DIR, file)).toString('base64');
        return `@font-face{font-family:'${family}';font-weight:${weight};src:url(data:font/woff2;base64,${b64}) format('woff2');${range ? `unicode-range:${range};` : ''}}`;
    };
    const thai = 'U+0E01-0E5B,U+200B-200D,U+25CC';
    return [
        face('PromptX', 'prompt-thai-700-normal.woff2', 700, thai),
        face('PromptX', 'prompt-thai-800-normal.woff2', 800, thai),
        face('PromptX', 'prompt-latin-700-normal.woff2', 700, 'U+0000-00FF,U+2000-206F'),
        face('PromptX', 'prompt-latin-800-normal.woff2', 800, 'U+0000-00FF,U+2000-206F'),
        face('FredokaX', 'fredoka-latin-700-normal.woff2', 700)
    ].join('\n');
}

const CAT_SVG = `<svg viewBox="0 0 64 64" width="84" height="84">
<polygon points="14,26 18,10 30,20" fill="#FF9E44"/><polygon points="50,26 46,10 34,20" fill="#FF9E44"/>
<polygon points="17,24 19,14 27,20" fill="#FFB6C1"/><polygon points="47,24 45,14 37,20" fill="#FFB6C1"/>
<ellipse cx="32" cy="36" rx="22" ry="19" fill="#FFB347"/><ellipse cx="32" cy="41" rx="14" ry="11" fill="#FFF7E6"/>
<circle cx="24" cy="33" r="3.2" fill="#2D264B"/><circle cx="40" cy="33" r="3.2" fill="#2D264B"/>
<circle cx="25" cy="32" r="1.1" fill="#fff"/><circle cx="41" cy="32" r="1.1" fill="#fff"/>
<ellipse cx="18" cy="39" rx="3.5" ry="2" fill="#FF85A1" opacity=".7"/><ellipse cx="46" cy="39" rx="3.5" ry="2" fill="#FF85A1" opacity=".7"/>
<polygon points="30,37 34,37 32,39.5" fill="#FF6B9D"/>
<path d="M28,41 Q32,44 32,40 Q32,44 36,41" stroke="#2D264B" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`;

function nameFontSize(name) {
    const n = Array.from(name).length;
    if (n <= 16) return 76;
    if (n <= 26) return 62;
    if (n <= 36) return 52;
    return 44;
}

function cardHtml(food) {
    const catLabel = food ? (CAT_LABELS[food.cat] || 'เมนูเด็ด') : '';
    const body = food ? `
        <div class="left"><div class="circle"><span class="emoji">${esc(food.emoji || '🍱')}</span></div></div>
        <div class="right">
            <span class="badge">🎉 เหมียวสุ่มได้เมนูนี้!</span>
            <h1 style="font-size:${nameFontSize(food.name)}px">${esc(food.name)}</h1>
            <p class="tag">${esc(food.tag || 'มื้อนี้อร่อยฟินแน่นอนเหมียว!')}</p>
            <div class="pills"><span class="price">ราคาประมาณ ฿${esc(food.price || 60)}</span><span class="cat">${esc(catLabel)}</span></div>
        </div>`
        : `
        <div class="left"><div class="circle"><span class="emoji">🍜</span></div></div>
        <div class="right">
            <span class="badge">⭐ เมนูเด็ด 250+ เมนู</span>
            <h1 style="font-size:74px">วันนี้กินไรดี?</h1>
            <p class="tag">หมุนวงล้อสุ่มเมนู หรือเปิดตี้สั่งข้าวกับเพื่อน พร้อมสรุปบิล QR พร้อมเพย์</p>
            <div class="pills"><span class="price">เล่นฟรี ไม่ต้องสมัคร</span></div>
        </div>`;
    return `<!doctype html><html><head><meta charset="utf-8"><style>
${fontCss()}
*{box-sizing:border-box;margin:0;padding:0}
body{width:1200px;height:630px;overflow:hidden;font-family:'PromptX','Noto Sans Thai','Noto Color Emoji',sans-serif;color:#2D264B;
background:linear-gradient(135deg,#72C2FF 0%,#CFEAFF 45%,#FFE0F0 80%,#E6DCFF 100%);position:relative}
.b{position:absolute;border-radius:50%}
.brand{position:absolute;left:48px;top:30px;display:flex;align-items:center;gap:14px}
.brand span{font-family:'FredokaX','PromptX',sans-serif;font-weight:700;font-size:44px;color:#FFE64D;-webkit-text-stroke:9px #7A1C42;paint-order:stroke fill;letter-spacing:.5px}
.main{position:absolute;left:48px;right:48px;top:140px;height:380px;background:rgba(255,255,255,.93);border:6px solid #fff;border-radius:48px;
box-shadow:0 18px 40px -8px rgba(45,38,75,.3),0 8px 0 rgba(212,202,245,.9);display:flex;align-items:center;padding:0 48px 0 44px;gap:44px}
.left{flex:none}
.circle{width:290px;height:290px;border-radius:50%;background:radial-gradient(circle at 30% 25%,#fff 0%,#FFF3C4 55%,#FFD86B 100%);border:8px solid #FFE047;
box-shadow:inset 0 -12px 0 rgba(224,159,0,.25),0 10px 0 #E09F00;display:flex;align-items:center;justify-content:center}
.emoji{font-family:'Noto Color Emoji',sans-serif;font-size:160px;line-height:1}
.right{flex:1;min-width:0}
.badge{display:inline-block;background:#FFE047;color:#5C3800;font-weight:800;font-size:26px;padding:4px 22px;border-radius:999px;border:3px solid #fff;box-shadow:0 3px 0 #D49200}
h1{font-weight:800;line-height:1.18;margin:14px 0 8px;overflow:hidden;text-wrap:balance;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical}
.tag{text-wrap:balance;font-weight:700;font-size:28px;color:#7A3B5E;line-height:1.3;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.pills{margin-top:16px;display:flex;gap:12px}
.price{background:#FFF0F6;color:#E84374;border:3px solid #FFC2DA;font-weight:800;font-size:27px;padding:2px 22px;border-radius:999px}
.cat{background:#F2EEFF;color:#673AB7;border:3px solid #D8CCFF;font-weight:800;font-size:27px;padding:2px 22px;border-radius:999px}
.cta{position:absolute;left:48px;right:48px;bottom:26px;height:64px;border-radius:32px;background:linear-gradient(180deg,#5CE673,#38C952);color:#fff;
font-weight:800;font-size:32px;display:flex;align-items:center;justify-content:center;box-shadow:0 6px 0 #229637;text-shadow:0 2px 2px rgba(0,0,0,.2)}
</style></head><body>
<div class="b" style="left:-60px;top:380px;width:260px;height:260px;background:rgba(255,126,179,.2)"></div>
<div class="b" style="right:-50px;top:-40px;width:240px;height:240px;background:rgba(255,230,77,.28)"></div>
<div class="b" style="right:120px;bottom:-70px;width:200px;height:200px;background:rgba(155,107,255,.2)"></div>
<div class="brand">${CAT_SVG}<span>KIN-RAI-DEE • กินไรดี?</span></div>
<div class="main">${body}</div>
<div class="cta">👉 กดลิงก์เพื่อสุ่มเมนูแข่งกัน / เปิดตี้สั่งข้าวกับเพื่อนเลย!</div>
</body></html>`;
}

// ---------- 3) หน้า landing ต่อเมนู ----------
function sharePageHtml(food, id) {
    const title = `🎉 เหมียวสุ่มได้ "${food.name}" ${food.emoji || ''} | กินไรดี? ตี้สั่งข้าว`;
    const desc = `${food.tag || 'มื้อนี้อร่อยฟินแน่นอน!'} — กดลิงก์เพื่อสุ่มเมนูแข่งกัน หรือเปิดตี้สั่งข้าวกับเพื่อนได้เลย`;
    const img = `${SITE_URL}og/${id}.jpg`;
    // หมายเหตุ: ไม่ใส่ og:url โดยตั้งใจ เพื่อให้ FB ใช้ URL ที่ถูกแชร์จริง (รวม ?room= ที่ติดมา) ไม่ถูก canonical ตัดทิ้ง
    return `<!DOCTYPE html>
<html lang="th">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="กินไรดี? ตี้สั่งข้าว">
<meta property="og:locale" content="th_TH">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(img)}">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${esc(`ผลสุ่มเมนู ${food.name}`)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(img)}">
<style>body{font-family:system-ui,'Prompt',sans-serif;background:#CFEAFF;color:#2D264B;display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center;margin:0;padding:16px}a{color:#E84374;font-weight:700}</style>
</head>
<body>
<div><div style="font-size:64px">${esc(food.emoji || '🍱')}</div>
<h1 style="font-size:22px;margin:8px 0">${esc(food.name)}</h1>
<p>กำลังพาไปเล่น… <a id="go" href="../index.html">กดที่นี่ถ้าไม่ไปเอง</a></p></div>
<script>
(function () {
  // ส่งต่อเข้าเกมพร้อมผลสุ่ม; รับต่อเฉพาะ room/group จาก query (กันพารามิเตอร์แปลกปลอม)
  var food = ${jsonForScript({ name: food.name, emoji: food.emoji || '', cat: food.cat || '' })};
  var incoming = new URLSearchParams(location.search);
  var out = new URLSearchParams();
  ['room', 'group'].forEach(function (k) { if (incoming.get(k)) out.set(k, incoming.get(k)); });
  out.set('result', food.name);
  if (food.emoji) out.set('emoji', food.emoji);
  if (food.cat) out.set('cat', food.cat);
  var target = '../index.html?' + out.toString() + location.hash;
  document.getElementById('go').setAttribute('href', target);
  location.replace(target);
})();
</script>
</body>
</html>
`;
}

// ---------- 4) บล็อก OG ของหน้าแรก ----------
function indexOgBlock() {
    const img = `${SITE_URL}og/default.jpg`;
    const title = 'กินไรดี? ตี้สั่งข้าว 🐱 สุ่มเมนูอาหาร + เปิดตี้สั่งข้าวกับเพื่อน';
    const desc = 'หมุนวงล้อสุ่มเมนูกว่า 250 เมนู แชร์ผลสุ่มให้เพื่อน เปิดตี้สั่งข้าว สรุปบิล QR พร้อมเพย์ — เล่นฟรี';
    return `<!-- OG:BEGIN (สร้างโดย tools/build-share-pages.cjs — อย่าแก้ด้วยมือ) -->
    <meta name="description" content="${esc(desc)}">
    <meta property="og:type" content="website">
    <meta property="og:site_name" content="กินไรดี? ตี้สั่งข้าว">
    <meta property="og:locale" content="th_TH">
    <meta id="og-title" property="og:title" content="${esc(title)}">
    <meta id="og-description" property="og:description" content="${esc(desc)}">
    <meta property="og:image" content="${esc(img)}">
    <meta property="og:image:type" content="image/jpeg">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:image" content="${esc(img)}">
    <!-- OG:END -->`;
}

function patchIndexHtml(html) {
    const block = indexOgBlock();
    const re = /<!-- OG:BEGIN[\s\S]*?<!-- OG:END -->/;
    if (re.test(html)) return html.replace(re, () => block);
    const marker = '<!-- Tailwind CSS -->';
    if (!html.includes(marker)) throw new Error('ไม่พบตำแหน่งสำหรับแทรก OG block ใน index.html');
    return html.replace(marker, () => `${block}\n    ${marker}`);
}

// ---------- main ----------
(async () => {
    const html = fs.readFileSync(INDEX_FILE, 'utf8');
    const menus = loadMenus(html);

    const seen = new Map();
    for (const m of menus) {
        const id = menuId(m.name);
        if (seen.has(id) && seen.get(id) !== m.name) throw new Error(`id ชนกัน: ${m.name}`);
        seen.set(id, m.name);
    }

    fs.mkdirSync(OG_DIR, { recursive: true });
    fs.mkdirSync(SHARE_DIR, { recursive: true });

    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });

    async function shot(food, outFile) {
        await page.setContent(cardHtml(food), { waitUntil: 'load' });
        await page.evaluate(() => document.fonts.ready);
        await page.screenshot({ path: outFile, type: 'jpeg', quality: 78, clip: { x: 0, y: 0, width: 1200, height: 630 } });
    }

    await shot(null, path.join(OG_DIR, 'default.jpg'));

    const manifest = {};
    const keep = new Set(['default.jpg']);
    const keepShare = new Set(['manifest.json']);
    for (const food of menus) {
        const id = menuId(food.name);
        manifest[food.name] = id;
        await shot(food, path.join(OG_DIR, `${id}.jpg`));
        fs.writeFileSync(path.join(SHARE_DIR, `${id}.html`), sharePageHtml(food, id));
        keep.add(`${id}.jpg`);
        keepShare.add(`${id}.html`);
    }
    await browser.close();

    fs.writeFileSync(path.join(SHARE_DIR, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');

    // ลบไฟล์เมนูที่ถูกถอดออกจากรายการแล้ว
    for (const f of fs.readdirSync(OG_DIR)) if (!keep.has(f)) fs.unlinkSync(path.join(OG_DIR, f));
    for (const f of fs.readdirSync(SHARE_DIR)) if (!keepShare.has(f)) fs.unlinkSync(path.join(SHARE_DIR, f));

    const patched = patchIndexHtml(html);
    if (patched !== html) fs.writeFileSync(INDEX_FILE, patched);

    console.log(`SITE_URL = ${SITE_URL}`);
    console.log(`สร้างแล้ว ${menus.length} เมนู → og/*.jpg, share/*.html, share/manifest.json`);
})().catch((e) => { console.error(e); process.exit(1); });
