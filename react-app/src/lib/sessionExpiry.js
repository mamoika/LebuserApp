const MAX_TIMEOUT_MS = 24 * 60 * 60 * 1000;

export function scheduleSessionExpiry(value, expire, clock = globalThis, now = Date.now) {
  const expiresAt = Date.parse(value);
  if (!Number.isFinite(expiresAt)) return undefined;

  let timeout;
  const check = () => {
    const remaining = expiresAt - now();
    if (remaining <= 0) expire();
    else timeout = clock.setTimeout(check, Math.min(remaining, MAX_TIMEOUT_MS));
  };
  check();

  return () => clock.clearTimeout(timeout);
}
