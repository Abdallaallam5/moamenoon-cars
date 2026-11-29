const express = require('express');
const rateLimit = require('express-rate-limit');
const cdn = require('../cloudinary');
const { CLOUDINARY } = require('../config');

const router = express.Router();

router.use(
  rateLimit({
    windowMs: 3600e3,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `u${req.user.id}`,
    message: { error: 'RATE_LIMIT' },
  })
);

/** Upload permissions for 1-6 photos. The browser then sends each photo straight to Cloudinary. */
router.post('/sign', (req, res) => {
  const count = Number((req.body || {}).count);
  if (!Number.isInteger(count) || count < 1 || count > cdn.MAX_IMAGES) return res.status(400).json({ error: 'TOO_MANY_IMAGES', field: 'images' });
  res.json({
    url: `https://api.cloudinary.com/v1_1/${CLOUDINARY.cloud}/image/upload`,
    tickets: cdn.uploadTickets(req.user.id, count),
  });
});

module.exports = router;
