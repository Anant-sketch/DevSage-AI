class RateLimiter {
  constructor(maxRequests, windowMs) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.buckets = new Map();
  }

  allowRequest(clientId, now = Date.now()) {
    const timestamps = this.buckets.get(clientId) || [];
    const recent = timestamps.filter((ts) => now - ts < this.windowMs);
    if (recent.length >= this.maxRequests) {
      return false;
    }
    recent.push(now);
    this.buckets.set(clientId, recent);
    return true;
  }

  resetClient(clientId) {
    this.buckets.delete(clientId);
  }
}

module.exports = { RateLimiter };
