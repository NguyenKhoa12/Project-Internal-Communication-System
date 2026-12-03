// Tạo bộ đếm giới hạn
export function createLimiter({ max, windowMs }) {
  const hits = new Map();

  const recent = (key, now) => (hits.get(key) || []).filter((time) => now - time < windowMs);

  // Số giây phải chờ
  function waitSeconds(list, count, now) {
    if (list.length + count <= max) return 0;
    const oldest = list[Math.max(0, list.length + count - max - 1)] ?? now;
    return Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
  }

  setInterval(() => {
    const now = Date.now();
    hits.forEach((list, key) => {
      if (!list.some((time) => now - time < windowMs)) hits.delete(key);
    });
  }, windowMs).unref();

  return {
    // Ghi nhận lượt
    take(key, count = 1) {
      const now = Date.now();
      const list = recent(key, now);
      const wait = waitSeconds(list, count, now);
      if (!wait) for (let i = 0; i < count; i += 1) list.push(now);
      hits.set(key, list);
      return wait;
    },
    // Ghi nhận một lần
    hit(key) {
      const now = Date.now();
      const list = recent(key, now);
      list.push(now);
      hits.set(key, list);
      return list.length;
    },
    // Đang vượt giới hạn chưa
    blocked(key) {
      const now = Date.now();
      return waitSeconds(recent(key, now), 1, now);
    },
    reset(key) {
      hits.delete(key);
    },
    // Các khóa thỏa điều kiện
    keys(filter) {
      return [...hits.keys()].filter(filter);
    },
  };
}

// Trả 429 kèm số giây phải chờ
export function sendRateLimited(res, wait) {
  res.set('Retry-After', String(wait));
  return res.status(429).json({ error: 'rate_limited', retryAfter: wait });
}

// Giới hạn theo tài khoản
export function limitPerAccount(name, { max, windowMs }) {
  const limiter = createLimiter({ max, windowMs });
  return (req, res, next) => {
    const wait = limiter.take(`${name}:${req.account?.id ?? req.ip}`);
    return wait ? sendRateLimited(res, wait) : next();
  };
}
