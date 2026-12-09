import { describe, it, expect } from "vitest";
import { DEFAULT_NAV_ITEMS, NAV_SUBMENU_SECTIONS } from "../nav.constants";
import { resolveStorefrontNavItems } from "../navOverlay.utils";
import { generateNavItems } from "../../../utils/navigation.utils";
import { isLegacyNonMenuCategory } from "@/core/utils/navCategories";

describe("Navbar & Submenu Navigation Integrity Suite", () => {
  it("should have all primary navigation items defined with valid labels and hrefs", () => {
    expect(DEFAULT_NAV_ITEMS.length).toBeGreaterThanOrEqual(5);

    DEFAULT_NAV_ITEMS.forEach((item) => {
      // 1. Basic properties
      expect(item.id).toBeTruthy();
      expect(item.label.trim()).toBeTruthy();
      expect(item.href).toBeTruthy();
      expect(item.href.startsWith("/")).toBe(true);
      expect(item.href).not.toContain(" ");
      expect(item.href).not.toBe("#");
    });
  });

  it("should have valid megaMenu structure with valid subcategories and links", () => {
    const itemsWithDropdown = DEFAULT_NAV_ITEMS.filter((item) => item.hasDropdown);
    expect(itemsWithDropdown.length).toBeGreaterThan(0);

    itemsWithDropdown.forEach((item) => {
      expect(item.megaMenuItems).toBeDefined();
      expect(Array.isArray(item.megaMenuItems)).toBe(true);
      expect(item.megaMenuItems!.length).toBeGreaterThan(0);

      item.megaMenuItems!.forEach((group) => {
        // Group items validation
        expect(Array.isArray(group.items)).toBe(true);
        expect(group.items.length).toBeGreaterThan(0);

        group.items.forEach((subItem) => {
          expect(subItem.label.trim()).toBeTruthy();
          expect(subItem.href.trim()).toBeTruthy();
          expect(subItem.href.startsWith("/")).toBe(true);
          expect(subItem.href).not.toContain(" ");
          expect(subItem.href).not.toBe("#");
        });
      });
    });
  });

  it("should have valid brand links in 'Shop By Brand' section", () => {
    const brandNav = DEFAULT_NAV_ITEMS.find((item) => item.id === "shop-by-brand");
    expect(brandNav).toBeDefined();
    expect(brandNav?.megaMenuItems).toBeDefined();

    const brandGroups = brandNav!.megaMenuItems!;
    expect(brandGroups.length).toBeGreaterThanOrEqual(3);

    const allBrands = brandGroups.flatMap((g) => g.items);
    expect(allBrands.length).toBeGreaterThanOrEqual(15);

    allBrands.forEach((brand) => {
      expect(brand.label).toBeTruthy();
      expect(brand.href).toMatch(/^\/products\?brand=|^(\/brands\/)/);
    });
  });

  it("should contain critical top categories (Helmets, Riding Gear, Luggage, Accessories)", () => {
    const itemIds = DEFAULT_NAV_ITEMS.map((item) => item.id);
    expect(itemIds).toContain("helmets");
    expect(itemIds).toContain("riding-gear");
    expect(itemIds).toContain("luggage");
    expect(itemIds).toContain("accessories");
  });

  it("should have Riding Gear mega menu groups strictly ordered as Gloves -> Jackets -> Pants -> Boots -> Specialized Gear", () => {
    const ridingGearNav = DEFAULT_NAV_ITEMS.find((item) => item.id === "riding-gear");
    expect(ridingGearNav).toBeDefined();
    expect(ridingGearNav?.megaMenuItems).toBeDefined();

    const groupNames = ridingGearNav!.megaMenuItems!.map((g) => g.group);
    expect(groupNames).toEqual([
      "Riding Gloves",
      "Riding Jackets",
      "Riding Pants",
      "Riding Boots",
      "Specialized Gear",
    ]);

    // Verify Specialized Gear contains Touring Gear and Monsoon Gear
    const specializedGroup = ridingGearNav!.megaMenuItems!.find((g) => g.group === "Specialized Gear");
    expect(specializedGroup).toBeDefined();
    const specializedLabels = specializedGroup!.items.map((i) => i.label);
    expect(specializedLabels).toContain("Touring Gear");
    expect(specializedLabels).toContain("Monsoon Gear");
  });

  it("should have Exhausts as a standalone top-level item without duplicate submenu entries", () => {
    const exhaustNavItem = DEFAULT_NAV_ITEMS.find((item) => item.id === "exhausts");
    expect(exhaustNavItem).toBeDefined();
    expect(exhaustNavItem?.href).toBe("/exhausts");

    // Ensure it is not duplicated in other submenus
    DEFAULT_NAV_ITEMS.filter((item) => item.id !== "exhausts" && item.megaMenuItems).forEach((item) => {
      item.megaMenuItems!.forEach((group) => {
        const exhaustSubItem = group.items.find((sub) => sub.label.toLowerCase() === "exhausts");
        expect(exhaustSubItem).toBeUndefined();
      });
    });
  });

  it("should provide valid NAV_SUBMENU_SECTIONS mapping correctly to existing navbar items", () => {
    expect(NAV_SUBMENU_SECTIONS.length).toBeGreaterThanOrEqual(10);

    const validParentIds = new Set(DEFAULT_NAV_ITEMS.map((item) => item.id));

    NAV_SUBMENU_SECTIONS.forEach((section) => {
      expect(section.value).toContain(":");
      expect(validParentIds.has(section.parentNavId)).toBe(true);
      expect(section.label.trim()).toBeTruthy();
      expect(section.groupName.trim()).toBeTruthy();
    });
  });

  it("should filter out legacy Magento non-menu categories so they do not pollute the mega menu", () => {
    // Specific legacy slugs from Magento product-model/SEO collections
    expect(isLegacyNonMenuCategory("smk-stellar-helmet")).toBe(true);
    expect(isLegacyNonMenuCategory("smk-titan-carbon-fibre-helmets")).toBe(true);
    expect(isLegacyNonMenuCategory("axor-apex-helmet-sport-touring-performance")).toBe(true);
    expect(isLegacyNonMenuCategory("ls2-ff800-storm-ii-helmets-touring-range")).toBe(true);
    expect(isLegacyNonMenuCategory("ls2-ff320-stream-ii-daily-rider-range")).toBe(true);
    expect(isLegacyNonMenuCategory("best-helmets-under-rs5000")).toBe(true);

    // Official canonical categories should NOT be filtered
    expect(isLegacyNonMenuCategory("motorcycle-helmets")).toBe(false);
    expect(isLegacyNonMenuCategory("full-face-helmets")).toBe(false);
    expect(isLegacyNonMenuCategory("riding-gloves")).toBe(false);
  });

  it("should match brand columns in 'Shop By Brand' with preset admin menu groups", () => {
    const brandNav = DEFAULT_NAV_ITEMS.find((item) => item.id === "shop-by-brand");
    expect(brandNav).toBeDefined();
    const groups = brandNav!.megaMenuItems!.map((g) => g.group);
    expect(groups).toContain("Helmet Brands");
    expect(groups).toContain("Riding Gear");
    expect(groups).toContain("Boots & Protection");
    expect(groups).toContain("Luggage & Accessories");
    expect(groups).toContain("Parts & Performance");
  });

  it("should include LS2 Helmets under 'Helmet Brands' and keep every 'Shop By Brand' column sorted alphabetically", () => {
    const brandNav = DEFAULT_NAV_ITEMS.find((item) => item.id === "shop-by-brand");
    expect(brandNav).toBeDefined();

    const helmetGroup = brandNav!.megaMenuItems!.find((g) => g.group === "Helmet Brands");
    expect(helmetGroup).toBeDefined();
    expect(helmetGroup!.items.some((i) => i.href === "/brands/ls2-helmets" && /ls2/i.test(i.label))).toBe(true);

    brandNav!.megaMenuItems!.forEach((group) => {
      const labels = group.items.map((item) => item.label);
      const sorted = [...labels].sort((a, b) =>
        a.localeCompare(b, undefined, { sensitivity: "base" })
      );
      expect(labels).toEqual(sorted);
    });
  });

  describe("resolveStorefrontNavItems — DB Overlay & Deduplication", () => {
    it("shows custom subcategories created under Gadgets (e.g. Motorcycle Smart Display) both by parentId and by explicit gadgets:Gadgets section", () => {
      const dbCategories = [
        {
          _id: "cat_gadgets",
          name: "Gadgets",
          slug: "gadgets",
          includeInMenu: true,
          children: [
            {
              _id: "cat_smart_display",
              name: "Motorcycle Smart Display",
              slug: "motorcycle-smart-display",
              parentId: "cat_gadgets",
              includeInMenu: true,
              menuNavSection: "",
            },
            {
              _id: "cat_gps_tracker",
              name: "GPS Trackers",
              slug: "gps-trackers",
              parentId: "cat_gadgets",
              includeInMenu: true,
              menuNavSection: "gadgets:Gadgets",
            },
            {
              _id: "cat_bt_alias",
              name: "Bluetooth Intercoms",
              slug: "bluetooth-intercoms",
              parentId: "cat_gadgets",
              includeInMenu: true,
              menuNavSection: "",
            },
          ],
        },
      ];

      const resolved = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, [], dbCategories);
      const gadgetsNav = resolved.find((item) => item.id === "gadgets");
      const gadgetItems = gadgetsNav?.megaMenuItems?.[0]?.items || [];
      const hrefs = gadgetItems.map((i) => i.href);
      const labels = gadgetItems.map((i) => i.label);

      expect(hrefs).toContain("/gadgets/motorcycle-smart-display");
      expect(labels).toContain("Motorcycle Smart Display");
      expect(hrefs).toContain("/gadgets/gps-trackers");
      // Alias "bluetooth-intercoms" must NOT duplicate "Communicators"
      expect(hrefs).not.toContain("/gadgets/bluetooth-intercoms");
      expect(hrefs).toContain("/gadgets/communicators");
    });

    it("prevents duplicate Performance Air Filter and Touring Gear entries from legacy alias DB categories", () => {
      const dbCategories = [
        {
          _id: "cat_spares",
          name: "Bike Spare Parts Online",
          slug: "bike-spares",
          includeInMenu: true,
          children: [
            {
              _id: "cat_air_canonical",
              name: "Performance Air Filters",
              slug: "performance-air-filter-bike",
              parentId: "cat_spares",
              includeInMenu: true,
            },
            {
              _id: "cat_air_legacy",
              name: "Performance Air Filters for bikes",
              slug: "performance-air-filters-for-bikes",
              parentId: "cat_spares",
              includeInMenu: true,
            },
          ],
        },
        {
          _id: "cat_riding_gear",
          name: "Riding Gear",
          slug: "riding-gear",
          includeInMenu: true,
          children: [
            {
              _id: "cat_touring_legacy",
              name: "Motorcycle Touring Gear",
              slug: "motorcycle-touring-gear",
              parentId: "cat_riding_gear",
              includeInMenu: true,
              menuNavSection: "riding-gear:Specialized Gear",
            },
          ],
        },
      ];

      const resolved = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, [], dbCategories);

      const sparesNav = resolved.find((item) => item.id === "spares");
      const sparesItems = sparesNav?.megaMenuItems?.[0]?.items || [];
      const airFilterMatches = sparesItems.filter((i) =>
        i.label.toLowerCase().includes("air filter")
      );
      expect(airFilterMatches).toHaveLength(1);
      expect(airFilterMatches[0].href).toBe("/bike-spares/performance-air-filter-bike");

      const gearNav = resolved.find((item) => item.id === "riding-gear");
      const specializedGroup = gearNav?.megaMenuItems?.find(
        (g) => g.group === "Specialized Gear"
      );
      const touringMatches = (specializedGroup?.items || []).filter((i) =>
        i.label.toLowerCase().includes("touring gear")
      );
      expect(touringMatches).toHaveLength(1);
    });

    it("includes Carbon Fibre Helmets under Helmets -> Types and respects includeInMenu toggle", () => {
      const enabledTree = [
        {
          _id: "cat_helmets",
          name: "Motorcycle Helmets",
          slug: "motorcycle-helmets",
          includeInMenu: true,
          children: [
            {
              _id: "cat_carbon",
              name: "Carbon Fibre Helmets",
              slug: "carbon-fibre-helmets",
              parentId: "cat_helmets",
              includeInMenu: true,
              menuNavSection: "helmets:Types",
            },
          ],
        },
      ];

      const resolvedVisible = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, [], enabledTree);
      const typesVisible = resolvedVisible
        .find((i) => i.id === "helmets")
        ?.megaMenuItems?.find((g) => g.group === "Types")?.items || [];
      expect(typesVisible.some((i) => i.href === "/motorcycle-helmets/carbon-fibre-helmets")).toBe(true);

      const hiddenTree = [
        {
          ...enabledTree[0],
          children: [{ ...enabledTree[0].children[0], includeInMenu: false }],
        },
      ];
      const resolvedHidden = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, [], hiddenTree);
      const typesHidden = resolvedHidden
        .find((i) => i.id === "helmets")
        ?.megaMenuItems?.find((g) => g.group === "Types")?.items || [];
      expect(typesHidden.some((i) => i.href === "/motorcycle-helmets/carbon-fibre-helmets")).toBe(false);
    });

    it("excludes deleted, disabled (isActive: false), and hidden (showInMenu: false) brands from Shop By Brand", () => {
      const dbBrands: any[] = [
        {
          _id: "b1",
          name: "Axor Helmets",
          slug: "axor-helmets",
          isActive: true,
          showInMenu: true,
          menuGroup: "Helmet Brands",
          menuGroups: ["Helmet Brands"],
        },
        {
          _id: "b2",
          name: "SMK Helmets",
          slug: "smk-helmets",
          isActive: false,
          showInMenu: true,
          menuGroup: "Helmet Brands",
          menuGroups: ["Helmet Brands"],
        },
        {
          _id: "b3",
          name: "Maddog",
          slug: "maddog",
          isActive: true,
          showInMenu: false,
          menuGroup: "",
          menuGroups: [],
        },
        // "parani" is intentionally absent (deleted from DB)
      ];

      const resolved = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, dbBrands, []);
      const brandNav = resolved.find((i) => i.id === "shop-by-brand");
      const allMenuHrefs = (brandNav?.megaMenuItems || []).flatMap((g) => g.items.map((sub) => sub.href));

      expect(allMenuHrefs).toContain("/brands/axor-helmets");
      expect(allMenuHrefs).not.toContain("/brands/smk-helmets");
      expect(allMenuHrefs).not.toContain("/brands/maddog");
      expect(allMenuHrefs).not.toContain("/brands/parani");
    });

    it("includes LS2 Helmets and keeps Shop By Brand alphabetically sorted after merging unsorted DB brands", () => {
      const dbBrands: any[] = [
        { _id: "b_smk", name: "SMK Helmets", slug: "smk-helmets", isActive: true, showInMenu: true, menuGroups: ["Helmet Brands"] },
        { _id: "b_ls2", name: "LS2 Helmets", slug: "ls2-helmets", isActive: true, showInMenu: true, menuGroups: ["Helmet Brands"] },
        { _id: "b_axor", name: "Axor Helmets", slug: "axor-helmets", isActive: true, showInMenu: true, menuGroups: ["Helmet Brands"] },
        { _id: "b_agv", name: "AGV", slug: "agv", isActive: true, showInMenu: true, menuGroups: ["Helmet Brands"] },
        { _id: "b_mt", name: "MT Helmets", slug: "mt-helmets", isActive: true, showInMenu: true, menuGroups: ["Helmet Brands"] },
        { _id: "b_rynox", name: "Rynox Gear", slug: "rynox-gear", isActive: true, showInMenu: true, menuGroups: ["Riding Gear"] },
        { _id: "b_alpinestars", name: "Alpinestars", slug: "alpinestars", isActive: true, showInMenu: true, menuGroups: ["Riding Gear"] },
      ];

      const resolved = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, dbBrands, []);
      const brandNav = resolved.find((i) => i.id === "shop-by-brand");

      const helmetLabels = brandNav?.megaMenuItems?.find((g) => g.group === "Helmet Brands")?.items.map((x) => x.label) || [];
      expect(helmetLabels).toEqual(["AGV", "Axor Helmets", "LS2 Helmets", "MT Helmets", "SMK Helmets"]);

      const ridingGearLabels = brandNav?.megaMenuItems?.find((g) => g.group === "Riding Gear")?.items.map((x) => x.label) || [];
      expect(ridingGearLabels).toEqual(["Alpinestars", "Rynox Gear"]);
    });

    it("hides deleted storefront template categories such as helmet-cleaners from the navbar", () => {
      const dbCategories = [
        {
          _id: "cat_cleaners_tombstone",
          name: "Helmet Cleaners",
          slug: "helmet-cleaners",
          includeInMenu: false,
          isDeleted: true,
        },
      ];

      const resolved = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, [], dbCategories);
      const helmetsNav = resolved.find((i) => i.id === "helmets");
      const allHelmetHrefs = (helmetsNav?.megaMenuItems || []).flatMap((g) => g.items.map((sub) => sub.href));

      expect(allHelmetHrefs).not.toContain("/motorcycle-helmets/helmet-cleaners");
      expect(allHelmetHrefs).toContain("/motorcycle-helmets/balaclava");
    });

    it("does not leak column-header categories or unassigned department children into Riding Gloves or Auxiliary Lights", () => {
      const dbCategories = [
        {
          _id: "cat_riding_gear",
          name: "Riding Gear",
          slug: "riding-gear",
          includeInMenu: true,
        },
        {
          _id: "cat_gloves",
          name: "Riding Gloves",
          slug: "riding-gloves",
          parentId: "cat_riding_gear",
          includeInMenu: true,
          menuNavSection: "",
        },
        {
          _id: "cat_jackets",
          name: "Riding Jackets",
          slug: "riding-jackets",
          parentId: "cat_riding_gear",
          includeInMenu: true,
          menuNavSection: "",
        },
        {
          _id: "cat_boots",
          name: "Motorcycle riding boots",
          slug: "motorcycle-riding-boots",
          parentId: "cat_riding_gear",
          includeInMenu: true,
          menuNavSection: "",
        },
        {
          _id: "cat_base_layers",
          name: "Motorcycle Base Layers",
          slug: "motorcycle-base-layers",
          parentId: "cat_riding_gear",
          includeInMenu: true,
          menuNavSection: "",
        },
        {
          _id: "cat_touring_gloves",
          name: "Touring Gloves",
          slug: "touring-gloves",
          parentId: "cat_gloves",
          includeInMenu: false,
          menuNavSection: "riding-gear:Riding Gloves",
        },
        {
          _id: "cat_rynox_gloves",
          name: "Rynox Gloves",
          slug: "rynox-gloves",
          parentId: "cat_gloves",
          includeInMenu: false,
          menuNavSection: "",
        },
        {
          _id: "cat_ls2_gloves",
          name: "LS2 Riding Gloves",
          slug: "ls2-riding-gloves",
          parentId: "cat_gloves",
          includeInMenu: false,
          menuNavSection: "",
        },
        {
          _id: "cat_accessories",
          name: "Motorcycle Accessories | Bike Accessories",
          slug: "motorcycle-accessories-online",
          includeInMenu: true,
        },
        {
          _id: "cat_paddocks",
          name: "Paddocks",
          slug: "paddocks",
          parentId: "cat_accessories",
          includeInMenu: true,
          menuNavSection: "",
        },
        {
          _id: "cat_seating",
          name: "Seating",
          slug: "seating",
          parentId: "cat_accessories",
          includeInMenu: true,
          menuNavSection: "",
        },
      ];

      const resolved = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, [], dbCategories);

      const gearNav = resolved.find((i) => i.id === "riding-gear");
      const glovesGroup = gearNav?.megaMenuItems?.find((g) => g.group === "Riding Gloves");
      const specializedGroup = gearNav?.megaMenuItems?.find((g) => g.group === "Specialized Gear");
      const gloveLabels = (glovesGroup?.items || []).map((i) => i.label);
      const specializedLabels = (specializedGroup?.items || []).map((i) => i.label);

      expect(gloveLabels).not.toContain("Riding Jackets");
      expect(gloveLabels).not.toContain("Motorcycle riding boots");
      expect(gloveLabels).not.toContain("Touring Gloves");
      expect(gloveLabels).not.toContain("Rynox Gloves");
      expect(gloveLabels).not.toContain("LS2 Riding Gloves");
      expect(gloveLabels).not.toContain("Motorcycle Base Layers");
      expect(specializedLabels).toContain("Motorcycle Base Layers");

      const accNav = resolved.find((i) => i.id === "accessories");
      const auxGroup = accNav?.megaMenuItems?.find((g) => g.group === "Auxiliary Lights & Mounts");
      const protectionGroup = accNav?.megaMenuItems?.find((g) => g.group === "Protection, Performance & Care");
      const auxLabels = (auxGroup?.items || []).map((i) => i.label);
      const protectionLabels = (protectionGroup?.items || []).map((i) => i.label);

      expect(auxLabels).not.toContain("Paddocks");
      expect(auxLabels).not.toContain("Seating");
      expect(protectionLabels).toContain("Paddocks");
      expect(protectionLabels).toContain("Seating");
    });

    it("hides top-level menus, column groups, and descendant children whenever any category has includeInMenu: false", () => {
      const dbCategories = [
        {
          _id: "cat_exhausts",
          name: "Exhausts",
          slug: "exhausts",
          includeInMenu: false,
        },
        {
          _id: "cat_gloves",
          name: "Riding Gloves",
          slug: "riding-gloves",
          parentId: "riding-gear",
          includeInMenu: false,
          children: [
            {
              _id: "cat_full_gauntlet",
              name: "Full Gauntlet Gloves",
              slug: "full-gauntlet-gloves",
              includeInMenu: true,
            },
          ],
        },
        {
          _id: "cat_helmet_acc",
          name: "Helmet Accessories",
          slug: "helmet-accessories",
          includeInMenu: "false",
        },
      ];

      const resolved = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, [], dbCategories);

      // Hidden top-level category (Exhausts) is removed completely
      expect(resolved.find((i) => i.id === "exhausts")).toBeUndefined();

      // Hidden parent/column header (Riding Gloves) hides both its column and descendant items
      const gearNav = resolved.find((i) => i.id === "riding-gear");
      const glovesCol = gearNav?.megaMenuItems?.find((g) => g.group === "Riding Gloves");
      expect(glovesCol).toBeUndefined();

      // String "false" on includeInMenu also hides sub-items cleanly
      const helmetsNav = resolved.find((i) => i.id === "helmets");
      const allHelmetHrefs = (helmetsNav?.megaMenuItems || []).flatMap((g) => g.items.map((x) => x.href));
      expect(allHelmetHrefs).not.toContain("/motorcycle-helmets/helmet-accessories");
    });

    it("matches K&N DB brand variants without promoting hidden brands and URL-encodes generated brand links", () => {
      const visibleKnBrand = [
        {
          _id: "b-kn-visible",
          name: "K & N",
          slug: "kn",
          showInMenu: true,
          menuGroup: "Parts & Performance",
        },
      ];
      const resolvedVisible = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, visibleKnBrand as any, []);
      const partsGroup = resolvedVisible
        .find((i) => i.id === "shop-by-brand")
        ?.megaMenuItems?.find((g) => g.group === "Parts & Performance");
      const knItem = partsGroup?.items.find((it) => it.href.includes("k-n-bike-air-filter") || it.label.includes("K"));
      expect(knItem).toBeDefined();

      const hiddenKnBrand = [
        {
          _id: "b-kn-hidden",
          name: "K&N Bike Air Filter",
          slug: "kn-bike-air-filter",
          showInMenu: false,
          menuGroup: "Parts & Performance",
        },
        {
          _id: "b-motul-visible",
          name: "Motul",
          slug: "motul",
          showInMenu: true,
          menuGroup: "Parts & Performance",
        },
      ];
      const resolvedHidden = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, hiddenKnBrand as any, []);
      const hiddenPartsGroup = resolvedHidden
        .find((i) => i.id === "shop-by-brand")
        ?.megaMenuItems?.find((g) => g.group === "Parts & Performance");
      expect(hiddenPartsGroup).toBeDefined();
      expect((hiddenPartsGroup?.items || []).some((it) => it.label === "Motul")).toBe(true);
      expect((hiddenPartsGroup?.items || []).some((it) => /k&n|k-n/i.test(`${it.label} ${it.href}`))).toBe(false);

      const generated = generateNavItems([], [
        { _id: "1", name: "K&N", slug: "k&n", isActive: true, showInMenu: true, menuGroup: "Parts & Performance" } as any,
        { _id: "2", name: "Axor", slug: "axor-helmets", isActive: true, showInMenu: true, menuGroup: "Helmet Brands" } as any,
      ]);
      const generatedBrands = generated
        .find((i) => i.id === "shop-by-brand")
        ?.megaMenuItems?.flatMap((g) => g.items) || [];
      const encodedKn = generatedBrands.find((b) => b.label === "K&N");
      expect(encodedKn?.href).toBe("/products?brand=k%26n");
    });

    it("keeps screenshot SEO/model helmet categories and unexplicit categories out of Helmet TYPES while keeping explicit opt-in categories", () => {
      const helmetsRootId = "cat-helmets-root";
      const fullFaceId = "cat-full-face-root";
      const dbCategories = [
        { _id: helmetsRootId, name: "Motorcycle Helmets", slug: "motorcycle-helmets", includeInMenu: true },
        { _id: fullFaceId, name: "Full Face Helmets", slug: "full-face-helmets", parentId: helmetsRootId, includeInMenu: true },
        // Screenshot items — hidden or missing explicit includeInMenu
        { _id: "cat-1", name: "Premium Full Face Helmets", slug: "premium-full-face-helmets", parentId: fullFaceId, includeInMenu: false },
        { _id: "cat-2", name: "Axor Apex Dual Visor Full Face Helmets", slug: "axor-apex-dual-visor-full-face-helmets", parentId: fullFaceId, menuNavSection: "helmets:Types" },
        { _id: "cat-3", name: "Buy SMK Stellar Helmets Online", slug: "buy-smk-stellar-helmets-online", parentId: fullFaceId, includeInMenu: false },
        { _id: "cat-4", name: "SMK Titan helmets", slug: "smk-titan-helmets", parentId: fullFaceId, menuGroup: "Types" },
        { _id: "cat-5", name: "SMK Typhoon Full Face Touring Helmets", slug: "smk-typhoon-full-face-touring-helmets", parentId: fullFaceId, includeInMenu: false },
        { _id: "cat-5b", name: "SMK Agnar Helmet: Full-Face Protection with Race-Ready Styling", slug: "smk-agnar-helmets", parentId: fullFaceId, includeInMenu: true },
        // Unexplicit new custom category
        { _id: "cat-6", name: "New CSV Imported Helmet Cat", slug: "new-csv-imported-helmet-cat", parentId: helmetsRootId, menuNavSection: "helmets:Types" },
        // Admin explicitly ticked Show in Menu = true
        { _id: "cat-7", name: "Explicit Admin Helmet Cat", slug: "explicit-admin-helmet-cat", parentId: helmetsRootId, includeInMenu: true, menuNavSection: "helmets:Types" },
      ];

      const resolved = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, [], dbCategories as any);
      const helmetMenu = resolved.find((i) => i.id === "helmets");
      const typesGroup = helmetMenu?.megaMenuItems?.find((g) => /Types/i.test(g.group));
      expect(typesGroup).toBeDefined();

      const labelsAndHrefs = (typesGroup?.items || []).map((it) => `${it.label} ${it.href}`.toLowerCase()).join(" | ");
      expect(labelsAndHrefs).toContain("full face helmets");
      expect(labelsAndHrefs).toContain("explicit-admin-helmet-cat");
      expect(labelsAndHrefs).not.toContain("premium-full-face-helmets");
      expect(labelsAndHrefs).not.toContain("axor-apex-dual-visor-full-face-helmets");
      expect(labelsAndHrefs).not.toContain("buy-smk-stellar-helmets-online");
      expect(labelsAndHrefs).not.toContain("smk-titan-helmets");
      expect(labelsAndHrefs).not.toContain("smk-typhoon-full-face-touring-helmets");
      expect(labelsAndHrefs).not.toContain("smk-agnar-helmets");
      expect(labelsAndHrefs).not.toContain("new-csv-imported-helmet-cat");
    });

    it("preserves explicit custom opt-in categories like Motorcycle Base Layers and hides dbBrands=[] or hidden Axor brands", () => {
      const dbCategories = [
        { _id: "c-bl", name: "Motorcycle Base Layers", slug: "motorcycle-base-layers", includeInMenu: true, menuNavSection: "riding-gear:Specialized Gear" },
        { _id: "c-unopted", name: "Hidden CSV Category", slug: "hidden-csv-category", menuNavSection: "riding-gear:Specialized Gear" },
      ];

      // Empty dbBrands [] must yield NO brands instead of falling back to 32 static template brands
      const withEmptyBrands = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, [] as any, dbCategories as any);
      const gearGroup = withEmptyBrands
        .find((i) => i.id === "riding-gear")
        ?.megaMenuItems?.flatMap((g) => g.items) || [];
      expect(gearGroup.some((it) => it.href.includes("motorcycle-base-layers"))).toBe(true);
      expect(gearGroup.some((it) => it.href.includes("hidden-csv-category"))).toBe(false);

      const emptyShopByBrandItems = withEmptyBrands
        .find((i) => i.id === "shop-by-brand")
        ?.megaMenuItems?.flatMap((g) => g.items) || [];
      expect(emptyShopByBrandItems).toHaveLength(0);

      // Hidden DB axor-helmet suppresses Axor Helmets template entry
      const dbWithHiddenAxor = [
        { _id: "b-axor", name: "Axor Helmets", slug: "axor-helmet", aliases: ["axor", "axor-helmets"], showInMenu: false, menuGroup: "" },
        { _id: "b-smk", name: "SMK Helmets", slug: "smk-helmets", showInMenu: true, menuGroup: "Helmet Brands" },
      ];
      const withHiddenAxor = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, dbWithHiddenAxor as any, [] as any);
      const brandItems = withHiddenAxor
        .find((i) => i.id === "shop-by-brand")
        ?.megaMenuItems?.flatMap((g) => g.items) || [];
      expect(brandItems.some((it) => it.label === "SMK Helmets")).toBe(true);
      expect(brandItems.some((it) => /axor/i.test(`${it.label} ${it.href}`))).toBe(false);
    });

    it("locks down Riding Gear, Luggage, Bike Accessories, Spares, and Gadgets submenus against legacy price/brand SEO categories", () => {
      const dbCategories = [
        { _id: "rg", name: "Riding Gear", slug: "riding-gear", includeInMenu: true },
        { _id: "rg-j", name: "Riding Jackets", slug: "riding-jackets", parentId: "rg", includeInMenu: true },
        { _id: "rg-g", name: "Riding Gloves", slug: "riding-gloves", parentId: "rg", includeInMenu: true },
        { _id: "rg-b", name: "Riding Boots", slug: "motorcycle-riding-boots", parentId: "rg", includeInMenu: true },
        { _id: "lug", name: "Luggage", slug: "motorcycle-bags-bike-luggage", includeInMenu: true },
        { _id: "acc", name: "Bike Accessories", slug: "motorcycle-accessories-online", includeInMenu: true },
        { _id: "gad", name: "Gadgets", slug: "gadgets", includeInMenu: true },
        // Legacy SEO / price-range / sub-guard items even if old DB stored includeInMenu: true
        { _id: "s-1", name: "Bike Riding Jackets Below Rs.6000", slug: "bike-riding-jackets-below-6000", parentId: "rg-j", includeInMenu: true },
        { _id: "s-2", name: "LS2 Riding Jackets", slug: "ls2-jackets", parentId: "rg-j", includeInMenu: true },
        { _id: "s-3", name: "Riding Gloves Between Rs.3000-4000", slug: "riding-gloves-between-rs-3000-4000", parentId: "rg-g", includeInMenu: true },
        { _id: "s-4", name: "Riding Boots Below Rs.8000", slug: "riding-boots-below-rs-8000", parentId: "rg-b", includeInMenu: true },
        { _id: "s-5", name: "Rynox Saddle bags | Tank bags", slug: "rynox-bags", parentId: "lug", includeInMenu: true },
        { _id: "s-6", name: "Radiator Guard", slug: "radiator-guard", parentId: "acc", includeInMenu: true },
        { _id: "s-7", name: "Swingarm Spools", slug: "swingarm-spools", parentId: "acc", includeInMenu: true },
        // Explicit opt-in custom categories & Action Cameras explicitly enabled should appear
        { _id: "ok-1", name: "Motorcycle Base Layers", slug: "motorcycle-base-layers", parentId: "rg", includeInMenu: true },
        { _id: "ok-2", name: "Paddocks", slug: "motorcycle-stand", parentId: "acc", includeInMenu: true },
        { _id: "ok-3", name: "Action Cameras", slug: "action-cameras", parentId: "gad", includeInMenu: true },
        // Deleted template category must stay hidden
        { _id: "del-1", name: "Helmet Cleaners", slug: "helmet-cleaners", isDeleted: true },
      ];

      const resolved = resolveStorefrontNavItems(DEFAULT_NAV_ITEMS, [] as any, dbCategories as any);
      const gearText = JSON.stringify(resolved.find((i) => i.id === "riding-gear")?.megaMenuItems || []).toLowerCase();
      const luggageText = JSON.stringify(resolved.find((i) => i.id === "luggage")?.megaMenuItems || []).toLowerCase();
      const accText = JSON.stringify(resolved.find((i) => i.id === "accessories")?.megaMenuItems || []).toLowerCase();
      const gadText = JSON.stringify(resolved.find((i) => i.id === "gadgets")?.megaMenuItems || []).toLowerCase();
      const helmetsText = JSON.stringify(resolved.find((i) => i.id === "helmets")?.megaMenuItems || []).toLowerCase();

      expect(gearText).not.toContain("bike-riding-jackets-below-6000");
      expect(gearText).not.toContain("ls2-jackets");
      expect(gearText).not.toContain("riding-gloves-between-rs-3000-4000");
      expect(gearText).not.toContain("riding-boots-below-rs-8000");
      expect(gearText).toContain("motorcycle-base-layers");

      expect(luggageText).not.toContain("rynox-bags");
      expect(accText).not.toContain("radiator-guard");
      expect(accText).not.toContain("swingarm-spools");
      expect(accText).toContain("motorcycle-stand");
      expect(gadText).toContain("action-cameras");
      expect(helmetsText).not.toContain("helmet-cleaners");
    });
  });
});
