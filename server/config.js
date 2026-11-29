const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch (_) {
  /* .env is optional (on Vercel the settings come from the project's Environment Variables) */
}

const env = process.env;
const ON_VERCEL = Boolean(env.VERCEL);
const IS_PROD = env.NODE_ENV === 'production' || ON_VERCEL;

/** Signs login cookies. Must be set on Vercel; on a laptop a random one is kept in .session-secret. */
function loadSecret() {
  if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 24) return env.SESSION_SECRET;
  if (ON_VERCEL) throw new Error('SESSION_SECRET is missing (Vercel > Project > Settings > Environment Variables, 24+ characters).');
  const file = path.join(ROOT, '.session-secret');
  try {
    return fs.readFileSync(file, 'utf8').trim();
  } catch (_) {
    const s = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(file, s, { mode: 0o600 });
    return s;
  }
}

/** CLOUDINARY_URL=cloudinary://<key>:<secret>@<cloud>  (or the three separate variables) */
function cloudinary() {
  const out = { cloud: env.CLOUDINARY_CLOUD_NAME || '', key: env.CLOUDINARY_API_KEY || '', secret: env.CLOUDINARY_API_SECRET || '' };
  if (env.CLOUDINARY_URL) {
    try {
      const u = new URL(env.CLOUDINARY_URL);
      out.cloud = u.hostname;
      out.key = decodeURIComponent(u.username);
      out.secret = decodeURIComponent(u.password);
    } catch (_) {
      throw new Error('CLOUDINARY_URL is not valid (expected cloudinary://<key>:<secret>@<cloud>).');
    }
  }
  return out;
}

const PORT = Number(env.PORT) || 3000;
const ADMIN_EMAIL = (env.ADMIN_EMAIL || 'moamnoon.co@gmail.com').trim().toLowerCase();
const vercelUrl = env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL}` : '';

module.exports = {
  ROOT,
  PUBLIC_DIR: path.join(ROOT, 'public'),
  PORT,
  ON_VERCEL,
  IS_PROD,
  SECRET: loadSecret(),
  ADMIN_EMAIL,
  ADMIN_PASSWORD: env.ADMIN_PASSWORD || '',
  SITE_URL: (env.SITE_URL || vercelUrl || `http://localhost:${PORT}`).replace(/\/+$/, ''),
  BRAND: 'مؤمنون للسيارات',
  MONGODB_URI: env.MONGODB_URI || '',
  MONGODB_DB: env.MONGODB_DB || 'moamenoon',
  CLOUDINARY: cloudinary(),
  // folder for all photos inside the Cloudinary account
  CLOUDINARY_FOLDER: (env.CLOUDINARY_FOLDER || 'moamenoon').replace(/[^\w-]/g, ''),
  SMTP: {
    user: (env.SMTP_USER || ADMIN_EMAIL).trim(),
    pass: (env.SMTP_PASS || '').replace(/\s+/g, ''), // Gmail app passwords are shown with spaces
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT) || 465,
  },
};
