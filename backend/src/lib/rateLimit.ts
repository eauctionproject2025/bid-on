import type { NextFunction, Request, RequestHandler, Response } from "express";

export type RateLimitOptions = {
  /** Bucket name so different limiters do not share counters. */
  name: string;
  windowMs: number;
  max: number;
  message?: string;
  keyGenerator?: (req: Request) => string;
};

type Bucket = { count: number; resetAt: number };

/**
 * Small in-memory fixed-window rate limiter (no extra dependency).
 *
 * Limitation: counters live in this process only. With multiple API
 * instances each instance enforces its own limit, so the effective limit
 * is multiplied by the instance count and resets on restart/redeploy.
 * Use a shared store (e.g. Redis) before scaling horizontally.
 */
export function rateLimit(options: RateLimitOptions): RequestHandler {
  const { name, windowMs, max } = options;
  const message = options.message ?? "Too many requests, please try again later.";
  const buckets = new Map<string, Bucket>();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const identity =
      options.keyGenerator?.(req) ??
      req.ip ??
      req.socket?.remoteAddress ??
      "unknown";
    const key = `${name}:${identity}`;

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;

    // Opportunistic cleanup so the map does not grow without bound.
    if (buckets.size > 10_000) {
      for (const [k, v] of buckets) {
        if (v.resetAt <= now) buckets.delete(k);
      }
    }

    const remaining = Math.max(0, max - bucket.count);
    res.setHeader("RateLimit-Limit", String(max));
    res.setHeader("RateLimit-Remaining", String(remaining));
    res.setHeader(
      "RateLimit-Reset",
      String(Math.ceil((bucket.resetAt - now) / 1000))
    );

    if (bucket.count > max) {
      res.setHeader(
        "Retry-After",
        String(Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)))
      );
      return res.status(429).json({ error: message });
    }
    return next();
  };
}
