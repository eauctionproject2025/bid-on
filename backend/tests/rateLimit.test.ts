import { describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { rateLimit } from "../src/lib/rateLimit";

function mockReqRes(ip = "203.0.113.10") {
  const req = { ip, socket: {} } as unknown as Request;
  const headers: Record<string, string> = {};
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    setHeader(name: string, value: string) {
      headers[name] = value;
      return this;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return { req, res: res as unknown as Response & typeof res, headers };
}

describe("rateLimit", () => {
  it("allows requests up to the limit and blocks beyond it with 429", () => {
    const limiter = rateLimit({ name: "test-basic", windowMs: 60_000, max: 2 });
    const next = vi.fn();

    for (let i = 0; i < 2; i++) {
      const { req, res } = mockReqRes();
      limiter(req, res, next);
      expect(res.statusCode).toBe(200);
    }
    expect(next).toHaveBeenCalledTimes(2);

    const { req, res, headers } = mockReqRes();
    limiter(req, res, next);
    expect(res.statusCode).toBe(429);
    expect(res.body).toEqual({
      error: "Too many requests, please try again later.",
    });
    expect(headers["Retry-After"]).toBeDefined();
    expect(next).toHaveBeenCalledTimes(2);
  });

  it("tracks different IPs separately", () => {
    const limiter = rateLimit({ name: "test-ip", windowMs: 60_000, max: 1 });
    const next = vi.fn();

    const a = mockReqRes("203.0.113.1");
    limiter(a.req, a.res, next);
    const b = mockReqRes("203.0.113.2");
    limiter(b.req, b.res, next);

    expect(a.res.statusCode).toBe(200);
    expect(b.res.statusCode).toBe(200);
    expect(next).toHaveBeenCalledTimes(2);
  });

  it("resets the counter after the window expires", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-21T00:00:00.000Z"));
      const limiter = rateLimit({ name: "test-window", windowMs: 1_000, max: 1 });
      const next = vi.fn();

      const first = mockReqRes();
      limiter(first.req, first.res, next);
      const second = mockReqRes();
      limiter(second.req, second.res, next);
      expect(second.res.statusCode).toBe(429);

      vi.advanceTimersByTime(1_001);
      const third = mockReqRes();
      limiter(third.req, third.res, next);
      expect(third.res.statusCode).toBe(200);
      expect(next).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
