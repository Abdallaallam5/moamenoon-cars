const { MongoClient } = require('mongodb');
const { MONGODB_URI, MONGODB_DB } = require('./config');

/*
 * MongoDB collections
 *   users      { _id: Number, email, name, phone, business, pass_hash, role, status, lang, reason, created_at, decided_at }
 *   cars       { _id: Number, owner_id, category, brand, brand_lc, model, year, condition, price, mileage, transmission, fuel,
 *                color, engine_cc, description, whatsapp, status, reject_reason, featured, created_at, updated_at,
 *                published_at, sort_date, images: [{ id, public_id, version }] }
 *   favorites  { user_id, car_id }
 *   counters   { _id: <collection>, seq }   -> short numeric ids (they appear in URLs and in the UI)
 *
 * One client is shared by every request handled by the same server instance (important on Vercel, where each
 * instance serves many requests and new connections are slow).
 */
const cache = globalThis.__moamenoonMongo || (globalThis.__moamenoonMongo = { client: null, db: null, ready: null });

async function connect() {
  if (!MONGODB_URI) throw new Error('MONGODB_URI is missing (.env on your laptop, Environment Variables on Vercel).');
  const client = new MongoClient(MONGODB_URI, { maxPoolSize: 10, serverSelectionTimeoutMS: 8000, appName: 'moamenoon' });
  await client.connect();
  const db = client.db(MONGODB_DB);
  await ensureIndexes(db);
  cache.client = client;
  cache.db = db;
  return db;
}

function getDb() {
  if (cache.db) return Promise.resolve(cache.db);
  if (!cache.ready) {
    cache.ready = connect().catch((e) => {
      cache.ready = null; // let the next request try again
      throw e;
    });
  }
  return cache.ready;
}

async function ensureIndexes(db) {
  const feed = { featured: -1, sort_date: -1, _id: -1 };
  await Promise.all([
    db.collection('users').createIndex({ email: 1 }, { unique: true }),
    db.collection('users').createIndex({ role: 1, status: 1, created_at: -1 }),
    // match the public list's sort so MongoDB reads the page straight from the index
    db.collection('cars').createIndex({ status: 1, ...feed }),
    db.collection('cars').createIndex({ category: 1, status: 1, ...feed }),
    db.collection('cars').createIndex({ brand_lc: 1, status: 1, ...feed }),
    db.collection('cars').createIndex({ owner_id: 1 }),
    db.collection('favorites').createIndex({ user_id: 1, car_id: 1 }, { unique: true }),
    db.collection('favorites').createIndex({ car_id: 1 }),
  ]);
}

const col = async (name) => (await getDb()).collection(name);

/** Next short numeric id for a collection ("users", "cars", "images"). */
async function nextId(name) {
  const r = await (await col('counters')).findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
  return r.seq;
}

async function close() {
  if (cache.client) await cache.client.close();
  cache.client = cache.db = cache.ready = null;
}

module.exports = { getDb, col, nextId, close };
