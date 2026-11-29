const express = require('express');
const rateLimit = require('express-rate-limit');
const { col, nextId } = require('../db');
const { hashPassword, verifyPassword, setSession, clearSession, publicUser, withId } = require('../auth');
const { parseSignup, parseEmail, ValidationError } = require('../validate');
const mail = require('../mail');
const { background } = require('../background');

const router = express.Router();
const limiter = (limit, windowMs, extra = {}) =>
  rateLimit({ windowMs, limit, standardHeaders: true, legacyHeaders: false, message: { error: 'RATE_LIMIT' }, ...extra });

// Used to keep login timing similar whether or not the email exists
const DUMMY_HASH = 's1$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64');

router.get('/me', (req, res) => {
  res.json({ user: req.user ? publicUser(req.user) : null });
});

router.post('/signup', limiter(20, 3600e3), async (req, res) => {
  const d = parseSignup(req.body || {});
  const users = await col('users');
  if (await users.findOne({ email: d.email }, { projection: { _id: 1 } })) throw Object.assign(new ValidationError('EMAIL_TAKEN', 'email'), { status: 409 });

  const isDealer = d.type === 'dealer';
  const doc = {
    _id: await nextId('users'),
    email: d.email,
    name: d.name,
    phone: d.phone,
    business: d.business,
    pass_hash: await hashPassword(d.password),
    role: d.type,
    status: isDealer ? 'pending' : 'active',
    lang: d.lang,
    reason: null,
    created_at: new Date(),
    decided_at: null,
  };
  try {
    await users.insertOne(doc);
  } catch (e) {
    // two sign-ups with the same email at the same moment: the unique index stops the second one
    if (e && e.code === 11000) throw Object.assign(new ValidationError('EMAIL_TAKEN', 'email'), { status: 409 });
    throw e;
  }
  const user = withId(doc);

  setSession(res, user.id);
  if (isDealer) background(Promise.all([mail.newDealerRequest(user), mail.dealerReceived(user)]));
  res.status(201).json({ user: publicUser(user) });
});

// only failed logins count towards the limit
router.post('/login', limiter(15, 900e3, { skipSuccessfulRequests: true }), async (req, res) => {
  const email = parseEmail((req.body || {}).email);
  const password = String((req.body || {}).password || '');
  const user = withId(await (await col('users')).findOne({ email }));
  const ok = await verifyPassword(password, user ? user.pass_hash : DUMMY_HASH);
  if (!user || !ok) return res.status(401).json({ error: 'BAD_LOGIN' });
  if (user.status === 'suspended') return res.status(403).json({ error: 'ACCOUNT_SUSPENDED' });
  setSession(res, user.id);
  res.json({ user: publicUser(user) });
});

router.post('/logout', (req, res) => {
  clearSession(res);
  res.json({ ok: true });
});

module.exports = router;
