const { col, nextId } = require('./db');
const { ValidationError, CATEGORIES } = require('./validate');
const cdn = require('./cloudinary');
const cache = require('./cache');
const { background } = require('./background');

const MAX_CARS_PER_OWNER = Number(process.env.MAX_CARS_PER_DEALER) || 300;

/** 'YYYY-MM-DD HH:MM:SS' (UTC) - the format the UI expects */
const fmt = (d) => (d instanceof Date ? d.toISOString().slice(0, 19).replace('T', ' ') : d || null);

/** Public shape - never exposes the seller's personal details. */
function toCar(r, { owner = false, admin = false } = {}) {
  const imgs = r.images || [];
  const o = r.owner || {};
  const car = {
    id: r._id,
    category: r.category,
    brand: r.brand,
    model: r.model,
    year: r.year,
    condition: r.condition,
    price: r.price ?? null,
    mileage: r.mileage ?? null,
    transmission: r.transmission ?? null,
    fuel: r.fuel ?? null,
    color: r.color ?? null,
    engine_cc: r.engine_cc ?? null,
    // public on purpose: the dealer typed it in the car form as the contact number for this listing
    whatsapp: r.whatsapp ?? null,
    status: r.status,
    featured: Boolean(r.featured),
    cover: imgs.length ? cdn.thumbUrl(imgs[0]) : null, // small version: this is what list cards load
    image_count: imgs.length,
    published_at: fmt(r.published_at),
    seller: o.role === 'admin' ? { type: 'showroom', name: null } : { type: 'dealer', name: o.business || null },
  };
  if (owner || admin) {
    car.reject_reason = r.reject_reason ?? null;
    car.created_at = fmt(r.created_at);
    car.updated_at = fmt(r.updated_at);
  }
  if (admin) {
    car.owner = { id: r.owner_id, name: o.name, email: o.email, phone: o.phone, business: o.business, role: o.role };
  }
  return car;
}

const OWNER_FIELDS = { role: 1, business: 1, name: 1, email: 1, phone: 1, lang: 1 };

async function withOwners(cars) {
  const ids = [...new Set(cars.map((c) => c.owner_id))];
  const owners = await (await col('users')).find({ _id: { $in: ids } }, { projection: OWNER_FIELDS }).toArray();
  const byId = new Map(owners.map((u) => [u._id, u]));
  return cars.map((c) => ({ ...c, owner: byId.get(c.owner_id) || {} }));
}

/** A car with its owner, or null. */
async function getCarRow(id) {
  if (!Number.isInteger(id) || id <= 0) return null;
  const car = await (await col('cars')).findOne({ _id: id });
  return car ? (await withOwners([car]))[0] : null;
}

function getDetail(row, opts) {
  const car = toCar(row, opts);
  car.description = row.description ?? null;
  car.images = (row.images || []).map((i) => ({ id: i.id, url: cdn.fullUrl(i), thumb: cdn.thumbUrl(i) }));
  return car;
}

/* ---------- listing ---------- */
const ORDERS = {
  new: { featured: -1, sort_date: -1, _id: -1 },
  price_asc: { _no_price: 1, price: 1, _id: -1 }, // cars without a price go last
  price_desc: { price: -1, _id: -1 },
};

async function listCars({ filter = {}, sort = 'new', page = 1, pageSize = 12, soldLast = false, view = {} }) {
  const cars = await col('cars');
  // soldLast: 'published' < 'sold' alphabetically, so sorting by status puts available cars first (and matches the index)
  const order = { ...(soldLast ? { status: 1 } : {}), ...(ORDERS[sort] || ORDERS.new) };
  const pipeline = [{ $match: filter }];
  if (order._no_price) pipeline.push({ $addFields: { _no_price: { $cond: [{ $eq: [{ $ifNull: ['$price', null] }, null] }, 1, 0] } } });
  pipeline.push({ $sort: order }, { $skip: (page - 1) * pageSize }, { $limit: pageSize });
  const [rows, total] = await Promise.all([cars.aggregate(pipeline).toArray(), cars.countDocuments(filter)]);
  return { items: (await withOwners(rows)).map((r) => toCar(r, view)), total, page, pageSize };
}

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const intOr = (v, d) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : d);

/** Filters shared by the public list and the favourites list. */
function publicFilters(q) {
  const f = { status: { $in: ['published', 'sold'] } };
  if (CATEGORIES.includes(q.category)) f.category = q.category;
  if (['new', 'used'].includes(q.condition)) f.condition = q.condition;
  if (typeof q.brand === 'string' && q.brand.trim()) f.brand_lc = q.brand.trim().slice(0, 60).toLowerCase();
  if (typeof q.q === 'string' && q.q.trim()) {
    const re = new RegExp(escRe(q.q.trim().slice(0, 80)), 'i');
    f.$or = [{ brand: re }, { model: re }, { color: re }];
  }
  if (intOr(q.yearMin, 0)) f.year = { $gte: intOr(q.yearMin, 0) };
  if (intOr(q.priceMax, 0)) f.price = { $lte: intOr(q.priceMax, 0) };
  return f;
}

function pageArgs(q) {
  return { page: intOr(q.page, 1), pageSize: Math.min(intOr(q.pageSize, 12), 48), sort: q.sort };
}

/* ---------- photos ---------- */
/**
 * images: the photos in display order. Each item is either
 *   { id }                                  an existing photo of this car (edits only), or
 *   { public_id, version, signature }       a photo the browser just uploaded to Cloudinary.
 */
async function resolveImages(list, uploaderId, existing = []) {
  if (!Array.isArray(list) || !list.length) throw new ValidationError('NO_IMAGES', 'images');
  if (list.length > cdn.MAX_IMAGES) throw new ValidationError('TOO_MANY_IMAGES', 'images');
  const out = [];
  const seen = new Set();
  for (const item of list) {
    let img;
    if (item && item.id !== undefined && item.public_id === undefined) {
      img = existing.find((e) => e.id === Number(item.id));
      if (!img) throw new ValidationError('BAD_IMAGE', 'images');
    } else {
      img = { ...cdn.verifyUpload(item, uploaderId), id: await nextId('images') };
    }
    if (seen.has(img.public_id)) continue;
    seen.add(img.public_id);
    out.push(img);
  }
  return out;
}

/* ---------- writes ---------- */
const now = () => new Date();

async function createCar(ownerId, d, imageList, status) {
  const cars = await col('cars');
  if ((await cars.countDocuments({ owner_id: ownerId })) >= MAX_CARS_PER_OWNER) {
    throw Object.assign(new ValidationError('CAR_LIMIT', 'cars'), { status: 409 });
  }
  const images = await resolveImages(imageList, ownerId);
  const t = now();
  const id = await nextId('cars');
  await cars.insertOne({
    _id: id,
    owner_id: ownerId,
    ...d,
    brand_lc: d.brand.toLowerCase(),
    status,
    reject_reason: null,
    featured: false,
    created_at: t,
    updated_at: t,
    published_at: status === 'published' ? t : null,
    sort_date: t,
    images,
  });
  cache.clear();
  return id;
}

/** status: new status, or undefined to leave it as is. uploaderId: who uploaded any NEW photos. */
async function updateCar(car, d, { images: imageList, status, uploaderId } = {}) {
  const images = await resolveImages(imageList, uploaderId, car.images || []);
  const set = { ...d, brand_lc: d.brand.toLowerCase(), images, updated_at: now() };
  if (status) Object.assign(set, { status, reject_reason: null });
  await (await col('cars')).updateOne({ _id: car._id }, { $set: set });
  const kept = new Set(images.map((i) => i.public_id));
  background(cdn.destroy((car.images || []).filter((i) => !kept.has(i.public_id)).map((i) => i.public_id)));
  cache.clear();
}

async function setFields(id, fields) {
  await (await col('cars')).updateOne({ _id: id }, { $set: { ...fields, updated_at: now() } });
  cache.clear();
}

async function deleteCar(car) {
  await (await col('cars')).deleteOne({ _id: car._id });
  await (await col('favorites')).deleteMany({ car_id: car._id });
  background(cdn.destroy((car.images || []).map((i) => i.public_id)));
  cache.clear();
}

/** Removes every car (and its photos) owned by a user - used when a user is deleted. */
async function deleteCarsOf(ownerId) {
  const cars = await (await col('cars')).find({ owner_id: ownerId }, { projection: { images: 1 } }).toArray();
  for (const c of cars) await deleteCar(c);
}

module.exports = { getCarRow, getDetail, toCar, listCars, publicFilters, pageArgs, createCar, updateCar, setFields, deleteCar, deleteCarsOf, fmt };
