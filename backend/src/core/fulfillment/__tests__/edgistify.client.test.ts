import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const redisStore = new Map<string, string>();
const loggerInfo = vi.fn();
const loggerWarn = vi.fn();
const loggerError = vi.fn();

vi.mock("../../cache/redis", () => ({
  getCache: vi.fn(async (key: string) => redisStore.get(key) ?? null),
  setCache: vi.fn(async (key: string, val: string) => {
    redisStore.set(key, val);
  }),
  deleteCache: vi.fn(async (key: string) => {
    redisStore.delete(key);
  }),
}));

vi.mock("../../utils/logger", () => ({
  logger: {
    info: (...args: any[]) => loggerInfo(...args),
    warn: (...args: any[]) => loggerWarn(...args),
    error: (...args: any[]) => loggerError(...args),
  },
}));

import {
  EdgistifyClient,
  assertEdgistifyBaseUrlAllowed,
  clearEdgistifyTokenCache,
  getEdgistifyConfig,
  __resetEdgistifyClientStateForTests,
} from "../edgistify.client";

const TEST_CONFIG = {
  baseUrl: "https://stagingapp.edgistify.com/api_c",
  username: "test-user@example.com",
  password: "super-secret-password-123",
  marketplaceName: "Magento 2.0",
  slaHours: 48,
  priceIncludesGst: false,
  allowProduction: false,
};

function mockJsonResponse(status: number, body: unknown) {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => JSON.stringify(body),
  } as Response;
}

describe("EdgistifyClient", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    vi.clearAllMocks();
    redisStore.clear();
    __resetEdgistifyClientStateForTests();
    await clearEdgistifyTokenCache();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("blocks production URL unless EDGISTIFY_ALLOW_PRODUCTION is true and strips trailing slashes", () => {
    expect(() =>
      assertEdgistifyBaseUrlAllowed("https://app.edgistify.com/api_c", false)
    ).toThrow(/production/i);

    expect(
      assertEdgistifyBaseUrlAllowed("https://app.edgistify.com/api_c/", true)
    ).toBe("https://app.edgistify.com/api_c");

    expect(
      assertEdgistifyBaseUrlAllowed("https://stagingapp.edgistify.com/api_c///", false)
    ).toBe("https://stagingapp.edgistify.com/api_c");
  });

  it("logs in once with concurrent deduplication and caches token in Redis", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/users/login")) {
        await new Promise((r) => setTimeout(r, 20));
        return mockJsonResponse(200, {
          success: true,
          data: { token: "tok_secret_abc", company_id: 436 },
        });
      }
      return mockJsonResponse(201, { success: true, message: "Order Created Successfully!" });
    });
    globalThis.fetch = fetchMock as any;

    const [r1, r2] = await Promise.all([
      EdgistifyClient.post("/clients/orders/create", { orderId: "OD-1" }, { config: TEST_CONFIG }),
      EdgistifyClient.post("/clients/orders/create", { orderId: "OD-2" }, { config: TEST_CONFIG }),
    ]);

    expect(r1.ok).toBe(true);
    expect(r2.ok).toBe(true);

    const loginCalls = fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/users/login"));
    expect(loginCalls).toHaveLength(1);
    expect(redisStore.get("edgistify:auth_token")).toBe("tok_secret_abc");

    const allLogs = JSON.stringify([loggerInfo.mock.calls, loggerWarn.mock.calls, loggerError.mock.calls]);
    expect(allLogs).not.toContain("tok_secret_abc");
    expect(allLogs).not.toContain(TEST_CONFIG.password);
  });

  it("evicts cached token on 401, re-authenticates once, and retries the request once", async () => {
    redisStore.set("edgistify:auth_token", "expired_tok");
    let orderCallCount = 0;

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/users/login")) {
        return mockJsonResponse(200, {
          success: true,
          data: { token: "fresh_tok", company_id: 436 },
        });
      }
      orderCallCount++;
      const auth = (init?.headers as Record<string, string>)?.Authorization;
      if (auth === "Bearer expired_tok") {
        return mockJsonResponse(401, {
          success: false,
          message: "E_UNAUTHORIZED_ACCESS: Unauthorized access",
        });
      }
      return mockJsonResponse(201, { success: true, message: "Order Created Successfully!" });
    });
    globalThis.fetch = fetchMock as any;

    const res = await EdgistifyClient.post(
      "/clients/orders/create",
      { orderId: "OD-RETRY-401" },
      { config: TEST_CONFIG }
    );

    expect(res.ok).toBe(true);
    expect(res.status).toBe(201);
    expect(orderCallCount).toBe(2);
    expect(redisStore.get("edgistify:auth_token")).toBe("fresh_tok");
  });

  it("treats HTTP 200 with success:false as failure and non-retryable", async () => {
    redisStore.set("edgistify:auth_token", "valid_tok");
    globalThis.fetch = vi.fn(async () =>
      mockJsonResponse(200, {
        success: false,
        message: "Invalid Product - sku ID: UNKNOWN-SKU",
      })
    ) as any;

    const res = await EdgistifyClient.post(
      "/clients/orders/create",
      { orderId: "OD-BAD-SKU" },
      { config: TEST_CONFIG }
    );

    expect(res.ok).toBe(false);
    expect(res.status).toBe(200);
    expect(res.retryable).toBe(false);
    expect(res.code).toBe("BUSINESS_ERROR");
    expect(res.message).toContain("Invalid Product");
  });

  it("uses /w/ prefix for cancelOrder and NO /w/ prefix for returnOrder", async () => {
    redisStore.set("edgistify:auth_token", "valid_tok");
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/w/clients/orders/cancelOrder")) {
        return mockJsonResponse(400, {
          success: false,
          message: "Order cannot be cancelled at DISPATCHED stage.",
        });
      }
      return mockJsonResponse(200, {
        success: true,
        message: "Return order created successfully",
      });
    });
    globalThis.fetch = fetchMock as any;

    const cancelRes = await EdgistifyClient.cancelOrder(
      { orderId: "OD-1", cancelledSkus: [{ productSku: "SKU1", cancelledQuantity: 1, cancelledReason: "Test" }] },
      { config: TEST_CONFIG }
    );
    expect(cancelRes.ok).toBe(false);
    expect(cancelRes.status).toBe(400);
    expect(cancelRes.retryable).toBe(false);
    expect(fetchMock.mock.calls[0][0]).toBe("https://stagingapp.edgistify.com/api_c/w/clients/orders/cancelOrder");

    const returnRes = await EdgistifyClient.returnOrder(
      { orderId: "OD-1", returnSkus: [{ productSku: "SKU1", quantity: 1, returnReason: "Size issue" }] },
      { config: TEST_CONFIG }
    );
    expect(returnRes.ok).toBe(true);
    expect(fetchMock.mock.calls[1][0]).toBe("https://stagingapp.edgistify.com/api_c/clients/orders/returnOrder");
  });

  it("handles timeouts and HTTP 500 as retryable failures without throwing", async () => {
    redisStore.set("edgistify:auth_token", "valid_tok");

    globalThis.fetch = vi.fn(async () => {
      const err = new Error("timed out");
      err.name = "TimeoutError";
      throw err;
    }) as any;

    const timeoutRes = await EdgistifyClient.post(
      "/clients/orders/create",
      { orderId: "OD-TIMEOUT" },
      { config: TEST_CONFIG }
    );
    expect(timeoutRes.ok).toBe(false);
    expect(timeoutRes.status).toBe(408);
    expect(timeoutRes.retryable).toBe(true);
    expect(timeoutRes.code).toBe("TIMEOUT");

    globalThis.fetch = vi.fn(async () => mockJsonResponse(503, { message: "Service unavailable" })) as any;
    const serverErrRes = await EdgistifyClient.post(
      "/clients/orders/create",
      { orderId: "OD-503" },
      { config: TEST_CONFIG }
    );
    expect(serverErrRes.ok).toBe(false);
    expect(serverErrRes.retryable).toBe(true);
    expect(serverErrRes.code).toBe("SERVER_ERROR");
  });

  it("defaults priceIncludesGst to true (GST-inclusive) and honors explicit false override", () => {
    const prev = {
      url: process.env.EDGISTIFY_BASE_URL,
      user: process.env.EDGISTIFY_USERNAME,
      pass: process.env.EDGISTIFY_PASSWORD,
      mkt: process.env.EDGISTIFY_MARKETPLACE_NAME,
      gst: process.env.EDGISTIFY_PRICE_INCLUDES_GST,
    };
    process.env.EDGISTIFY_BASE_URL = "https://stagingapp.edgistify.com/api_c";
    process.env.EDGISTIFY_USERNAME = "rynoxtest@example.com";
    process.env.EDGISTIFY_PASSWORD = "pw";
    process.env.EDGISTIFY_MARKETPLACE_NAME = "Magento 2.0";
    delete process.env.EDGISTIFY_PRICE_INCLUDES_GST;

    try {
      expect(getEdgistifyConfig().priceIncludesGst).toBe(true);
      process.env.EDGISTIFY_PRICE_INCLUDES_GST = "false";
      expect(getEdgistifyConfig().priceIncludesGst).toBe(false);
    } finally {
      if (prev.url !== undefined) process.env.EDGISTIFY_BASE_URL = prev.url; else delete process.env.EDGISTIFY_BASE_URL;
      if (prev.user !== undefined) process.env.EDGISTIFY_USERNAME = prev.user; else delete process.env.EDGISTIFY_USERNAME;
      if (prev.pass !== undefined) process.env.EDGISTIFY_PASSWORD = prev.pass; else delete process.env.EDGISTIFY_PASSWORD;
      if (prev.mkt !== undefined) process.env.EDGISTIFY_MARKETPLACE_NAME = prev.mkt; else delete process.env.EDGISTIFY_MARKETPLACE_NAME;
      if (prev.gst !== undefined) process.env.EDGISTIFY_PRICE_INCLUDES_GST = prev.gst; else delete process.env.EDGISTIFY_PRICE_INCLUDES_GST;
    }
  });

  it("returns CONFIG_ERROR without throwing when env credentials are missing", async () => {
    const prevBase = process.env.EDGISTIFY_BASE_URL;
    const prevUser = process.env.EDGISTIFY_USERNAME;
    const prevPass = process.env.EDGISTIFY_PASSWORD;
    process.env.EDGISTIFY_BASE_URL = "";
    process.env.EDGISTIFY_USERNAME = "";
    process.env.EDGISTIFY_PASSWORD = "";

    try {
      const res = await EdgistifyClient.post("/clients/orders/create", { orderId: "OD-NO-ENV" });
      expect(res.ok).toBe(false);
      expect(res.code).toBe("CONFIG_ERROR");
      expect(res.retryable).toBe(false);
    } finally {
      if (prevBase !== undefined) process.env.EDGISTIFY_BASE_URL = prevBase;
      else delete process.env.EDGISTIFY_BASE_URL;
      if (prevUser !== undefined) process.env.EDGISTIFY_USERNAME = prevUser;
      else delete process.env.EDGISTIFY_USERNAME;
      if (prevPass !== undefined) process.env.EDGISTIFY_PASSWORD = prevPass;
      else delete process.env.EDGISTIFY_PASSWORD;
    }
  });
});
