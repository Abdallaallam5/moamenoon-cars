// Downloads a full copy of the database (users, cars, favourites) to a JSON file on this computer.
//   npm run backup                 -> backups/moamenoon-YYYY-MM-DD.json
//   npm run backup -- my-file.json -> writes exactly there
// MongoDB Atlas' free plan has no automatic backups, so run this regularly (e.g. once a week).
// Photos live in Cloudinary and are not part of this file.
const fs = require('fs');
const path = require('path');
const cfg = require('../server/config');
const { col, close } = require('../server/db');

(async () => {
  const dest = path.resolve(process.argv[2] || path.join(cfg.ROOT, 'backups', `moamenoon-${new Date().toISOString().slice(0, 10)}.json`));
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const out = { exported_at: new Date().toISOString(), database: cfg.MONGODB_DB, collections: {} };
  for (const name of ['users', 'cars', 'favorites', 'counters']) {
    out.collections[name] = await (await col(name)).find({}).toArray();
  }
  fs.writeFileSync(dest, JSON.stringify(out, null, 1), { mode: 0o600 });
  const counts = Object.entries(out.collections).map(([k, v]) => `${k}: ${v.length}`).join(', ');
  console.log(`Backup written to ${dest} (${(fs.statSync(dest).size / 1024).toFixed(0)} KB) - ${counts}`);
  console.log('Keep this file private: it contains users\' emails, phone numbers and password hashes.');
  await close();
})().catch((e) => {
  console.error(`Backup failed: ${e.message}`);
  process.exit(1);
});
