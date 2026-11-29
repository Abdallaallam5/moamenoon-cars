// Runs the site as a normal Node server (laptop or VPS). On Vercel, app.js is used directly instead.
const app = require('./app');
const cfg = require('./server/config');
const { close } = require('./server/db');

process.on('unhandledRejection', (e) => console.error('[unhandledRejection]', e));

const server = app.listen(cfg.PORT, () => console.log(`Moamenoon showroom running on ${cfg.SITE_URL} (port ${cfg.PORT})`));
server.keepAliveTimeout = 65e3;
server.headersTimeout = 66e3;

const shutdown = (signal) => {
  console.log(`${signal} received, shutting down...`);
  server.close(() => close().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10e3).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
