// Runs work after the response has been sent (emails, deleting photos).
// On Vercel the function is frozen once it answers, so the work is registered with waitUntil to let it finish.
let waitUntil = null;
try {
  ({ waitUntil } = require('@vercel/functions'));
} catch (_) {
  /* not on Vercel: a normal Node server keeps running anyway */
}

function background(promise) {
  const p = Promise.resolve(promise).catch((e) => console.error('[background]', e));
  if (waitUntil) {
    try {
      waitUntil(p);
    } catch (_) {
      /* outside a Vercel request */
    }
  }
  return p;
}

module.exports = { background };
