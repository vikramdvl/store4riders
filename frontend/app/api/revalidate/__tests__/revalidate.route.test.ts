import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const revalidatePathMock = vi.fn();
const revalidateTagMock = vi.fn();

vi.mock("next/cache", () => ({
  revalidatePath: (...args: any[]) => revalidatePathMock(...args),
  revalidateTag: (...args: any[]) => revalidateTagMock(...args),
}));

import { POST } from "../route";

describe("POST /api/revalidate — Admin Auth Cookie & Scope Regression", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("authenticates adminAccessToken cookie with x-auth-scope: admin and revalidates requested paths", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { role: "super_admin" } }),
    } as Response);

    const req = new NextRequest("https://admin.store4riders.com/api/revalidate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: "adminAccessToken=admin_cookie_jwt",
      },
      body: JSON.stringify({
        paths: ["/", "/products", "/motorcycle-helmets/helmet-cleaners"],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);

    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\/users\/me$/),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer admin_cookie_jwt",
          "x-auth-scope": "admin",
        }),
      })
    );

    expect(revalidatePathMock).toHaveBeenCalledWith("/");
    expect(revalidatePathMock).toHaveBeenCalledWith("/products");
    expect(revalidatePathMock).toHaveBeenCalledWith("/motorcycle-helmets/helmet-cleaners");
    expect(revalidateTagMock).not.toHaveBeenCalled();

    fetchSpy.mockRestore();
  });

  it("expires the sitemap cache tag immediately when /sitemap.xml is revalidated", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, data: { role: "super_admin" } }),
    } as Response);

    const req = new NextRequest("https://www.store4riders.com/api/revalidate", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: "adminAccessToken=admin_cookie_jwt",
      },
      body: JSON.stringify({
        paths: ["/guides", "/sitemap.xml"],
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(revalidatePathMock).toHaveBeenCalledWith("/guides");
    expect(revalidatePathMock).toHaveBeenCalledWith("/sitemap.xml");
    expect(revalidateTagMock).toHaveBeenCalledWith("sitemap", { expire: 0 });

    fetchSpy.mockRestore();
  });
});
