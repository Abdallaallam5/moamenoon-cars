const express = require('express');
const rateLimit = require('express-rate-limit');
const svc = require('../carsService');
const { parseCar, ValidationError } = require('../validate');
const mail = require('../mail');
const { background } = require('../background');

// A user can save/edit at most this many cars per hour (stops scripts from filling the storage)
const saveLimiter = rateLimit({
  windowMs: 3600e3,
  limit: (req) => (req.user && req.user.role === 'admin' ? 500 : 80),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `u${req.user.id}`,
  message: { error: 'RATE_LIMIT' },
});

/**
 * Create / edit / delete cars. Photos are uploaded by the browser straight to Cloudinary; the body only carries
 * the car details plus `images` (see carsService.resolveImages).
 *  - admin: false -> dealer's own cars. New and edited cars go back to "pending" for the owner to review.
 *  - admin: true  -> the owner (admin) manages any car; his own cars are published immediately.
 */
function makeRouter({ admin }) {
  const router = express.Router();

  const loadCar = async (req, res) => {
    const row = await svc.getCarRow(Number(req.params.id));
    if (!row || (!admin && row.owner_id !== req.user.id)) {
      res.status(404).json({ error: 'NOT_FOUND' });
      return null;
    }
    return row;
  };

  // Every dealer listing needs its own contact number; the owner (admin) may leave it empty (falls back to the showroom number)
  const needWhatsapp = (req, data) => {
    if (!admin && req.user.role !== 'admin' && !data.whatsapp) throw new ValidationError('INVALID_WHATSAPP', 'whatsapp');
  };

  const notifyAdmin = async (carId) => {
    const row = await svc.getCarRow(carId);
    if (row && row.owner.role !== 'admin') background(mail.newCarForReview(row, row.owner));
  };

  if (!admin) {
    router.get('/', async (req, res) => {
      res.json(await svc.listCars({ filter: { owner_id: req.user.id }, pageSize: 48, view: { owner: true } }));
    });
  }

  router.post('/', saveLimiter, async (req, res) => {
    const body = req.body || {};
    const data = parseCar(body);
    needWhatsapp(req, data);
    const status = req.user.role === 'admin' ? 'published' : 'pending';
    const id = await svc.createCar(req.user.id, data, body.images, status);
    if (status === 'pending') await notifyAdmin(id);
    res.status(201).json({ id, status });
  });

  router.put('/:id', saveLimiter, async (req, res) => {
    const row = await loadCar(req, res);
    if (!row) return;
    const body = req.body || {};
    const data = parseCar(body);
    needWhatsapp(req, data);
    const resubmit = row.owner.role !== 'admin' && !admin ? 'pending' : undefined;
    await svc.updateCar(row, data, { images: body.images, status: resubmit, uploaderId: req.user.id });
    if (resubmit) await notifyAdmin(row._id);
    res.json({ ok: true, status: resubmit || row.status });
  });

  router.delete('/:id', async (req, res) => {
    const row = await loadCar(req, res);
    if (!row) return;
    await svc.deleteCar(row);
    res.json({ ok: true });
  });

  if (!admin) {
    router.post('/:id/sold', async (req, res) => {
      const row = await loadCar(req, res);
      if (!row) return;
      if (row.status !== 'published') return res.status(409).json({ error: 'BAD_STATE' });
      await svc.setFields(row._id, { status: 'sold' });
      res.json({ ok: true });
    });
  }

  return router;
}

module.exports = makeRouter;
