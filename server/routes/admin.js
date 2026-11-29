const express = require('express');
const { col } = require('../db');
const { requireAdmin, publicUser, withId } = require('../auth');
const svc = require('../carsService');
const mail = require('../mail');
const { background } = require('../background');
const makeSellerRouter = require('./sellerCars');

const router = express.Router();
router.use(requireAdmin);

const reasonOf = (req) => (typeof (req.body || {}).reason === 'string' ? req.body.reason.trim().slice(0, 500) : '') || null;
const ownerOf = (row) => ({ ...row.owner, lang: row.owner.lang || 'ar' });

/* ---------- overview ---------- */
router.get('/stats', async (req, res) => {
  const [users, cars] = await Promise.all([col('users'), col('cars')]);
  const [pendingDealers, pendingCars, publishedCars, totalCars, dealers, regular] = await Promise.all([
    users.countDocuments({ role: 'dealer', status: 'pending' }),
    cars.countDocuments({ status: 'pending' }),
    cars.countDocuments({ status: 'published' }),
    cars.countDocuments({}),
    users.countDocuments({ role: 'dealer', status: 'active' }),
    users.countDocuments({ role: 'user' }),
  ]);
  res.json({ pendingDealers, pendingCars, publishedCars, totalCars, dealers, users: regular });
});

/* ---------- users / dealers ---------- */
router.get('/users', async (req, res) => {
  const filter = { role: { $ne: 'admin' } };
  if (['user', 'dealer'].includes(req.query.role)) filter.role = req.query.role;
  if (['active', 'pending', 'rejected', 'suspended'].includes(req.query.status)) filter.status = req.query.status;
  const list = await (await col('users')).find(filter).sort({ created_at: -1 }).limit(300).toArray();
  const counts = await (await col('cars'))
    .aggregate([{ $match: { owner_id: { $in: list.map((u) => u._id) } } }, { $group: { _id: '$owner_id', n: { $sum: 1 } } }])
    .toArray();
  const byOwner = new Map(counts.map((c) => [c._id, c.n]));
  res.json({ users: list.map((u) => ({ ...publicUser(u), created_at: svc.fmt(u.created_at), cars: byOwner.get(u._id) || 0 })) });
});

function userAction(fn) {
  return async (req, res) => {
    const u = withId(await (await col('users')).findOne({ _id: Number(req.params.id), role: { $ne: 'admin' } }));
    if (!u) return res.status(404).json({ error: 'NOT_FOUND' });
    const out = await fn(u, req);
    if (out === false) return res.status(409).json({ error: 'BAD_STATE' });
    res.json({ ok: true });
  };
}

const setUser = async (id, fields) => (await col('users')).updateOne({ _id: id }, { $set: { ...fields, decided_at: new Date() } });

router.post('/users/:id/approve', userAction(async (u) => {
  if (u.role !== 'dealer') return false;
  await setUser(u.id, { status: 'active', reason: null });
  background(mail.dealerApproved(u));
}));

router.post('/users/:id/reject', userAction(async (u, req) => {
  if (u.role !== 'dealer') return false;
  const reason = reasonOf(req);
  await setUser(u.id, { status: 'rejected', reason });
  background(mail.dealerRejected(u, reason));
}));

// Only active (already approved) accounts can be suspended, so a suspended account is always safe to reactivate.
router.post('/users/:id/suspend', userAction(async (u) => {
  if (u.status !== 'active') return false;
  await setUser(u.id, { status: 'suspended' });
}));

router.post('/users/:id/reactivate', userAction(async (u) => {
  if (u.status !== 'suspended') return false;
  await setUser(u.id, { status: 'active' });
}));

router.delete('/users/:id', userAction(async (u) => {
  await svc.deleteCarsOf(u.id);
  await (await col('favorites')).deleteMany({ user_id: u.id });
  await (await col('users')).deleteOne({ _id: u.id });
}));

/* ---------- cars ---------- */
router.get('/cars', async (req, res) => {
  const filter = {};
  if (['pending', 'published', 'rejected', 'sold', 'hidden'].includes(req.query.status)) filter.status = req.query.status;
  if (typeof req.query.q === 'string' && req.query.q.trim()) {
    const re = new RegExp(req.query.q.trim().slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ brand: re }, { model: re }];
  }
  const args = svc.pageArgs(req.query);
  res.json(await svc.listCars({ filter, ...args, pageSize: Math.min(args.pageSize, 48), view: { admin: true } }));
});

function carAction(fn) {
  return async (req, res) => {
    const row = await svc.getCarRow(Number(req.params.id));
    if (!row) return res.status(404).json({ error: 'NOT_FOUND' });
    await fn(row, req);
    res.json({ ok: true });
  };
}

router.post('/cars/:id/approve', carAction(async (row) => {
  await svc.setFields(row._id, { status: 'published', reject_reason: null, published_at: row.published_at || new Date() });
  if (row.owner.role !== 'admin') background(mail.carApproved({ ...row, id: row._id }, ownerOf(row)));
}));

router.post('/cars/:id/reject', carAction(async (row, req) => {
  const reason = reasonOf(req);
  await svc.setFields(row._id, { status: 'rejected', reject_reason: reason });
  if (row.owner.role !== 'admin') background(mail.carRejected({ ...row, id: row._id }, ownerOf(row), reason));
}));

router.post('/cars/:id/status', carAction(async (row, req) => {
  const s = (req.body || {}).status;
  if (!['published', 'hidden', 'sold'].includes(s)) return;
  await svc.setFields(row._id, { status: s, published_at: row.published_at || new Date() });
}));

router.post('/cars/:id/feature', carAction(async (row, req) => {
  await svc.setFields(row._id, { featured: Boolean((req.body || {}).featured) });
}));

// create / edit / delete - shared with the dealer router
router.use('/cars', makeSellerRouter({ admin: true }));

module.exports = router;
