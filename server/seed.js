const { col, nextId } = require('./db');
const { hashPassword, verifyPassword } = require('./auth');
const { ADMIN_EMAIL, ADMIN_PASSWORD } = require('./config');

let done = null;

/**
 * Makes sure the owner's admin account exists, using ADMIN_EMAIL / ADMIN_PASSWORD.
 * Changing ADMIN_PASSWORD and redeploying also resets the admin password.
 * Runs once per server instance.
 */
function seedAdmin() {
  if (!done) done = run().catch((e) => { done = null; throw e; });
  return done;
}

async function run() {
  if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 8) {
    console.warn('[admin] ADMIN_PASSWORD is missing or shorter than 8 characters - the admin account was not created/updated. You can also run: npm run admin');
    return;
  }
  const users = await col('users');
  const row = await users.findOne({ email: ADMIN_EMAIL });
  if (!row) {
    try {
      await users.insertOne({ _id: await nextId('users'), email: ADMIN_EMAIL, name: 'Admin', phone: '0', business: null, pass_hash: await hashPassword(ADMIN_PASSWORD), role: 'admin', status: 'active', lang: 'ar', reason: null, created_at: new Date(), decided_at: null });
      console.log(`[admin] admin account created for ${ADMIN_EMAIL}`);
    } catch (e) {
      if (!e || e.code !== 11000) throw e; // another instance created it at the same moment
    }
  } else if (row.role !== 'admin' || row.status !== 'active' || !(await verifyPassword(ADMIN_PASSWORD, row.pass_hash))) {
    await users.updateOne({ _id: row._id }, { $set: { pass_hash: await hashPassword(ADMIN_PASSWORD), role: 'admin', status: 'active' } });
    console.log('[admin] admin account updated from ADMIN_PASSWORD');
  }
}

module.exports = { seedAdmin };
