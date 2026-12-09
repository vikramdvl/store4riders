import { describe, it, expect, vi, beforeEach } from "vitest";
import mongoose from "mongoose";
import { BrandService } from "../brand.service";
import { BrandRepository } from "../brand.repository";
import { ProductModel } from "../../product/product.model";
import { clearBrandCaches } from "../../../core/cache/redis";

describe("BrandService - Metadata and URL Resolution", () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await clearBrandCaches();
  });

  it("should resolve Axor Helmets metadata and return enriched data", async () => {
    vi.spyOn(BrandRepository, "findBySlug").mockResolvedValue(null);

    const brand = await BrandService.getBrandById("axor-helmets");
    expect(brand).toBeDefined();
    expect(brand.name).toBe("Axor Helmets");
    expect(brand.slug).toBe("axor-helmets");
    expect(brand.faqs?.length).toBe(8);
    expect(brand.metaTitle).toContain("Axor Helmets");
  });

  it("should resolve brand via aliases (e.g. rynox-gears -> rynox-gear)", async () => {
    vi.spyOn(BrandRepository, "findBySlug").mockResolvedValue(null);

    const brand = await BrandService.getBrandById("rynox-gears");
    expect(brand).toBeDefined();
    expect(brand.name).toBe("Rynox Gear");
    expect(brand.slug).toBe("rynox-gear");
    expect(brand.aliases).toContain("rynox-gears");
    expect(brand.faqs?.length).toBe(5);
  });

  it("should resolve brand via live URL slug (e.g. rolon-chain-sprocket-kits -> rolon)", async () => {
    vi.spyOn(BrandRepository, "findBySlug").mockResolvedValue(null);

    const brand = await BrandService.getBrandById("rolon-chain-sprocket-kits");
    expect(brand).toBeDefined();
    expect(brand.name).toBe("Rolon");
    expect(brand.slug).toBe("rolon");
    expect(brand.aliases).toContain("rolon-chain-sprocket-kits");
    expect(brand.faqs?.length).toBe(10);
  });

  it("should enrich existing database brand with missing description or faqs", async () => {
    vi.spyOn(BrandRepository, "findBySlug").mockResolvedValue({
      _id: "db-id-123",
      name: "SMK Helmets",
      slug: "smk-helmets",
      isActive: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as any);

    const brand = await BrandService.getBrandById("smk-helmets");
    expect(brand).toBeDefined();
    expect(brand._id).toBe("db-id-123");
    expect(brand.description).toContain("European styling meets world-class manufacturing");
    expect(brand.faqs?.length).toBe(7);
  });

  it("should correctly handle missing brands stubs (e.g. sas-tec, shoerella)", async () => {
    vi.spyOn(BrandRepository, "findBySlug").mockResolvedValue(null);

    const sasTec = await BrandService.getBrandById("sas-tec");
    expect(sasTec).toBeDefined();
    expect(sasTec.name).toBe("SAS-TEC");
    expect(sasTec.faqs?.length).toBeGreaterThanOrEqual(1);

    const shoerella = await BrandService.getBrandById("shoerella");
    expect(shoerella).toBeDefined();
    expect(shoerella.name).toBe("Shoerella");
  });

  it("should resolve Parani (Engineered by Sena) and aliases like parani-m10", async () => {
    vi.spyOn(BrandRepository, "findBySlug").mockResolvedValue(null);

    const parani = await BrandService.getBrandById("parani");
    expect(parani).toBeDefined();
    expect(parani.name).toBe("Parani");
    expect(parani.slug).toBe("parani");
    expect(parani.faqs?.length).toBe(5);
    expect(parani.metaTitle).toContain("Parani");

    const paraniByAlias = await BrandService.getBrandById("parani-m10");
    expect(paraniByAlias).toBeDefined();
    expect(paraniByAlias.slug).toBe("parani");
  });

  it("should return only DB brands in getAllBrands without auto-seeding static metadata or ProductModel.distinct", async () => {
    vi.spyOn(BrandRepository, "findAll").mockResolvedValue([
      {
        _id: "db-1",
        name: "Custom Shop Brand",
        slug: "custom-shop-brand",
        isActive: true,
        showInMenu: "false" as any,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
      {
        _id: "db-2",
        name: "Axor Helmets",
        slug: "axor-helmet",
        aliases: ["axor", "axor-helmets"],
        isActive: true,
        showInMenu: true,
        menuGroup: "Helmet Brands",
        menuGroups: ["Helmet Brands"],
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
    ]);
    const insertManySpy = vi.spyOn(BrandRepository, "insertManySafe");
    const productDistinctSpy = vi.spyOn(ProductModel, "distinct");

    const all = await BrandService.getAllBrands(true);
    expect(all.length).toBe(2);
    expect(insertManySpy).not.toHaveBeenCalled();
    expect(productDistinctSpy).not.toHaveBeenCalled();

    // Custom shop brand normalized to boolean false
    const custom = all.find((b) => b.slug === "custom-shop-brand");
    expect(custom).toBeDefined();
    expect(custom?.showInMenu).toBe(false);

    // Explicit DB menu visibility preserved
    const axor = all.find((b) => b.slug === "axor-helmet");
    expect(axor).toBeDefined();
    expect(axor?.showInMenu).toBe(true);
    expect(axor?.menuGroup).toBe("Helmet Brands");
    expect(axor?.menuGroups).toEqual(["Helmet Brands"]);
  });

  it("should filter out inactive brands when includeInactive is false", async () => {
    vi.spyOn(BrandRepository, "findAll").mockResolvedValue([
      {
        _id: "db-active",
        name: "Active Helmet Brand",
        slug: "active-helmet-brand",
        isActive: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
      {
        _id: "db-inactive",
        name: "Old Discontinued Brand",
        slug: "old-discontinued-brand",
        isActive: false,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
    ]);

    const activeOnly = await BrandService.getAllBrands(false);
    expect(activeOnly.some((b) => b.slug === "old-discontinued-brand")).toBe(false);

    const allWithInactive = await BrandService.getAllBrands(true);
    expect(allWithInactive.some((b) => b.slug === "old-discontinued-brand")).toBe(true);
  });

  it("should create brand successfully via createBrand", async () => {
    const mockCreated = {
      _id: "new-brand-id",
      name: "Shark Helmets",
      slug: "shark-helmets",
      isActive: true,
      showInMenu: false,
    } as any;
    vi.spyOn(BrandRepository, "create").mockResolvedValue(mockCreated);

    const res = await BrandService.createBrand({
      name: "Shark Helmets",
      slug: "shark-helmets",
    });
    expect(res).toBeDefined();
    expect(res.name).toBe("Shark Helmets");
    expect(res.slug).toBe("shark-helmets");
  });

  it("should update brand and showInMenu status via updateBrand", async () => {
    const mockUpdated = {
      _id: "brand-123",
      name: "Axor Helmets",
      slug: "axor-helmets",
      showInMenu: false,
      isActive: true,
    } as any;
    vi.spyOn(BrandRepository, "findById").mockResolvedValue({
      _id: "brand-123",
      name: "Axor Helmets",
      slug: "axor-helmets",
    } as any);
    vi.spyOn(BrandRepository, "update").mockResolvedValue(mockUpdated);

    const res = await BrandService.updateBrand("brand-123", { showInMenu: false });
    expect(res).toBeDefined();
    expect(res.showInMenu).toBe(false);
  });

  it("should delete brand successfully via deleteBrand", async () => {
    const mockDeleted = {
      _id: "brand-del",
      name: "Delete Me",
      slug: "delete-me",
    } as any;
    vi.spyOn(BrandRepository, "findById").mockResolvedValue(null);
    vi.spyOn(BrandRepository, "findBySlug").mockResolvedValue(null);
    vi.spyOn(BrandRepository, "delete").mockResolvedValue(mockDeleted);

    const res = await BrandService.deleteBrand("brand-del");
    expect(res).toBeDefined();
    expect(res.slug).toBe("delete-me");
  });

  it("should tombstone deleted static/catalog brands (e.g. parani) so getAllBrands does not resurrect them and getBrandById throws NotFoundError", async () => {
    const tombstone = {
      _id: "db-parani",
      name: "Parani",
      slug: "parani",
      isDeleted: true,
      isActive: false,
      showInMenu: false,
      menuGroup: "",
      menuGroups: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as any;

    vi.spyOn(BrandRepository, "findById").mockResolvedValue({
      _id: "db-parani",
      name: "Parani",
      slug: "parani",
      isActive: true,
      showInMenu: true,
    } as any);
    vi.spyOn(BrandRepository, "update").mockResolvedValue(tombstone);

    const deleted = await BrandService.deleteBrand("db-parani");
    expect(deleted.isDeleted).toBe(true);
    expect(deleted.isActive).toBe(false);
    expect(deleted.showInMenu).toBe(false);

    vi.spyOn(BrandRepository, "findAll").mockResolvedValue([tombstone]);
    const all = await BrandService.getAllBrands(true);
    expect(all.some((b) => b.slug === "parani")).toBe(false);

    vi.spyOn(BrandRepository, "findBySlug").mockResolvedValue(tombstone);
    await expect(BrandService.getBrandById("parani")).rejects.toThrow("Brand not found");
  });

  it("should preserve admin menu edits (hide from submenu or reassigned menuGroups) for default navbar brands", async () => {
    vi.spyOn(BrandRepository, "findAll").mockResolvedValue([
      {
        _id: "db-axor",
        name: "Axor Helmets",
        slug: "axor-helmets",
        isActive: true,
        showInMenu: false,
        menuGroup: "",
        menuGroups: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
      {
        _id: "db-smk",
        name: "SMK Helmets",
        slug: "smk-helmets",
        isActive: true,
        showInMenu: true,
        menuGroup: "Riding Gear",
        menuGroups: ["Riding Gear"],
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
    ]);

    const all = await BrandService.getAllBrands(true);
    const axor = all.find((b) => b.slug === "axor-helmets");
    expect(axor?.showInMenu).toBe(false);
    expect(axor?.menuGroups).toEqual([]);
    expect(axor?.menuGroup).toBe("");

    const smk = all.find((b) => b.slug === "smk-helmets");
    expect(smk?.showInMenu).toBe(true);
    expect(smk?.menuGroups).toEqual(["Riding Gear"]);
    expect(smk?.menuGroup).toBe("Riding Gear");
  });

  it("should restore a previously deleted brand tombstone when re-created via createBrand", async () => {
    vi.spyOn(BrandRepository, "findBySlug").mockResolvedValue({
      _id: "db-parani",
      name: "Parani",
      slug: "parani",
      isDeleted: true,
      isActive: false,
      showInMenu: false,
    } as any);
    const updateSpy = vi.spyOn(BrandRepository, "update").mockResolvedValue({
      _id: "db-parani",
      name: "Parani",
      slug: "parani",
      isDeleted: false,
      isActive: true,
      showInMenu: true,
    } as any);

    const restored = await BrandService.createBrand({
      name: "Parani",
      slug: "parani",
      isActive: true,
      showInMenu: true,
    });
    expect(updateSpy).toHaveBeenCalledWith(
      "db-parani",
      expect.objectContaining({ slug: "parani", isDeleted: false })
    );
    expect(restored?.isDeleted).toBe(false);
  });

  it("should paginate DB brands correctly via getPaginatedBrands without inflating from static catalog", async () => {
    vi.spyOn(BrandRepository, "findAll").mockResolvedValueOnce([]);
    const emptyRes = await BrandService.getPaginatedBrands({ page: 1, limit: 10 });
    expect(emptyRes.items).toEqual([]);
    expect(emptyRes.totalCount).toBe(0);

    await clearBrandCaches();

    const dbBrands = Array.from({ length: 12 }, (_, idx) => ({
      _id: `db-page-${idx + 1}`,
      name: idx === 0 ? "Axor Helmets" : `Test Brand ${idx + 1}`,
      slug: idx === 0 ? "axor-helmet" : `test-brand-${idx + 1}`,
      isActive: true,
      showInMenu: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    })) as any[];
    vi.spyOn(BrandRepository, "findAll").mockResolvedValue(dbBrands);

    const page1 = await BrandService.getPaginatedBrands({ page: 1, limit: 10 });
    expect(page1.items.length).toBe(10);
    expect(page1.totalCount).toBe(12);

    const page2 = await BrandService.getPaginatedBrands({ page: 2, limit: 10 });
    expect(page2.items.length).toBe(2);
    expect(page1.items[0].slug).not.toBe(page2.items[0].slug);

    const searchRes = await BrandService.getPaginatedBrands({ search: "Axor" });
    expect(searchRes.items.length).toBe(1);
    expect(searchRes.items[0].slug).toBe("axor-helmet");
  });

  it("should never auto-promote hidden ls2-helmets and strictly honor DB showInMenu", async () => {
    vi.spyOn(BrandRepository, "findAll").mockResolvedValue([
      {
        _id: "db-ls2-auto",
        name: "LS2 Helmets",
        slug: "ls2-helmets",
        isActive: true,
        showInMenu: false,
        menuGroup: "",
        menuGroups: [],
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
    ]);

    const hiddenRes = await BrandService.getAllBrands(true);
    const ls2Hidden = hiddenRes.find((b) => b.slug === "ls2-helmets");
    expect(ls2Hidden?.showInMenu).toBe(false);
    expect(ls2Hidden?.menuGroup).toBe("");
    expect(ls2Hidden?.menuGroups).toEqual([]);

    await clearBrandCaches();

    vi.spyOn(BrandRepository, "findAll").mockResolvedValue([
      {
        _id: "db-ls2-explicit",
        name: "LS2 Helmets",
        slug: "ls2-helmets",
        isActive: true,
        showInMenu: true,
        menuGroup: "Helmet Brands",
        menuGroups: ["Helmet Brands"],
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
    ]);

    const explicitRes = await BrandService.getAllBrands(true);
    const ls2Shown = explicitRes.find((b) => b.slug === "ls2-helmets");
    expect(ls2Shown?.showInMenu).toBe(true);
    expect(ls2Shown?.menuGroup).toBe("Helmet Brands");
    expect(ls2Shown?.menuGroups).toEqual(["Helmet Brands"]);
  });

  it("should resolve K&N Bike Air Filter across alias slugs and encoded ampersands while preserving DB visibility", async () => {
    const dbKnRecord = {
      _id: "db-kn-1",
      name: "K&N Bike Air Filter",
      slug: "k-n-bike-air-filter",
      aliases: ["kn-bike-air-filter"],
      isActive: true,
      showInMenu: false,
      menuCustomized: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as any;

    vi.spyOn(BrandRepository, "findBySlug").mockImplementation(async (slug: string) => {
      return slug === "k-n-bike-air-filter" ? dbKnRecord : null;
    });

    for (const lookupSlug of ["k-n-bike-air-filter", "kn-bike-air-filter", "k-n", "kn", "k&n", "k%26n"]) {
      const resolved = await BrandService.getBrandById(lookupSlug);
      expect(resolved).toBeDefined();
      expect(resolved.slug).toBe("k-n-bike-air-filter");
      expect(resolved.name).toBe("K&N Bike Air Filter");
      expect(resolved.showInMenu).toBe(false);
    }
  });

  it("should resolve Axor alias lookups to existing DB axor-helmet without duplicating or seeding", async () => {
    const dbAxorHelmet = {
      _id: "db-axor-helmet",
      name: "Axor Helmets",
      slug: "axor-helmet",
      aliases: ["axor", "axor-helmets"],
      isActive: true,
      showInMenu: true,
      menuGroup: "Helmet Brands",
      menuGroups: ["Helmet Brands"],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as any;

    vi.spyOn(BrandRepository, "findBySlug").mockResolvedValue(null);
    const aliasSpy = vi
      .spyOn(BrandRepository, "findByAnySlugOrAlias")
      .mockResolvedValue(dbAxorHelmet);
    const insertManySpy = vi.spyOn(BrandRepository, "insertManySafe");

    const originalReadyState = mongoose.connection.readyState;
    Object.defineProperty(mongoose.connection, "readyState", {
      value: 1,
      configurable: true,
    });
    try {
      const byAxor = await BrandService.getBrandById("axor");
      expect(byAxor._id).toBe("db-axor-helmet");
      expect(byAxor.slug).toBe("axor-helmet");
      expect(aliasSpy).toHaveBeenCalledWith(
        expect.arrayContaining(["axor", "axor-helmets"])
      );
      expect(insertManySpy).not.toHaveBeenCalled();

      await clearBrandCaches();
      const byAxorHelmets = await BrandService.getBrandById("axor-helmets");
      expect(byAxorHelmets._id).toBe("db-axor-helmet");
      expect(byAxorHelmets.slug).toBe("axor-helmet");
    } finally {
      Object.defineProperty(mongoose.connection, "readyState", {
        value: originalReadyState,
        configurable: true,
      });
    }
  });

  it("should default showInMenu to false when createBrand omits menu visibility", async () => {
    vi.spyOn(BrandRepository, "findBySlug").mockResolvedValue(null);
    vi.spyOn(BrandRepository, "findAll").mockResolvedValue([]);
    const createSpy = vi.spyOn(BrandRepository, "create").mockImplementation(async (doc: any) => ({
      _id: "new-brand-1",
      ...doc,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));

    const created = await BrandService.createBrand({
      name: "Brand New CSV Brand",
      slug: "brand-new-csv-brand",
    } as any);

    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Brand New CSV Brand",
        slug: "brand-new-csv-brand",
        showInMenu: false,
        menuGroup: "",
        menuGroups: [],
      })
    );
    expect(created.showInMenu).toBe(false);
  });

  it("should throw NotFoundError for deleted tombstone brand accessed via alias", async () => {
    vi.spyOn(BrandRepository, "findBySlug").mockResolvedValue(null);
    vi.spyOn(BrandRepository, "findByAnySlugOrAlias").mockResolvedValue({
      _id: "db-axor-deleted",
      name: "Axor",
      slug: "axor",
      aliases: ["axor-helmet", "axor-helmets"],
      isDeleted: true,
    } as any);

    const originalReadyState = mongoose.connection.readyState;
    Object.defineProperty(mongoose.connection, "readyState", {
      value: 1,
      configurable: true,
    });
    try {
      await expect(BrandService.getBrandById("axor-helmets")).rejects.toThrow("Brand not found");
    } finally {
      Object.defineProperty(mongoose.connection, "readyState", {
        value: originalReadyState,
        configurable: true,
      });
    }
  });
});
