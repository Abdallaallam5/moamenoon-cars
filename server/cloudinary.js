// Cloudinary without the SDK: request signing, upload verification, delivery URLs and deletion.
// Photos go from the browser STRAIGHT to Cloudinary (Vercel functions refuse request bodies over ~4.5 MB);
// the server only hands out a one-photo upload permission and later checks Cloudinary's signed receipt.
const crypto = require('crypto');
const { CLOUDINARY, CLOUDINARY_FOLDER } = require('./config');
const { ValidationError } = require('./validate');

const MAX_IMAGES = 8;
// applied by Cloudinary when the photo arrives, so the stored original is already a reasonable size
const INCOMING = 'c_limit,w_1600,h_1600';
const FORMATS = 'jpg,jpeg,png,webp';

function configured() {
  return Boolean(CLOUDINARY.cloud && CLOUDINARY.key && CLOUDINARY.secret);
}

function requireConfig() {
  if (!configured()) throw Object.assign(new Error('Cloudinary is not configured (CLOUDINARY_URL).'), { code: 'UPLOADS_OFF', status: 503 });
}

/** Cloudinary signature: parameters sorted by name, "k=v" joined with "&", secret appended, SHA-1. */
function sign(params) {
  const str = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== null && params[k] !== '')
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return crypto.createHash('sha1').update(str + CLOUDINARY.secret).digest('hex');
}

const userPrefix = (userId) => `${CLOUDINARY_FOLDER}/u${userId}/`;

/** Upload permissions for `count` photos, each tied to a random public_id inside this user's folder. */
function uploadTickets(userId, count) {
  requireConfig();
  const timestamp = Math.floor(Date.now() / 1000);
  return Array.from({ length: count }, () => {
    const public_id = userPrefix(userId) + crypto.randomBytes(12).toString('hex');
    const params = { allowed_formats: FORMATS, public_id, timestamp, transformation: INCOMING };
    return { ...params, api_key: CLOUDINARY.key, signature: sign(params) };
  });
}

const PUBLIC_ID = /^[A-Za-z0-9_-]+\/u\d+\/[a-f0-9]{24}$/;

/**
 * Checks the receipt Cloudinary returned to the browser after an upload:
 * signature = SHA-1("public_id=<id>&version=<v>" + secret). It proves the photo really is in our account,
 * and the id prefix proves it was uploaded with THIS user's permission.
 */
function verifyUpload(item, userId) {
  const public_id = String((item && item.public_id) || '');
  const version = Number(item && item.version);
  const signature = String((item && item.signature) || '');
  if (!PUBLIC_ID.test(public_id) || !public_id.startsWith(userPrefix(userId)) || !Number.isInteger(version) || version <= 0) {
    throw new ValidationError('BAD_IMAGE', 'images');
  }
  const expected = crypto.createHash('sha1').update(`public_id=${public_id}&version=${version}${CLOUDINARY.secret}`).digest('hex');
  if (signature.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    throw new ValidationError('BAD_IMAGE', 'images');
  }
  return { public_id, version };
}

/** Delivery URLs. f_auto/q_auto pick WebP/AVIF and quality per browser; Cloudinary strips photo metadata (GPS) on delivery. */
const base = () => `https://res.cloudinary.com/${CLOUDINARY.cloud}/image/upload`;
const fullUrl = (img) => `${base()}/c_limit,w_1600,h_1600,f_auto,q_auto/v${img.version}/${img.public_id}`;
const thumbUrl = (img) => `${base()}/c_fill,w_640,h_480,f_auto,q_auto/v${img.version}/${img.public_id}`;

/** Deletes photos from Cloudinary. Never throws (a leftover photo is harmless; a failed request must not be). */
async function destroy(publicIds) {
  if (!configured()) return;
  await Promise.all(
    (publicIds || []).filter((p) => PUBLIC_ID.test(p)).map(async (public_id) => {
      const timestamp = Math.floor(Date.now() / 1000);
      const body = new URLSearchParams({ public_id, timestamp: String(timestamp), invalidate: 'true', api_key: CLOUDINARY.key, signature: sign({ invalidate: 'true', public_id, timestamp }) });
      try {
        const r = await fetch(`https://api.cloudinary.com/v1_1/${CLOUDINARY.cloud}/image/destroy`, { method: 'POST', body });
        if (!r.ok) console.error('[cloudinary] destroy failed', public_id, r.status);
      } catch (e) {
        console.error('[cloudinary] destroy failed', public_id, e.message);
      }
    })
  );
}

module.exports = { MAX_IMAGES, configured, uploadTickets, verifyUpload, fullUrl, thumbUrl, destroy, sign };
