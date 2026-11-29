# Moamenoon Cars

Car showroom website for **Moamenoon Cars**: imported cars, accessible (adapted) cars, and trucks & heavy equipment.
Visitors browse the catalogue and contact sellers on WhatsApp; approved dealers list their own cars; the showroom owner reviews everything from an admin panel.

> **عربي:** دليل الرفع على Vercel خطوة بخطوة في [`DEPLOY-AR.md`](DEPLOY-AR.md)، والتشغيل على اللاب تحت في [التشغيل السريع](#التشغيل-السريع).

## Features

- **Arabic / English** with full RTL/LTR switching, black & red theme, mobile first
- **Request forms** (imported / accessible / trucks) that open a ready-made WhatsApp message to the showroom
- **Car catalogue** with category, brand, condition and price filters, search, photo gallery and favourites
- **Per-listing WhatsApp:** every dealer car has its own contact number; showroom cars use the showroom number
- **Accounts:** regular users (instant) and dealers (need admin approval)
- **Review workflow:** every new or edited dealer car is published only after the admin approves it (rejections include a reason)
- **Admin panel:** dealer requests, car reviews, all cars (hide / sold / featured), users (suspend / delete)
- **Email notifications** (Gmail SMTP) for dealer requests, approvals and rejections
- **Photos on Cloudinary:** uploaded by the browser straight to Cloudinary with a per-photo signed permission, verified by the server, resized on arrival, delivered as WebP/AVIF thumbnails

## Tech stack

| Layer | Choice |
|---|---|
| Runtime | Node.js ≥ 20 |
| Server | Express 5 (runs as a Vercel Function, or as a normal Node server) |
| Database | MongoDB (Atlas) |
| Photos | Cloudinary (no SDK; signed uploads and delivery URLs) |
| Email | nodemailer |
| Front end | Plain HTML / CSS / JavaScript, no build step |
| Hosting | Vercel (static files from the CDN, API as a function) |

## Project structure

```
├── app.js                 # the Express app (Vercel entrypoint)
├── server.js              # runs app.js as a normal server (laptop / VPS)
├── vercel.json            # security headers and caching for the static pages
├── server/
│   ├── config.js          # settings from environment variables
│   ├── db.js              # MongoDB connection, indexes, numeric ids
│   ├── cloudinary.js      # upload permissions, receipt verification, photo URLs, deletion
│   ├── auth.js            # password hashing, signed session cookie, role guards
│   ├── validate.js        # input validation
│   ├── carsService.js     # car queries and writes
│   ├── mail.js            # email templates
│   ├── seed.js            # creates/updates the admin account
│   └── routes/            # auth, cars, dealer cars, uploads, admin
├── public/                # the website (HTML, CSS, JS, images)
└── scripts/               # admin account, database backup, load test
```

## Getting started

```bash
npm install
cp .env.example .env      # Windows: copy .env.example .env
# fill MONGODB_URI, CLOUDINARY_URL and ADMIN_PASSWORD in .env
npm start
```

Open http://localhost:3000 and log in at `/auth.html` with `ADMIN_EMAIL` and `ADMIN_PASSWORD`.
Without `SMTP_PASS`, emails are printed to the terminal instead of being sent.

### Scripts

| Command | What it does |
|---|---|
| `npm start` | Start the server |
| `npm run dev` | Start with auto-restart on file changes |
| `npm run admin` | Create an admin or reset its password (asks in the terminal) |
| `npm run backup` | Download the whole database to a JSON file (Atlas' free plan has no automatic backups) |
| `npm run loadtest -- <url> [connections] [seconds]` | Simple load test |

All settings are environment variables, documented in [`.env.example`](.env.example).
The showroom WhatsApp number and social links are in [`public/js/config.js`](public/js/config.js).

The previous self-hosted version (SQLite + photos on disk + VPS deployment kit) is kept in the tag `v1-vps-sqlite`.

---

## التشغيل السريع

المطلوب: **Node.js 20 أو أحدث** (`node -v`).

1. افتح المجلد في VS Code، وافتح الـ Terminal.
2. `npm install`
3. `copy .env.example .env` وافتح `.env` واملأ: `MONGODB_URI` و`CLOUDINARY_URL` و`ADMIN_PASSWORD`.
4. `npm start` وافتح http://localhost:3000
5. ادخل من `/auth.html` بإيميل الأدمن والباسوورد.

لو PowerShell منع `npm` اكتب `npm.cmd` بدلها.

### سير العمل
1. الزائر يسجّل **مستخدم عادي** (فوري) أو **تاجر** (ينتظر موافقة الأدمن).
2. طلب التاجر بيوصل الأدمن بالإيميل، والأدمن يقبل أو يرفض من `/admin.html`، والتاجر بيوصله إيميل بالقرار.
3. التاجر المقبول يرفع سيارات (صور + بيانات + رقم واتساب) من `/dealer.html`، والصور بتترفع على Cloudinary، والسيارة تبقى **قيد المراجعة**.
4. الأدمن يقبل (تظهر على الموقع) أو يرفض بسبب. أي تعديل من التاجر يرجع للمراجعة.
5. سيارات المعرض نفسه (من الأدمن) بتتنشر فورًا.
