import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { SettingModel } from "../setting.model";
import { SettingValidator } from "../setting.validator";
import { SettingRepository } from "../setting.repository";
import { SettingController } from "../setting.controller";
import { checkAdmin } from "../../../core/middlewares/admin";
import { checkPermission } from "../../../core/middlewares/permission";
import { PermissionAction } from "../../../core/config/permissions";
import * as redisCache from "../../../core/cache/redis";

describe("Backend Footer & Policy Pages — End-to-End Persistence & Auto-Delete Guards", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe("1. No Auto-Delete / TTL Index Guard on SettingModel", () => {
    it("has zero TTL (expireAfterSeconds / expires) indexes on SettingModel", () => {
      const indexes = SettingModel.schema.indexes();
      for (const [, options] of indexes) {
        expect(options).not.toHaveProperty("expireAfterSeconds");
        expect(options).not.toHaveProperty("expires");
      }

      SettingModel.schema.eachPath((_pathName, schemaType: any) => {
        expect(schemaType?.options?.expires).toBeUndefined();
      });
    });
  });

  describe("2. SettingValidator (Zod) Guards for Footer & Policy Pages", () => {
    it("accepts valid footerConfig edits, additions, and empty deleted link arrays", async () => {
      const req = new NextRequest("http://localhost:4000/api/v1/admin/settings", {
        method: "PUT",
        body: JSON.stringify({
          footerConfig: {
            aboutText: "Updated bio",
            showContact: false,
            showSocialLinks: false,
            column1Title: "CUSTOM COL 1",
            column1Links: [],
            column2Links: [{ label: "Support", url: "/rider-assist", openInNewTab: true }],
            bottomLinks: [],
          },
        }),
      });

      const validated = await SettingValidator.validateUpdateSettings(req);
      expect(validated.footerConfig?.aboutText).toBe("Updated bio");
      expect(validated.footerConfig?.showContact).toBe(false);
      expect(validated.footerConfig?.column1Links).toEqual([]);
      expect(validated.footerConfig?.column2Links).toHaveLength(1);
    });

    it("rejects footer link with empty label or empty url", async () => {
      const req = new NextRequest("http://localhost:4000/api/v1/admin/settings", {
        method: "PUT",
        body: JSON.stringify({
          footerConfig: {
            column1Links: [{ label: "", url: "/warranty" }],
          },
        }),
      });

      await expect(SettingValidator.validateUpdateSettings(req)).rejects.toThrow(/Label is required/i);
    });

    it("accepts policyPages updates including cleared contentHtml and isActive=false", async () => {
      const req = new NextRequest("http://localhost:4000/api/v1/settings", {
        method: "PUT",
        body: JSON.stringify({
          policyPages: [
            {
              slug: "returns-replacements-store4riders",
              title: "Returns & Exchanges",
              subtitle: "",
              contentHtml: "",
              isActive: false,
            },
          ],
        }),
      });

      const validated = await SettingValidator.validateUpdateSettings(req);
      expect(validated.policyPages).toHaveLength(1);
      expect(validated.policyPages?.[0].isActive).toBe(false);
      expect(validated.policyPages?.[0].contentHtml).toBe("");
    });

    it("rejects policyPage without slug or title", async () => {
      const req = new NextRequest("http://localhost:4000/api/v1/settings", {
        method: "PUT",
        body: JSON.stringify({
          policyPages: [{ slug: "warranty", title: "", contentHtml: "<p>Hi</p>" }],
        }),
      });

      await expect(SettingValidator.validateUpdateSettings(req)).rejects.toThrow(/Title is required/i);
    });
  });

  describe("3. SettingRepository Atomic Save & Cache Expiry Persistence", () => {
    it("persists footerConfig via findOneAndUpdate and refreshes Redis cache", async () => {
      const existingDoc = new SettingModel({
        taxRate: 18,
        freeShippingThreshold: 999,
        shippingCost: 49,
        enabledGateways: ["payu", "cod"],
        codPartialPaymentEnabled: false,
        packagePresets: [{ name: "Box", length: 10, breadth: 10, height: 10 }],
      });

      vi.spyOn(SettingRepository, "getSettings").mockResolvedValue(existingDoc as any);
      const updateSpy = vi.spyOn(SettingModel, "findOneAndUpdate").mockReturnValue({
        lean: vi.fn().mockReturnValue({
          exec: vi.fn().mockResolvedValue({
            ...existingDoc.toObject(),
            footerConfig: {
              aboutText: "Saved Footer Bio",
              column1Title: "EXCHANGE",
              column1Links: [{ label: "Warranty", url: "/warranty", openInNewTab: false }],
            },
          }),
        }),
      } as any);

      const delCacheSpy = vi.spyOn(redisCache, "deleteCache").mockResolvedValue(undefined as any);
      const setCacheSpy = vi.spyOn(redisCache, "setCache").mockResolvedValue(undefined as any);

      const result = await SettingRepository.updateSettings({
        footerConfig: {
          aboutText: "Saved Footer Bio",
          column1Title: "EXCHANGE",
          column1Links: [{ label: "Warranty", url: "/warranty", openInNewTab: false }],
        },
      });

      expect(updateSpy).toHaveBeenCalledWith(
        {},
        {
          $set: {
            footerConfig: {
              aboutText: "Saved Footer Bio",
              column1Title: "EXCHANGE",
              column1Links: [{ label: "Warranty", url: "/warranty", openInNewTab: false }],
            },
          },
        },
        { new: true, runValidators: true }
      );
      expect(delCacheSpy).toHaveBeenCalledWith("store_settings");
      expect(setCacheSpy).toHaveBeenCalledWith("store_settings", expect.any(Object), 3600);
      expect(result.footerConfig?.aboutText).toBe("Saved Footer Bio");
    });

    it("preserves custom footerConfig and policyPages after Redis cache expires (DB fallback)", async () => {
      vi.spyOn(redisCache, "getCache").mockResolvedValue(null);
      const setCacheSpy = vi.spyOn(redisCache, "setCache").mockResolvedValue(undefined as any);

      const dbDoc = new SettingModel({
        taxRate: 18,
        freeShippingThreshold: 999,
        shippingCost: 49,
        enabledGateways: ["payu", "cod"],
        codPartialPaymentEnabled: false,
        packagePresets: [{ name: "Box", length: 10, breadth: 10, height: 10 }],
        footerConfig: {
          aboutText: "Persisted After Cache Expiry",
          column1Title: "CUSTOM EXCHANGE",
          column1Links: [{ label: "Warranty", url: "/warranty", openInNewTab: false }],
          column2Title: "CUSTOM SUPPORT",
          column2Links: [{ label: "Rider Assist", url: "/rider-assist", openInNewTab: false }],
          column3Title: "CUSTOM POLICIES",
          column3Links: [{ label: "Legal", url: "/legal-stuff", openInNewTab: false }],
          column4Title: "CUSTOM ABOUT",
          column4Links: [{ label: "About us", url: "/about-us-store4riders", openInNewTab: false }],
          bottomLinks: [{ label: "Privacy", url: "/privacy-policy-cookie-restriction-mode", openInNewTab: false }],
        },
        policyPages: [
          {
            slug: "about-us-store4riders",
            title: "Persisted About Us",
            contentHtml: "<p>Still here after 1 hour</p>",
            isActive: true,
          },
        ],
      });

      vi.spyOn(SettingModel, "findOne").mockResolvedValue(dbDoc as any);
      const updateOneSpy = vi.spyOn(SettingModel, "updateOne").mockResolvedValue({} as any);

      const loaded = await SettingRepository.getSettings();

      expect(loaded.footerConfig?.aboutText).toBe("Persisted After Cache Expiry");
      expect(loaded.footerConfig?.column1Title).toBe("CUSTOM EXCHANGE");
      expect(loaded.policyPages?.[0]?.title).toBe("Persisted About Us");
      expect(loaded.policyPages?.[0]?.contentHtml).toBe("<p>Still here after 1 hour</p>");
      // Clean canonical URLs should NOT trigger any migration rewrite on read
      expect(updateOneSpy).not.toHaveBeenCalled();
      expect(setCacheSpy).toHaveBeenCalledWith("store_settings", expect.any(Object), 3600);
    });

    it("does NOT rewrite short preset URLs or strip intentional links/empty arrays after cache expiry", async () => {
      vi.spyOn(redisCache, "getCache").mockResolvedValue(null);
      vi.spyOn(redisCache, "setCache").mockResolvedValue(undefined as any);

      const dbDoc = new SettingModel({
        taxRate: 18,
        freeShippingThreshold: 999,
        shippingCost: 49,
        enabledGateways: ["payu", "cod"],
        codPartialPaymentEnabled: false,
        packagePresets: [{ name: "Box", length: 10, breadth: 10, height: 10 }],
        footerConfig: {
          column1Title: "COL 1",
          column1Links: [
            { label: "Short Shipping", url: "/shipping", openInNewTab: false },
            { label: "Privacy in Col 1", url: "/privacy", openInNewTab: false },
          ],
          column2Title: "COL 2",
          column2Links: [{ label: "About in Col 2", url: "/about-us", openInNewTab: false }],
          column3Title: "COL 3",
          column3Links: [],
          column4Title: "COL 4",
          column4Links: [{ label: "Terms Short", url: "/terms", openInNewTab: false }],
          bottomLinks: [],
        },
      });

      vi.spyOn(SettingModel, "findOne").mockResolvedValue(dbDoc as any);
      const updateOneSpy = vi.spyOn(SettingModel, "updateOne").mockResolvedValue({} as any);

      const loaded = await SettingRepository.getSettings();

      expect(updateOneSpy).not.toHaveBeenCalled();
      expect(loaded.footerConfig?.column1Links).toHaveLength(2);
      expect(loaded.footerConfig?.column1Links?.[0]?.url).toBe("/shipping");
      expect(loaded.footerConfig?.column1Links?.[1]?.url).toBe("/privacy");
      expect(loaded.footerConfig?.column2Links?.[0]?.url).toBe("/about-us");
      expect(loaded.footerConfig?.column3Links).toEqual([]);
      expect(loaded.footerConfig?.column4Links?.[0]?.url).toBe("/terms");
    });
  });

  describe("4. Public Settings Projection & Admin/Super-Admin RBAC Guards", () => {
    it("returns footerConfig and policyPages intact in getPublicSettings", async () => {
      vi.spyOn(SettingRepository, "getSettings").mockResolvedValue({
        taxRate: 18,
        freeShippingThreshold: 999,
        shippingCost: 49,
        enabledGateways: ["payu"],
        footerConfig: { aboutText: "Public Footer Bio" },
        policyPages: [{ slug: "warranty", title: "Custom Warranty", contentHtml: "<p>2 Years</p>", isActive: true }],
      } as any);

      const res = await SettingController.getPublicSettings({});
      const json = await res.json();

      expect(json.success).toBe(true);
      expect(json.data.footerConfig.aboutText).toBe("Public Footer Bio");
      expect(json.data.policyPages[0].title).toBe("Custom Warranty");
    });

    it("allows both admin and super_admin to manage settings, and blocks customer", async () => {
      await expect(checkAdmin("u1", async () => "admin")).resolves.toBeUndefined();
      await expect(checkAdmin("u2", async () => "super_admin")).resolves.toBeUndefined();
      await expect(checkAdmin("u3", async () => "customer")).rejects.toThrow(/Admin access required/i);

      await expect(
        checkPermission("u1", PermissionAction.MANAGE_SETTINGS, async () => "admin" as any)
      ).resolves.toBeUndefined();
      await expect(
        checkPermission("u2", PermissionAction.MANAGE_SETTINGS, async () => "super_admin" as any)
      ).resolves.toBeUndefined();
      await expect(
        checkPermission("u3", PermissionAction.MANAGE_SETTINGS, async () => "customer" as any)
      ).rejects.toThrow(/Permission denied/i);
    });
  });
});
