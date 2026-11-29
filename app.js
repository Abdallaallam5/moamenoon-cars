// The Express app. On Vercel this file is the entrypoint (it exports the app, Vercel runs it as a function and
// serves public/ from its CDN). On a laptop/VPS, server.js imports it and starts listening.
const path = require('path');
const express = require('express');
const compression = require('compression');
const rateLimit = require('express-rate-limit');

const cfg = require('./server/config');
const { getDb } = require('./server/db');
const { attachUser, sameOrigin, requireAuth, requireSeller } = require('./server/auth');
const { seedAdmin } = require('./server/seed');
const authRoutes = require('./server/routes/auth');
const { cars: carsRoutes, favorites: favoriteRoutes } = require('./server/routes/cars');
const makeSellerRouter = require('./server/routes/sellerCars');
const adminRoutes = require('./server/routes/admin');
const uploadRoutes = require('./server/routes/uploads');

const app = express();
app.disable('x-powered-by');
// Real visitor IP (rate limits) and https detection. Vercel / nginx = one proxy in front of the app.
if (process.env.TRUST_PROXY) app.set('trust proxy', /^\d+$/.test(process.env.TRUST_PROXY) ? Number(process.env.TRUST_PROXY) : process.env.TRUST_PROXY);
else if (cfg.IS_PROD) app.set('trust proxy', 1);
app.use(compression());

// Same security headers as vercel.json (that file covers the pages Vercel serves from its CDN)
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  "img-src 'self' data: blob: https://res.cloudinary.com",
  "connect-src 'self' https://api.cloudinary.com",
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');
app.use((req, res, next) => {
  if (cfg.IS_PROD && req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Content-Security-Policy', CSP);
  next();
});

/* ---------- API ---------- */
app.get('/api/health', async (req, res) => {
  await (await getDb()).command({ ping: 1 });
  res.json({ ok: true });
});
app.use(
  '/api',
  rateLimit({ windowMs: 60e3, limit: Number(process.env.API_RATE_LIMIT) || 600, standardHeaders: true, legacyHeaders: false, message: { error: 'RATE_LIMIT' } })
);
// the database connection + admin account are prepared on the first API request of each server instance
app.use('/api', async (req, res, next) => {
  try {
    await seedAdmin();
    next();
  } catch (e) {
    next(e);
  }
});
app.use('/api', express.json({ limit: '100kb' }), sameOrigin, attachUser);
app.use('/api/auth', authRoutes);
app.use('/api/cars', carsRoutes);
app.use('/api/favorites', favoriteRoutes);
app.use('/api/uploads', requireAuth, requireSeller, uploadRoutes);
app.use('/api/my/cars', requireAuth, requireSeller, makeSellerRouter({ admin: false }));
app.use('/api/admin', adminRoutes);
app.use('/api', (req, res) => res.status(404).json({ error: 'NOT_FOUND' }));

/* ---------- website (on Vercel these files come from the CDN and never reach this code) ---------- */
app.use(
  express.static(cfg.PUBLIC_DIR, {
    extensions: ['html'],
    setHeaders(res, filePath) {
      let cc = 'no-cache';
      if (/\.(jpe?g|png|webp|svg|ico)$/i.test(filePath)) cc = 'public, max-age=604800';
      else if (/\.(css|js)$/i.test(filePath)) cc = 'public, max-age=300';
      res.setHeader('Cache-Control', cc);
    },
  })
);
app.use((req, res) => res.redirect(302, '/'));

/* ---------- errors ---------- */
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'BAD_REQUEST' });
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'BAD_REQUEST' });
  if (err && err.status && typeof err.code === 'string') return res.status(err.status).json({ error: err.code, field: err.field });
  console.error(err);
  res.status(500).json({ error: 'SERVER' });
});

module.exports = app;
