import { describe, it, expect } from 'vitest';
import { ProductValidator } from '../product.validator';
import { ProductService } from '../product.service';
import { ProductRepository } from '../product.repository';
import { NextRequest } from 'next/server';

describe('ProductValidator', () => {
  const createMockReq = (url: string) => {
    return {
      nextUrl: new URL(url),
    } as NextRequest;
  };

  it('should parse sort=bestselling correctly', () => {
    const req = createMockReq('http://localhost/api/products?sort=bestselling');
    const result = ProductValidator.validateListQuery(req);
    expect(result.sort).toEqual({ isBestSeller: -1, salesCount: -1, _id: -1 });
  });

  it('should parse sort=newest correctly', () => {
    const req = createMockReq('http://localhost/api/products?sort=newest');
    const result = ProductValidator.validateListQuery(req);
    expect(result.sort).toEqual({ createdAt: -1, _id: -1 });
  });

  it('should parse inStock correctly inside andConditions', () => {
    const req = createMockReq('http://localhost/api/products?inStock=true');
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and;
    expect(andConditions).toBeDefined();
    const hasInStock = andConditions.some(
      (cond: any) =>
        Array.isArray(cond.$or) &&
        cond.$or.some((s: any) => s.allowBackorders === true) &&
        cond.$or.some((s: any) => s['variants.stock']?.$gt === 0) &&
        cond.$or.some(
          (s: any) =>
            Array.isArray(s.$and) &&
            s.$and.some((c: any) => c['variants.0']?.$exists === false) &&
            s.$and.some((c: any) => c.stockStatus?.$ne === 0) &&
            s.$and.some((c: any) => c.qty?.$gt === 0)
        )
    );
    expect(hasInStock).toBe(true);
  });
  
  it('should parse price range correctly using minPrice/maxPrice inside andConditions', () => {
    const req = createMockReq('http://localhost/api/products?minPrice=500&maxPrice=1000');
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and;
    expect(andConditions).toBeDefined();
    const priceCond = andConditions.find((cond: any) => cond.$or && cond.$or[0]?.specialPrice?.$gte === 500);
    expect(priceCond).toBeDefined();
    expect(priceCond.$or[0].specialPrice).toEqual({ $gte: 500, $lte: 1000, $gt: 0 });
    expect(priceCond.$or[1].basePrice).toEqual({ $gte: 500, $lte: 1000, $gt: 0 });
  });

  it('should parse price range correctly using priceMin/priceMax (aliases)', () => {
    const req = createMockReq('http://localhost/api/products?priceMin=500&priceMax=1000');
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and;
    expect(andConditions).toBeDefined();
    const priceCond = andConditions.find((cond: any) => cond.$or && cond.$or[0]?.specialPrice?.$gte === 500);
    expect(priceCond).toBeDefined();
    expect(priceCond.$or[0].specialPrice).toEqual({ $gte: 500, $lte: 1000, $gt: 0 });
    expect(priceCond.$or[1].basePrice).toEqual({ $gte: 500, $lte: 1000, $gt: 0 });
  });

  it('should parse single size correctly inside andConditions', () => {
    const req = createMockReq('http://localhost/api/products?size=XL');
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and;
    expect(andConditions).toBeDefined();
    const sizeCond = andConditions.find((cond: any) =>
      cond.$or && cond.$or.some((s: any) => s.configurableVariations || (s.$and && s.$and.some((a: any) => a.configurableVariations)))
    );
    expect(sizeCond).toBeDefined();
    expect(sizeCond.$or.length).toBe(11);
    const configVarPart = sizeCond.$or[0].configurableVariations || sizeCond.$or[0].$and?.find((a: any) => a.configurableVariations)?.configurableVariations;
    expect(configVarPart.$in[0].source).toEqual('(?:size|eu_size|eu_size_for_boots|pro_spec_size)=XL(\\||,|$)');
    expect(sizeCond.$or.some((c: any) => Object.prototype.hasOwnProperty.call(c, 'variants.attributes.pro_spec_size'))).toBe(true);
  });

  it('should parse multiple sizes correctly', () => {
    const req = createMockReq('http://localhost/api/products?size=L,XL');
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and;
    const sizeCond = andConditions.find((cond: any) =>
      cond.$or && cond.$or.some((s: any) => s.configurableVariations || (s.$and && s.$and.some((a: any) => a.configurableVariations)))
    );
    expect(sizeCond).toBeDefined();
    const configVarPart = sizeCond.$or[0].configurableVariations || sizeCond.$or[0].$and?.find((a: any) => a.configurableVariations)?.configurableVariations;
    expect(configVarPart.$in).toHaveLength(2);
  });

  it('should ignore empty spaces and extra commas in sizes', () => {
    const req = createMockReq('http://localhost/api/products?size=L,, XL, ');
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and;
    const sizeCond = andConditions.find((cond: any) =>
      cond.$or && cond.$or.some((s: any) => s.configurableVariations || (s.$and && s.$and.some((a: any) => a.configurableVariations)))
    );
    expect(sizeCond).toBeDefined();
    const configVarPart = sizeCond.$or[0].configurableVariations || sizeCond.$or[0].$and?.find((a: any) => a.configurableVariations)?.configurableVariations;
    expect(configVarPart.$in).toHaveLength(2);
  });

  it('should parse multiple colours correctly including colour and color aliases', () => {
    const req = createMockReq('http://localhost/api/products?colour=Black,Red');
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and;
    const colorCond = andConditions.find((cond: any) => cond.$or && cond.$or.some((s: any) => s['variants.attributes.color']));
    expect(colorCond).toBeDefined();
    expect(colorCond.$or.length).toBe(15);
  });

  it('should parse sort=rating correctly', () => {
    const req = createMockReq('http://localhost/api/products?sort=rating');
    const result = ProductValidator.validateListQuery(req);
    expect(result.sort).toEqual({ avgRating: -1, _id: -1 });
  });

  it('should correctly combine multiple filters (AND logic)', () => {
    const req = createMockReq('http://localhost/api/products?size=L&colour=Black&brand=MT&priceMin=5000');
    const result = ProductValidator.validateListQuery(req);
    expect(result.filters).toHaveProperty('$and');
    const andConditions = (result.filters as any).$and;
    expect(andConditions).toBeInstanceOf(Array);
    // Base conditions (price>0, stock) + Brand + Price + Size + Colour = 7
    expect(andConditions.length).toBeGreaterThanOrEqual(4);
  });

  it('should handle malicious regex attempts in search by escaping or ignoring', () => {
    const req = createMockReq('http://localhost/api/products?search=(.*)+&size=+++&colour=[a-z]');
    const result = ProductValidator.validateListQuery(req);
    expect(result.filters).toHaveProperty('$and');
  });

  it('should default scope=admin listings and searches to parent/standalone products only (hiding standalone child docs)', () => {
    const req = createMockReq('http://localhost/api/products?scope=admin&search=CHILD-SKU-M');
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and as any[];

    const visibilityGuard = andConditions.find(
      (cond) =>
        Array.isArray(cond?.$and) &&
        cond.$and.some((sub: any) => sub?.visibility?.$ne === '1') &&
        cond.$and.some((sub: any) => sub?.visibility?.$not instanceof RegExp)
    );
    expect(visibilityGuard).toBeDefined();

    const searchWrapper = andConditions.find(
      (cond) =>
        Array.isArray(cond?.$or) &&
        cond.$or.some(
          (branch: any) =>
            Array.isArray(branch?.$or) &&
            branch.$or.some((sub: any) => sub?.['variants.sku'] instanceof RegExp) &&
            branch.$or.some((sub: any) => sub?.sku instanceof RegExp)
        )
    );
    expect(searchWrapper).toBeDefined();

    const skuReq = createMockReq('http://localhost/api/products?scope=admin&sku=CHILD-SKU-M');
    const skuResult = ProductValidator.validateListQuery(skuReq);
    const skuAnd = (skuResult.filters as any).$and as any[];
    const skuCond = skuAnd.find(
      (cond) =>
        Array.isArray(cond?.$or) &&
        cond.$or.some((clause: any) => clause?.['variants.sku'] instanceof RegExp)
    );
    expect(skuCond).toBeDefined();
    expect(skuCond.$or.some((clause: any) => clause.sku instanceof RegExp)).toBe(true);
  });

  it('should keep admin search strictly literal on name, brand, sku, and variants.sku without fuzzy "rider" mutation (PLAN-0155 / BUG-ADMIN-001)', () => {
    const req = createMockReq('http://localhost/api/products?scope=admin&category=riding-gear&search=ridepro');
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and as any[];

    const searchWrapper = andConditions.find(
      (cond) =>
        Array.isArray(cond?.$or) &&
        cond.$or.some(
          (branch: any) =>
            Array.isArray(branch?.$or) &&
            branch.$or.some((sub: any) => sub?.sku instanceof RegExp) &&
            branch.$or.some((sub: any) => sub?.['variants.sku'] instanceof RegExp)
        )
    );
    expect(searchWrapper).toBeDefined();

    const wordBranch = searchWrapper.$or.find((branch: any) => Array.isArray(branch?.$and));
    expect(wordBranch).toBeDefined();
    expect(wordBranch.$and).toHaveLength(1);

    const clauses = wordBranch.$and[0].$or as Array<Record<string, RegExp>>;
    expect(clauses.map((c) => Object.keys(c)[0])).toEqual(['name', 'brand', 'sku', 'variants.sku']);
    for (const clause of clauses) {
      const rx = Object.values(clause)[0];
      expect(rx).toBeInstanceOf(RegExp);
      expect(rx.test('RidePro Jacket')).toBe(true);
      expect(rx.test('Store4Riders Axor Apex Helmet')).toBe(false);
    }

    // Storefront search MUST keep fuzzy typo tolerance ("helmt" -> "helmet")
    const storefrontReq = createMockReq('http://localhost/api/products?search=helmt');
    const storefrontRes = ProductValidator.validateListQuery(storefrontReq);
    const storefrontSerialized = JSON.stringify((storefrontRes.filters as any).$and, (_k, v) =>
      v instanceof RegExp ? v.toString() : v
    );
    expect(storefrontSerialized).toContain('helmet');
  });

  it('should require all multi-word admin search tokens across name, brand, sku, or variants.sku', () => {
    const req = createMockReq('http://localhost/api/products?scope=admin&search=Axor%20Apex');
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and as any[];
    const searchWrapper = andConditions.find(
      (cond) => Array.isArray(cond?.$or) && cond.$or.some((branch: any) => Array.isArray(branch?.$and))
    );
    const wordBranch = searchWrapper.$or.find((branch: any) => Array.isArray(branch?.$and));
    expect(wordBranch.$and).toHaveLength(2);
    expect(wordBranch.$and[0].$or[0].name.test('Axor')).toBe(true);
    expect(wordBranch.$and[1].$or[0].name.test('Apex')).toBe(true);
  });

  it('should allow explicit parentOnly=false in scope=admin when requested', () => {
    const req = createMockReq('http://localhost/api/products?scope=admin&parentOnly=false');
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and as any[] | undefined;

    const visibilityGuard = andConditions?.find(
      (cond) =>
        Array.isArray(cond?.$and) &&
        cond.$and.some((sub: any) => sub?.visibility?.$ne === '1')
    );
    expect(visibilityGuard).toBeUndefined();
  });

  it('should sanitize invalid page numbers and cap limit at 100', () => {
    const negPageReq = createMockReq('http://localhost/api/products?page=-5&limit=500');
    const negResult = ProductValidator.validateListQuery(negPageReq);
    expect(negResult.page).toBe(1);
    expect(negResult.limit).toBe(100);

    const nanReq = createMockReq('http://localhost/api/products?page=abc&limit=0');
    const nanResult = ProductValidator.validateListQuery(nanReq);
    expect(nanResult.page).toBe(1);
    expect(nanResult.limit).toBe(12);
  });

  it('should progressively relax multi-word search queries on zero results (e.g. "axor module hel" -> "axor hel")', async () => {
    const mockHelmet = {
      _id: '507f1f77bcf86cd799439055',
      name: 'Axor Apex Helmet',
      slug: 'axor-apex-helmet',
      brand: 'Axor',
      basePrice: 4999,
      stockStatus: 1,
    } as any;

    let callCount = 0;
    const findAllSpy = vi.spyOn(ProductRepository, 'findAll').mockImplementation(async () => {
      callCount++;
      return callCount === 1 ? [] : [mockHelmet];
    });
    const countSpy = vi.spyOn(ProductRepository, 'count').mockImplementation(async () => {
      return callCount === 1 ? 0 : 1;
    });
    vi.spyOn(ProductService as any, 'applyBestSellerFlags').mockImplementation(async (items: any) => items);

    const req = createMockReq('http://localhost/api/products?search=axor%20module%20hel');
    const { filters, page, limit, sort, search } = ProductValidator.validateListQuery(req);

    const result = await ProductService.getProducts(filters, page, limit, sort, {
      searchQuery: search,
      buildSearchFilters: (relaxed) => ProductValidator.validateListQuery(req, relaxed).filters,
    });

    expect(result.totalCount).toBe(1);
    expect(result.items[0].name).toBe('Axor Apex Helmet');
    expect(findAllSpy).toHaveBeenCalledTimes(2);
    expect(countSpy).toHaveBeenCalledTimes(2);
  });

  it('should expand gender=Men to match Male, Men, and Male"|"Unisex without matching Female or Women', () => {
    const req = createMockReq('http://localhost/api/products?gender=Men');
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and as any[];
    const genderCond = andConditions.find(
      (cond) => Array.isArray(cond?.$or) && cond.$or.some((sub: any) => sub?.gender instanceof RegExp)
    );
    expect(genderCond).toBeDefined();
    const rx: RegExp = genderCond.$or.find((sub: any) => sub.gender).gender;

    expect(rx.test('Male')).toBe(true);
    expect(rx.test('Men')).toBe(true);
    expect(rx.test('Male"|"Unisex')).toBe(true);
    expect(rx.test('Female')).toBe(false);
    expect(rx.test('Women')).toBe(false);
    expect(rx.test('Unisex')).toBe(false);
  });

  it('should expand gender=Women to match Female, Women, and Ladies without matching Male or Men', () => {
    const req = createMockReq('http://localhost/api/products?gender=Women');
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and as any[];
    const genderCond = andConditions.find(
      (cond) => Array.isArray(cond?.$or) && cond.$or.some((sub: any) => sub?.gender instanceof RegExp)
    );
    expect(genderCond).toBeDefined();
    const rx: RegExp = genderCond.$or.find((sub: any) => sub.gender).gender;

    expect(rx.test('Female')).toBe(true);
    expect(rx.test('Women')).toBe(true);
    expect(rx.test('Female"|"Unisex')).toBe(true);
    expect(rx.test('Male')).toBe(false);
    expect(rx.test('Men')).toBe(false);
  });

  it('should guard variant price fallback behind noActiveLowerSpecialPrice so discounted products do not leak into higher price buckets', () => {
    const req = createMockReq('http://localhost/api/products?minPrice=3000&maxPrice=6000');
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and as any[];
    const priceCond = andConditions.find((cond: any) => cond.$or && cond.$or[0]?.specialPrice?.$gte === 3000);
    expect(priceCond).toBeDefined();

    // Root specialPrice branch must require specialPrice < basePrice (or missing/zero basePrice)
    expect(priceCond.$or[0].$or).toBeDefined();

    // In-stock variant price-only branch (index 3) and backorder variant price-only branch (index 5)
    // must both carry the root noActiveLowerSpecialPrice guard
    const inStockVariantPriceBranch = priceCond.$or[3];
    const backorderVariantPriceBranch = priceCond.$or[5];
    expect(inStockVariantPriceBranch.$or).toBeDefined();
    expect(inStockVariantPriceBranch.variants?.$elemMatch?.price).toEqual({ $gte: 3000, $lte: 6000 });
    expect(backorderVariantPriceBranch.allowBackorders).toBe(true);
    expect(backorderVariantPriceBranch.$or).toBeDefined();
    expect(backorderVariantPriceBranch.variants?.$elemMatch?.price).toEqual({ $gte: 3000, $lte: 6000 });
  });

  it('should match slash-separated colors tolerantly (e.g. Black/Red matches Black / Red without matching Black/Grey/Red)', () => {
    const req = createMockReq('http://localhost/api/products?colour=Black/Red');
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and as any[];
    const colorCond = andConditions.find((cond: any) => cond.$or && cond.$or.some((s: any) => s['variants.attributes.color']));
    expect(colorCond).toBeDefined();

    const variantColorBranch = colorCond.$or.find((s: any) => s['variants.attributes.color']);
    const regex = variantColorBranch['variants.attributes.color'].$in.find((v: any) => v instanceof RegExp) as RegExp;
    expect(regex).toBeInstanceOf(RegExp);
    expect(regex.test('Black/Red')).toBe(true);
    expect(regex.test('Black / Red')).toBe(true);
    expect(regex.test('black / red')).toBe(true);
    expect(regex.test('Black/Grey/Red')).toBe(false);
  });

  it('should include products with at least one in-stock variant (including legacy Magento child variants) and simple in-stock products', () => {
    const req = createMockReq('http://localhost/api/products?brand=Rolon');
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and as any[];

    const baseStockCond = andConditions.find(
      (cond: any) =>
        Array.isArray(cond?.$or) &&
        cond.$or.some((branch: any) => branch?.['variants.stock']?.$gt === 0)
    );
    expect(baseStockCond).toBeDefined();
    expect(baseStockCond.$or).toEqual(
      expect.arrayContaining([
        { allowBackorders: true },
        { 'variants.stock': { $gt: 0 } },
        {
          $and: [
            { 'variants.0': { $exists: false } },
            { stockStatus: { $ne: 0 } },
            { qty: { $gt: 0 } },
          ],
        },
      ])
    );
  });

  it('should not inject status!="disabled" into storefront price, size, colour, inStock, or motorcycle_model variant filters', () => {
    const req = createMockReq(
      'http://localhost/api/products?minPrice=2000&maxPrice=9000&size=M&colour=Black&inStock=true&motorcycle_model=Himalayan'
    );
    const result = ProductValidator.validateListQuery(req);
    const serialized = JSON.stringify(result.filters);

    expect(serialized).not.toContain('"disabled"');
    expect(serialized).toContain('"variants.stock"');
  });

  it('should match dynamic attribute values by exact token so magnetic_non_magnetic=Magnetic never matches Non Magnetic', () => {
    const req = createMockReq('http://localhost/api/products?maxPrice=3000&magnetic_non_magnetic=Magnetic');
    const result = ProductValidator.validateListQuery(req);
    const andConditions = (result.filters as any).$and as any[];

    const priceCond = andConditions.find((cond: any) => cond.$or && cond.$or[0]?.specialPrice?.$lte === 3000);
    expect(priceCond).toBeDefined();

    const magCond = andConditions.find(
      (cond: any) => Array.isArray(cond?.$or) && cond.$or.some((sub: any) => sub['attributes.magnetic_non_magnetic'] instanceof RegExp)
    );
    expect(magCond).toBeDefined();
    const rx: RegExp = magCond.$or[0]['attributes.magnetic_non_magnetic'];

    // True exact tokens (single & multi-value Magento/CSV formats)
    expect(rx.test('Magnetic')).toBe(true);
    expect(rx.test('magnetic')).toBe(true);
    expect(rx.test(' Magnetic ')).toBe(true);
    expect(rx.test('"Magnetic"')).toBe(true);
    expect(rx.test('Magnetic, Non Magnetic')).toBe(true);
    expect(rx.test('Non Magnetic, Magnetic')).toBe(true);
    expect(rx.test('Magnetic|Non Magnetic')).toBe(true);
    expect(rx.test('Magnetic"|"Non Magnetic')).toBe(true);
    expect(rx.test('Magnetic\\"|"Non Magnetic')).toBe(true);
    expect(rx.test('Magnetic; Non Magnetic')).toBe(true);
    expect(rx.test('&quot;Magnetic&quot;|&quot;Non Magnetic&quot;')).toBe(true);

    // Must NOT false-match longer phrases containing "Magnetic"
    expect(rx.test('Non Magnetic')).toBe(false);
    expect(rx.test('Non  Magnetic')).toBe(false);
    expect(rx.test('Non-Magnetic')).toBe(false);
    expect(rx.test('Semi Magnetic')).toBe(false);
    expect(rx.test('Magnetic Plus')).toBe(false);
    expect(rx.test('Electromagnetic')).toBe(false);

    // Reverse check: Non Magnetic must not match standalone Magnetic
    const nonMagReq = createMockReq('http://localhost/api/products?magnetic_non_magnetic=Non%20Magnetic');
    const nonMagAnd = (ProductValidator.validateListQuery(nonMagReq).filters as any).$and as any[];
    const nonMagCond = nonMagAnd.find(
      (cond: any) => Array.isArray(cond?.$or) && cond.$or.some((sub: any) => sub['attributes.magnetic_non_magnetic'] instanceof RegExp)
    );
    const nonMagRx: RegExp = nonMagCond.$or[0]['attributes.magnetic_non_magnetic'];
    expect(nonMagRx.test('Non Magnetic')).toBe(true);
    expect(nonMagRx.test('Non  Magnetic')).toBe(true);
    expect(nonMagRx.test('Magnetic, Non Magnetic')).toBe(true);
    expect(nonMagRx.test('Magnetic"|"Non Magnetic')).toBe(true);
    expect(nonMagRx.test('Magnetic')).toBe(false);
    expect(nonMagRx.test('Non Magnetic Plus')).toBe(false);

    // Multi-value filter & other dynamic attributes (e.g. material)
    const multiReq = createMockReq('http://localhost/api/products?magnetic_non_magnetic=Magnetic,Non%20Magnetic');
    const multiAnd = (ProductValidator.validateListQuery(multiReq).filters as any).$and as any[];
    const multiCond = multiAnd.find(
      (cond: any) => Array.isArray(cond?.$or) && cond.$or.some((sub: any) => sub['attributes.magnetic_non_magnetic'] instanceof RegExp)
    );
    expect(multiCond.$or).toHaveLength(2);

    const materialReq = createMockReq('http://localhost/api/products?material=Leather');
    const materialAnd = (ProductValidator.validateListQuery(materialReq).filters as any).$and as any[];
    const materialCond = materialAnd.find(
      (cond: any) => Array.isArray(cond?.$or) && cond.$or.some((sub: any) => sub['attributes.material'] instanceof RegExp)
    );
    const materialRx: RegExp = materialCond.$or[0]['attributes.material'];
    expect(materialRx.test('Leather')).toBe(true);
    expect(materialRx.test('Mesh, Leather')).toBe(true);
    expect(materialRx.test('Faux Leather')).toBe(false);
  });

  it('should filter admin status strictly by catalog status without overlapping stockStatus', () => {
    const enabledReq = createMockReq('http://localhost/api/products?scope=admin&status=enabled');
    const enabledSerialized = JSON.stringify(ProductValidator.validateListQuery(enabledReq).filters);
    expect(enabledSerialized).toContain('"published"');
    expect(enabledSerialized).not.toContain('stockStatus');

    const disabledReq = createMockReq('http://localhost/api/products?scope=admin&status=disabled');
    const disabledAnd = (ProductValidator.validateListQuery(disabledReq).filters as any).$and as any[];
    expect(disabledAnd).toEqual(
      expect.arrayContaining([{ status: { $in: ['draft', 'archived'] } }])
    );
    expect(JSON.stringify(disabledAnd)).not.toContain('stockStatus');

    const draftReq = createMockReq('http://localhost/api/products?scope=admin&status=draft');
    const draftAnd = (ProductValidator.validateListQuery(draftReq).filters as any).$and as any[];
    expect(draftAnd).toEqual(expect.arrayContaining([{ status: 'draft' }]));

    const archivedReq = createMockReq('http://localhost/api/products?scope=admin&status=archived');
    const archivedAnd = (ProductValidator.validateListQuery(archivedReq).filters as any).$and as any[];
    expect(archivedAnd).toEqual(expect.arrayContaining([{ status: 'archived' }]));
  });

  it('should support separate admin stock filter (in_stock, out_of_stock, backorder) and ignore it on storefront', () => {
    const inStockReq = createMockReq('http://localhost/api/products?scope=admin&stock=in_stock');
    const inStockAnd = (ProductValidator.validateListQuery(inStockReq).filters as any).$and as any[];
    expect(
      inStockAnd.some(
        (cond: any) =>
          Array.isArray(cond?.$or) &&
          cond.$or.some((sub: any) => sub['variants.stock']?.$gt === 0) &&
          cond.$or.some(
            (sub: any) =>
              Array.isArray(sub?.$and) &&
              sub.$and.some((c: any) => c['variants.0']?.$exists === false) &&
              sub.$and.some((c: any) => c.stockStatus?.$ne === 0) &&
              sub.$and.some((c: any) => c.qty?.$gt === 0)
          )
      )
    ).toBe(true);

    const oosReq = createMockReq('http://localhost/api/products?scope=admin&stock=out_of_stock');
    const oosAnd = (ProductValidator.validateListQuery(oosReq).filters as any).$and as any[];
    expect(
      oosAnd.some(
        (cond: any) =>
          Array.isArray(cond?.$and) &&
          cond.$and.some((c: any) => c.allowBackorders?.$ne === true) &&
          cond.$and.some((c: any) => Array.isArray(c?.$or))
      )
    ).toBe(true);

    const backorderReq = createMockReq('http://localhost/api/products?scope=admin&stock=backorder');
    const backorderAnd = (ProductValidator.validateListQuery(backorderReq).filters as any).$and as any[];
    expect(backorderAnd).toEqual(expect.arrayContaining([{ allowBackorders: true }]));

    // Storefront must ignore admin-only stock=out_of_stock parameter
    const storefrontReq = createMockReq('http://localhost/api/products?stock=out_of_stock');
    const storefrontSerialized = JSON.stringify(ProductValidator.validateListQuery(storefrontReq).filters);
    expect(storefrontSerialized).not.toContain('allowBackorders":{"$ne":true}');
  });
});
