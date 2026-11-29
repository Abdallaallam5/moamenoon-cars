const express = require('express');
const { col } = require('../db');
const { requireAuth } = require('../auth');
const svc = require('../carsService');
const { microcache } = require('../cache');

const router = express.Router();
router.use(microcache); // anonymous visitors can be served from memory for a few seconds (off by default on Vercel)

const PUBLIC = { status: { $in: ['published', 'sold'] } };

/* ---------- public catalogue ---------- */
router.get('/', async (req, res) => {
  res.json(await svc.listCars({ filter: svc.publicFilters(req.query), soldLast: true, ...svc.pageArgs(req.query) }));
});

router.get('/meta', async (req, res) => {
  const cars = await col('cars');
  const [brands, groups] = await Promise.all([
    cars.distinct('brand', PUBLIC),
    cars.aggregate([{ $match: PUBLIC }, { $group: { _id: '$category', n: { $sum: 1 } } }]).toArray(),
  ]);
  // one entry per brand regardless of how dealers capitalised it
  const unique = [...new Map(brands.map((b) => [b.toLowerCase(), b])).values()].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
  const counts = {};
  for (const g of groups) counts[g._id] = g.n;
  res.json({ brands: unique, counts });
});

router.get('/:id', async (req, res) => {
  const row = await svc.getCarRow(Number(req.params.id));
  if (!row) return res.status(404).json({ error: 'NOT_FOUND' });
  const isOwner = Boolean(req.user && req.user.id === row.owner_id);
  const isAdmin = Boolean(req.user && req.user.role === 'admin');
  const publicly = row.status === 'published' || row.status === 'sold';
  if (!publicly && !isOwner && !isAdmin) return res.status(404).json({ error: 'NOT_FOUND' });
  res.json({ car: svc.getDetail(row, { owner: isOwner, admin: isAdmin }) });
});

/* ---------- favourites (any signed-in user) ---------- */
const fav = express.Router();
fav.use(requireAuth);

const favIds = async (userId) => (await (await col('favorites')).find({ user_id: userId }, { projection: { car_id: 1 } }).toArray()).map((f) => f.car_id);

fav.get('/ids', async (req, res) => {
  res.json({ ids: await favIds(req.user.id) });
});

fav.get('/', async (req, res) => {
  const filter = { ...svc.publicFilters({}), _id: { $in: await favIds(req.user.id) } };
  res.json(await svc.listCars({ filter, pageSize: 48, page: 1 }));
});

fav.post('/:id', async (req, res) => {
  const row = await svc.getCarRow(Number(req.params.id));
  if (!row || !['published', 'sold'].includes(row.status)) return res.status(404).json({ error: 'NOT_FOUND' });
  await (await col('favorites')).updateOne({ user_id: req.user.id, car_id: row._id }, { $setOnInsert: { user_id: req.user.id, car_id: row._id } }, { upsert: true });
  res.json({ ok: true });
});

fav.delete('/:id', async (req, res) => {
  await (await col('favorites')).deleteOne({ user_id: req.user.id, car_id: Number(req.params.id) });
  res.json({ ok: true });
});

module.exports = { cars: router, favorites: fav };
