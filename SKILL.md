# SKILL: kinraidee-party — Facebook share of random-menu result

## Skill Name
kinraidee-party / share-to-facebook

## Description
เว็บ "กินไรดี? ตี้สั่งข้าว" (static: `index.html` + `style.css`) สุ่มเมนูอาหาร เปิดตี้สั่งข้าว สรุปบิล QR พร้อมเพย์
ส่วนนี้คือระบบ **กดแชร์ผลสุ่มลง Facebook ให้โพสต์แสดงเป็นรูปการ์ดผลสุ่ม + ลิงก์ไปเล่น**

หลักการ: Facebook ไม่รัน JS ของหน้าเว็บ แต่อ่านรูปพรีวิวจาก `og:image` ของ URL ที่แชร์
จึงสร้างไฟล์ static ต่อเมนูไว้ล่วงหน้า (ไม่ต้องมี backend):

| ไฟล์ | หน้าที่ |
|---|---|
| `og/<id>.jpg` | การ์ดผลสุ่ม 1200x630 ของเมนูนั้น (รูปที่ FB แสดงในโพสต์) |
| `og/default.jpg` | การ์ดกลาง ใช้กับลิงก์หน้าแรก |
| `share/<id>.html` | หน้า landing มี OG tags ของเมนู แล้ว redirect เข้า `index.html?result=...` |
| `share/manifest.json` | `{ "ชื่อเมนู": "id" }` — `id` = sha1(ชื่อเมนู) 10 ตัวแรก |
| `menu-data.js` | **รายการเมนูทั้งหมด** (`INITIAL_FOOD_MENU`, `EXTRA_VARIATIONS`, `WESTERN_MENU`, `isCleanMenu`) — แก้เมนูที่ไฟล์นี้ไฟล์เดียว |
| `tools/build-share-pages.cjs` | สคริปต์สร้างไฟล์ทั้งหมดข้างบน + อัปเดตบล็อก OG ใน `index.html` |
| `tools/fonts/` | ฟอนต์ Prompt/Fredoka (SIL OFL) สำหรับเรนเดอร์รูป |

## When to Use
- เพิ่ม/ลบ/แก้ชื่อ-emoji-ราคา-คำอธิบายเมนูใน `menu-data.js` → ต้อง build ใหม่ (ไม่ต้องแตะ `index.html`)
- ย้ายโดเมน/เปลี่ยน path ที่ host เว็บ → build ใหม่ด้วย `SITE_URL` ใหม่ (og:image ต้องเป็น URL เต็ม)
- แก้ดีไซน์การ์ดที่แสดงบน FB (ฟังก์ชัน `cardHtml` ในสคริปต์)
- ดีบักกรณี "แชร์แล้วรูปไม่ขึ้น / รูปเก่า"

## How to Use
ต้องมีโค้ดอยู่ในเครื่องก่อน (`git clone` / `git pull`) แล้วติดตั้ง Playwright ครั้งแรกครั้งเดียว:
```bash
npm install
npx playwright install chromium
```
จากนั้นสร้างรูป/หน้าแชร์ (ทุกครั้งที่แก้ `menu-data.js`):
```bash
SITE_URL=https://kinraidee-party.web.app/ node tools/build-share-pages.cjs
```
- ถ้าไม่ตั้ง `SITE_URL` จะใช้ค่า default เดียวกันนี้ (`npm run build:share` ก็ได้)
- ฟอนต์ emoji ในรูป: Linux ใช้ Noto Color Emoji, Windows/macOS ใช้ emoji ของระบบ (หน้าตา emoji อาจต่างจากรูปที่ commit ไว้เล็กน้อย)
- `SITE_URL` ต้องลงท้ายที่ root ของเว็บ (ถ้าอยู่ใต้ sub-path ให้ใส่ครบ เช่น `https://x.github.io/kinraidee-party/`)
  ค่า default คือ `https://kinraidee-party.web.app/` (ตรงกับ fallback ใน `getCleanWebBaseUrl()`) — **ตรวจให้ตรงกับโดเมนจริงก่อน deploy**
- รันแล้ว commit ผลลัพธ์ (`og/`, `share/`, `index.html`) แล้ว deploy ทั้งโฟลเดอร์ขึ้น host เดิม
- หลัง deploy: ทดสอบ/ล้างแคชด้วย Facebook Sharing Debugger (https://developers.facebook.com/tools/debug/)
  โดยวาง `https://<โดเมน>/share/<id>.html` แล้วกด Scrape Again

ฝั่งแอป (`index.html`):
1. เปิดโมดอลแชร์ → `preloadShareManifest()` โหลด `share/manifest.json`
2. ถ้าเมนูอยู่ใน manifest และเว็บเปิดผ่านโดเมนจริง → โมดอลโชว์พรีวิวโพสต์ FB (รูป `og/<id>.jpg`)
3. ปุ่ม "โพสต์ลง Facebook" → เปิด `facebook.com/sharer/sharer.php?u=<share/<id>.html>&hashtag=#กินไรดี`
   (ในตี้จะพก `?room=&group=` ไปด้วย เพื่อให้เพื่อนกดแล้วเข้าห้องได้)
   - ปุ่ม "แชร์ลง FB" ในป๊อปอัปผลสุ่ม เรียก `quickShareToFacebook()` → **ข้ามโมดอลพรีวิว** เปิดหน้าโพสต์ FB ทันที
     (โหลด manifest ล่วงหน้าตอนป๊อปอัปผลสุ่มขึ้น เพื่อให้ `window.open` ไม่โดนบล็อก; ถ้าไม่มีโมดอลจะวาดการ์ดลง canvas ชั่วคราวให้ fallback)
4. **Fallback เดิม** (เมนูที่ผู้ใช้เพิ่มเอง, เปิดจาก localhost/blob/file, popup/manifest ล้มเหลว):
   ดาวน์โหลดรูปการ์ด + คัดลอกแคปชั่น แล้วเปิด facebook.com ให้แปะเอง

## เพิ่มหมวดอาหารใหม่ (ตัวอย่าง: `western` = อาหารฝรั่ง 64 เมนูจานใหญ่)
หมวด (`cat`) ถูก hardcode หลายจุด ต้องแก้ให้ครบ:
1. `menu-data.js` — เพิ่มเมนู `cat: "<id>"` แล้วรวมเข้า `FULL_DEFAULT_DB`
2. `index.html` — `CAT_LABELS`, ปุ่มวงล้อเดี่ยว (`solo-cat-btn`), ฟองหมวด (`cat-bubble`), `<select>` 2 จุดในคลังเมนู (เพิ่มเมนู + กรอง)
3. `style.css` — สี `.cat-circle-<id>`
4. `tools/build-share-pages.cjs` — `CAT_LABELS` แล้วรัน build ใหม่
5. ผู้ใช้เดิมมีคลังเมนูใน `localStorage` (`kinraidee_menu_lib_v2`) จึงไม่เห็นเมนูใหม่เอง — `loadMenuLibrary()` เติม `WESTERN_MENU` ให้ครั้งเดียวต่อเครื่อง
   (flag `kinraidee_seed_western_v1`; ไม่แตะเมนูที่ผู้ใช้เพิ่ม/ลบ) หมวดใหม่รอบหน้าให้ใช้ seed key ใหม่ แบบเดียวกัน

## Deploy (Firebase Hosting)
- `firebase.json` ตั้ง `public: "."` และ ignore `tools/`, `*.md`, ไฟล์ซ่อน — ขึ้นเฉพาะ `index.html`, `style.css`, `menu-data.js`, `og/`, `share/`
- ครั้งแรก: `firebase login` → `.firebaserc` ตั้ง default project เป็น `kinraidee-party` ไว้แล้ว (ข้าม `firebase use --add` ได้) → `firebase deploy --only hosting`
- ตั้ง `SITE_URL` เป็นโดเมนที่ Firebase ให้ (`https://<project-id>.web.app/`) หรือ custom domain แล้ว build ใหม่ **ก่อน** deploy
- `firebaseConfig` ใน `index.html` ตอนนี้เป็น placeholder (`aaa`) — ถ้าไม่ใส่ค่าจริง ห้อง/ตี้จะไม่ sync ข้ามเครื่อง ลิงก์ชวนเข้าตี้จะใช้ไม่ได้กับเพื่อน

## Key Features
- โพสต์ FB เป็นรูปการ์ดผลสุ่มของเมนู + ลิงก์ ไม่ต้องแนบรูปเอง
- ไม่มี backend/ฐานข้อมูลเพิ่ม — ไฟล์ static ล้วน (ดูแลง่าย backup ง่าย ผ่าน git)
- รายการเมนูอ่านจาก `menu-data.js` โดยตรง (single source of truth) ผ่าน `vm`; `index.html` โหลดไฟล์เดียวกันด้วย `<script src="menu-data.js">` (classic script จึงเปิดไฟล์ในเครื่องแบบ file:// ได้) — ใช้ `isCleanMenu` ตัวเดียวกับแอป
- หน้า landing รับต่อเฉพาะ `room`/`group` จาก query (whitelist) ส่ง `result/emoji/cat` ของเมนูเอง
- ไม่ใส่ `og:url` โดยตั้งใจ เพื่อไม่ให้ Facebook ใช้ canonical ตัด `?room=` ทิ้ง
- ปุ่ม Instagram / Web Share (มือถือ) / บันทึกรูป ยังทำงานเหมือนเดิม

## Additional Notes
- รูปรวม ~25MB (349 เมนู × ~70KB) — ใส่ใน git ได้ แต่ถ้ากังวลเรื่องขนาด repo ให้ build ตอน deploy แทน
- `window.open` ของปุ่ม FB ต้องอยู่ใน user gesture: โหลด manifest ล่วงหน้าตอนเปิดโมดอล เพื่อไม่ถูก popup blocker
- เมนูที่ผู้ใช้เพิ่มเองไม่มีหน้าแชร์ (ชื่อไม่อยู่ใน manifest) จึงใช้ fallback แปะรูปเอง
- Facebook cache ข้อมูลลิงก์ — ถ้าแก้รูป/ข้อความแล้วยังเห็นของเก่า ให้ Scrape Again ใน Sharing Debugger
- ไม่มีข้อมูลผู้ป่วยหรือ secret ในโปรเจกต์นี้ (`firebaseConfig` ใน `index.html` เป็น placeholder)
- ขั้นตอนทดสอบที่ใช้: Playwright จำลองโดเมน public (mock CDN) ตรวจ URL ของ sharer.php, พรีวิวรูป,
  redirect ของ landing page, fallback ของเมนูเพิ่มเอง และ localhost
