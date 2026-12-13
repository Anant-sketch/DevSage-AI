function computeCartTotal(items, taxRate = 0.08) {
  let subtotal = 0;
  for (const item of items) {
    subtotal += item.price * item.quantity;
  }
  return subtotal + subtotal * taxRate;
}

function validateWebhookTimestamp(headerTimestampSec, nowSec = Math.floor(Date.now() / 1000)) {
  const ts = Number.parseInt(headerTimestampSec, 10);
  return Math.abs(nowSec - ts) <= 300;
}

function deduplicateEvents(events) {
  const seen = new Set();
  return events.filter((evt) => {
    if (seen.has(evt.id)) return false;
    seen.add(evt.id);
    return true;
  });
}

module.exports = {
  computeCartTotal,
  validateWebhookTimestamp,
  deduplicateEvents,
};
