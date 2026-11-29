# رفع الموقع على Vercel + MongoDB Atlas + Cloudinary (مجاني)

## الصورة العامة
```
الزائر ← Vercel (الصفحات من الـ CDN + الـ API كـ Function)
            ├─ MongoDB Atlas  ← الحسابات والسيارات
            └─ Cloudinary     ← صور السيارات (المتصفح بيرفعها مباشرة)
```

## ⚠️ اعرف قبل ما تبدأ
- **خطة Vercel المجانية (Hobby) للاستخدام الشخصي غير التجاري.** موقع معرض تجاري مكانه الصح خطة **Pro**. لو استخدمت Hobby فيه احتمال Vercel يوقف المشروع. اتأكد من شروطهم الحالية.
- **MongoDB المجاني (M0) مفيهوش نسخ احتياطي تلقائي.** شغّل `npm run backup` على اللاب بانتظام.
- **حدود مجانية:** Atlas حوالي 512 MB، وCloudinary له رصيد شهري، وVercel له حدود استخدام. كفاية لبداية الموقع، ولو كبر جدًا هتحتاج تدفع.

---

## 1) MongoDB Atlas
1. ادخل Atlas ← **Create** ← اختار **M0 (Free)**، والـ Region: **Frankfurt (eu-central-1)**.
2. **Database Access** ← Add New Database User ← اسم وباسوورد قوي (من غير رموز غريبة أسهل) ← الصلاحية **Read and write to any database**.
3. **Network Access** ← Add IP Address ← **Allow access from anywhere** (`0.0.0.0/0`). لازم كده لأن Vercel مالوش IP ثابت.
4. **Database ← Connect ← Drivers** ← انسخ الرابط، وحط باسوورد اليوزر مكان `<db_password>`. ده الـ `MONGODB_URI`.

## 2) Cloudinary
1. **Settings ← API Keys**.
2. **⚠️ اعمل Generate لمفتاح جديد**، واقفل/امسح القديم لو كان ظهر لأي حد.
3. انسخ **API environment variable** (بيبدأ بـ `cloudinary://`). ده الـ `CLOUDINARY_URL`.

## 3) Vercel
1. ادخل vercel.com وسجّل بحساب **GitHub**.
2. **Add New ← Project** ← اختار الـ repo `moamenoon-cars` ← **Import**.
3. **Framework Preset:** سيبه زي ما Vercel اختاره (Express / Other)، وما تغيّرش أوامر الـ Build.
4. افتح **Environment Variables** وضيف:

| الاسم | القيمة |
|---|---|
| `MONGODB_URI` | رابط Atlas من الخطوة 1 |
| `MONGODB_DB` | `moamenoon` |
| `CLOUDINARY_URL` | من الخطوة 2 |
| `ADMIN_EMAIL` | `moamnoon.co@gmail.com` |
| `ADMIN_PASSWORD` | باسوورد قوي للأدمن (8+ حروف) |
| `SESSION_SECRET` | نص عشوائي طويل (32 حرف أو أكتر) |
| `SMTP_USER` | `moamnoon.co@gmail.com` |
| `SMTP_PASS` | App Password بتاع Gmail (16 حرف) |

لـ `SESSION_SECRET` اكتب في PowerShell على اللاب وانسخ الناتج:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

5. **Deploy**. بعد دقيقة هتاخد رابط زي `moamenoon-cars.vercel.app`.

## 4) اختبر
1. `https://<رابطك>/api/health` لازم يطلع `{"ok":true}`.
2. ادخل من `/auth.html` بإيميل وباسوورد الأدمن.
3. سجّل تاجر تجريبي من متصفح تاني ← اقبله ← ارفع سيارة بصور ← اقبلها ← افتح صفحة السيارات.
4. امسح التاجر التجريبي من لوحة الأدمن ← المستخدمين.

## 5) دومين خاص (اختياري)
Vercel ← Project ← **Settings ← Domains** ← ضيف `elmoamenoon.com` واتبع السجلات اللي هيقولك تحطها في name.com. وبعدها ضيف `SITE_URL=https://elmoamenoon.com` في Environment Variables واعمل Redeploy.

## بعد التسليم
| المهمة | إزاي |
|---|---|
| تحديث الموقع | أي `git push` على `main` بيترفع لوحده |
| نسخة احتياطية | على اللاب: `npm run backup` (محتاج `MONGODB_URI` في `.env`) |
| تغيير باسوورد الأدمن | غيّر `ADMIN_PASSWORD` في Vercel واعمل Redeploy |
| الأخطاء | Vercel ← Project ← **Logs** |
| مراقبة | UptimeRobot (مجاني) على `/api/health` |
