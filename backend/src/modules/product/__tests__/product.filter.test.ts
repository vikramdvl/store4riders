import { describe, it, expect } from 'vitest';
import { ProductValidator } from '../product.validator';
import {
  extractCategoryLeafSlugs,
  extractPriceSeoCategorySlugs,
  resolveDirectL1ParentSlugInTree,
  resolveDirectParentSlugInTree,
} from '../product.category-constants';
import { NextRequest } from 'next/server';

describe('Product Filter & Query Validation Suite', () => {
  const createMockReq = (url: string) => {
    return {
      nextUrl: new URL(url),
    } as NextRequest;
  };

  describe('1. Category Filtering & Mapping', () => {
    it('should correctly build query for singular category (e.g. helmet)', () => {
      const req = createMockReq('http://localhost/api/products?category=helmet');
      const result = ProductValidator.validateListQuery(req);
      
      expect(result.filters).toBeDefined();
      const andConditions = (result.filters as any).$and;
      expect(Array.isArray(andConditions)).toBe(true);

      const hasCategoryMatch = andConditions.some((cond: any) => {
        if (cond.categorySlugs?.$in) {
          return cond.categorySlugs.$in.includes('helmet') && cond.categorySlugs.$in.includes('helmets');
        }
        if (cond.$or) {
          return cond.$or.some((sub: any) => sub.categorySlugs?.$in?.includes('helmet'));
        }
        return false;
      });
      expect(hasCategoryMatch).toBe(true);
    });

    it('should correctly build query for plural category (e.g. motorcycle-helmets)', () => {
      const req = createMockReq('http://localhost/api/products?category=motorcycle-helmets');
      const result = ProductValidator.validateListQuery(req);
      
      const andConditions = (result.filters as any).$and;
      expect(Array.isArray(andConditions)).toBe(true);

      const hasCategoryMatch = andConditions.some((cond: any) => {
        if (cond.categorySlugs?.$in) {
          return cond.categorySlugs.$in.includes('motorcycle-helmets');
        }
        if (cond.$or) {
          return cond.$or.some((sub: any) => sub.categorySlugs?.$in?.includes('motorcycle-helmets'));
        }
        return false;
      });
      expect(hasCategoryMatch).toBe(true);
    });

    it('should handle nested path categories (e.g. riding-gear/riding-jacket)', () => {
      const req = createMockReq('http://localhost/api/products?category=riding-gear/riding-jacket');
      const result = ProductValidator.validateListQuery(req);
      
      const andConditions = (result.filters as any).$and;
      const hasJacketMatch = andConditions.some((cond: any) => {
        if (cond.categorySlugs?.$in) {
          return cond.categorySlugs.$in.includes('riding-jacket');
        }
        if (cond.$or) {
          return cond.$or.some((sub: any) => sub.categorySlugs?.$in?.includes('riding-jacket'));
        }
        return false;
      });
      expect(hasJacketMatch).toBe(true);
    });
  });

  describe('2. Brand Filtering', () => {
    it('should filter by single brand (e.g. brand=axor)', () => {
      const req = createMockReq('http://localhost/api/products?brand=axor');
      const result = ProductValidator.validateListQuery(req);
      
      const andConditions = (result.filters as any).$and;
      const hasBrandCondition = andConditions.some((cond: any) => {
        return cond.$or && cond.$or.some((sub: any) => sub.brand || sub.name);
      });
      expect(hasBrandCondition).toBe(true);
    });

    it('should filter by multiple brands comma-separated (e.g. brand=axor,smk,ls2)', () => {
      const req = createMockReq('http://localhost/api/products?brand=axor,smk,ls2');
      const result = ProductValidator.validateListQuery(req);
      
      const andConditions = (result.filters as any).$and;
      // Multiple brands are nested inside an $or containing each brand's match condition
      const multiBrandCond = andConditions.find((cond: any) => cond.$or && cond.$or.length === 3);
      expect(multiBrandCond).toBeDefined();
      expect(multiBrandCond.$or.length).toBe(3);
    });
  });

  describe('3. Price Range Filtering', () => {
    it('should filter with both minPrice and maxPrice (e.g. ₹3,000 - ₹6,000)', () => {
      const req = createMockReq('http://localhost/api/products?minPrice=3000&maxPrice=6000');
      const result = ProductValidator.validateListQuery(req);
      
      const andConditions = (result.filters as any).$and;
      const priceCond = andConditions.find((cond: any) => cond.$or && cond.$or[0]?.specialPrice?.$gte === 3000);
      expect(priceCond).toBeDefined();
      expect(priceCond.$or[0].specialPrice).toEqual({ $gte: 3000, $lte: 6000, $gt: 0 });
      expect(priceCond.$or[1].basePrice).toEqual({ $gte: 3000, $lte: 6000, $gt: 0 });
    });

    it('should filter with only minPrice (e.g. > ₹10,000)', () => {
      const req = createMockReq('http://localhost/api/products?minPrice=10000');
      const result = ProductValidator.validateListQuery(req);
      
      const andConditions = (result.filters as any).$and;
      const priceCond = andConditions.find((cond: any) => cond.$or && cond.$or[0]?.specialPrice?.$gte === 10000);
      expect(priceCond).toBeDefined();
      expect(priceCond.$or[1].basePrice.$gte).toBe(10000);
    });

    it('should filter with only maxPrice (e.g. < ₹3,000)', () => {
      const req = createMockReq('http://localhost/api/products?maxPrice=3000');
      const result = ProductValidator.validateListQuery(req);
      
      const andConditions = (result.filters as any).$and;
      const priceCond = andConditions.find((cond: any) => cond.$or && cond.$or[0]?.specialPrice?.$lte === 3000);
      expect(priceCond).toBeDefined();
      expect(priceCond.$or[1].basePrice.$lte).toBe(3000);
    });
  });

  describe('4. Filter Combinations (Category + Brand + Price + InStock + Sort)', () => {
    it('should correctly combine Category + Brand + Price together without collisions', () => {
      const req = createMockReq('http://localhost/api/products?category=helmets&brand=axor&minPrice=2000&maxPrice=8000&inStock=true&sort=price-asc');
      const result = ProductValidator.validateListQuery(req);
      
      // 1. Pagination & Sort
      expect(result.page).toBe(1);
      expect(result.limit).toBe(12);
      expect(result.sort).toEqual({ basePrice: 1, _id: -1 });

      // 2. Status guard
      expect(result.filters.status).toEqual({ $nin: ['draft', 'archived'] });
      expect(result.filters.visibility).toEqual({ $nin: ['1', 'Not Visible Individually'] });

      // 3. $and conditions containing Category, Brand, Price, and inStock
      const andConditions = (result.filters as any).$and;
      expect(andConditions).toBeDefined();
      expect(andConditions.length).toBeGreaterThanOrEqual(4);

      // Verify InStock condition exists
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

      // Verify Price condition exists
      const hasPrice = andConditions.some((cond: any) => cond.$or && cond.$or[0]?.specialPrice?.$gte === 2000);
      expect(hasPrice).toBe(true);
    });

    it('should enforce status not draft or archived by default', () => {
      const req = createMockReq('http://localhost/api/products');
      const result = ProductValidator.validateListQuery(req);
      
      expect(result.filters.status).toEqual({ $nin: ['draft', 'archived'] });
      expect(result.filters.visibility).toEqual({ $nin: ['1', 'Not Visible Individually'] });
    });
  });

  describe('6. Motorcycle Model Filtering', () => {
    it('should correctly parse and build motorcycle_model query condition for accessories & spares', () => {
      const req = createMockReq('http://localhost/api/products?category=brake-pads&motorcycle_model=KTM%20Duke%20125');
      const result = ProductValidator.validateListQuery(req);

      const andConditions = (result.filters as any).$and;
      expect(andConditions).toBeDefined();

      const modelCondition = andConditions.find((cond: any) => {
        return cond.$or && cond.$or.some((sub: any) => sub['attributes.motorcycle_model'] || sub['attributes.bike_compatibility']);
      });

      expect(modelCondition).toBeDefined();
      expect(modelCondition.$or.length).toBeGreaterThanOrEqual(4);
    });

    it('should handle comma-separated motorcycle models', () => {
      const req = createMockReq('http://localhost/api/products?category=motorcycle-accessories-online&motorcycle_model=KTM%20Duke%20125,Yamaha%20R15');
      const result = ProductValidator.validateListQuery(req);

      const andConditions = (result.filters as any).$and;
      expect(andConditions).toBeDefined();

      const modelCondition = andConditions.find((cond: any) => {
        return cond.$or && cond.$or.some((sub: any) => sub['attributes.motorcycle_model']);
      });

      expect(modelCondition).toBeDefined();
    });
  });

  describe('7. Riding Pants & Luggage Category Expansion', () => {
    const collectFilterTokens = (node: unknown, out: string[] = []): string[] => {
      if (!node) return out;
      if (node instanceof RegExp) {
        out.push(node.source);
        return out;
      }
      if (typeof node === 'string') {
        out.push(node);
        return out;
      }
      if (Array.isArray(node)) {
        for (const item of node) collectFilterTokens(item, out);
        return out;
      }
      if (typeof node === 'object') {
        for (const val of Object.values(node as Record<string, unknown>)) {
          collectFilterTokens(val, out);
        }
      }
      return out;
    };

    it('should expand riding-pants query to include touring pants and riding jeans', () => {
      const req = createMockReq('http://localhost/api/products?category=riding-pants');
      const result = ProductValidator.validateListQuery(req);
      const tokens = collectFilterTokens(result.filters).join(' ');

      expect(tokens).toContain('riding-pants');
      expect(tokens).toContain('touring-pants');
      expect(tokens).toContain('motorcycle-riding-jeans');
      expect(tokens).toContain('riding-jeans');
    });

    it('should expand luggage and motorcycle-bags-bike-luggage queries to include luggage subcategories', () => {
      for (const slug of ['luggage', 'bike-luggage', 'motorcycle-bags', 'motorcycle-bags-bike-luggage']) {
        const req = createMockReq(`http://localhost/api/products?category=${slug}`);
        const result = ProductValidator.validateListQuery(req);
        const tokens = collectFilterTokens(result.filters).join(' ');

        expect(tokens).toContain('tank-bags-bikes');
        expect(tokens).toContain('saddle-bags-bikes');
        expect(tokens).toContain('motorcycle-tail-bags');
        expect(tokens).toContain('bike-top-box');
      }
    });

    it('should expand boots, gloves, helmets, and riding-gear parents without regressing kneepads exclusion', () => {
      const bootsTokens = collectFilterTokens(
        ProductValidator.validateListQuery(createMockReq('http://localhost/api/products?category=motorcycle-riding-boots')).filters
      ).join(' ');
      expect(bootsTokens).toContain('short-biking-boots');
      expect(bootsTokens).toContain('sports-riding-shoes');
      expect(bootsTokens).toContain('off-road-riding-boots');

      const glovesTokens = collectFilterTokens(
        ProductValidator.validateListQuery(createMockReq('http://localhost/api/products?category=riding-gloves')).filters
      ).join(' ');
      expect(glovesTokens).toContain('full-gauntlet-gloves');
      expect(glovesTokens).toContain('semi-gauntlet-gloves');

      const helmetsTokens = collectFilterTokens(
        ProductValidator.validateListQuery(createMockReq('http://localhost/api/products?category=motorcycle-helmets')).filters
      ).join(' ');
      expect(helmetsTokens).toContain('full-face-helmets');
      expect(helmetsTokens).not.toContain('helmet-accessories');

      const pantsAnd = (ProductValidator.validateListQuery(createMockReq('http://localhost/api/products?category=riding-pants')).filters as any).$and;
      const pantsExcludes = pantsAnd.filter((c: any) => c.name?.$not);
      expect(pantsExcludes.some((c: any) => c.name.$not.test('Scala Kneepads'))).toBe(true);
      expect(pantsExcludes.some((c: any) => c.name.$not.test('Rynox Downtown Pro Motorcycle Jeans with D3O Protectors'))).toBe(false);
    });
  });

  describe('5. Sorting Variations', () => {
    it('should parse sort=price-desc correctly', () => {
      const req = createMockReq('http://localhost/api/products?sort=price-desc');
      const result = ProductValidator.validateListQuery(req);
      expect(result.sort).toEqual({ basePrice: -1, _id: -1 });
    });

    it('should parse sort=rating correctly', () => {
      const req = createMockReq('http://localhost/api/products?sort=rating');
      const result = ProductValidator.validateListQuery(req);
      expect(result.sort).toEqual({ avgRating: -1, _id: -1 });
    });

    it('should default sort to featured/newest when not provided', () => {
      const req = createMockReq('http://localhost/api/products');
      const result = ProductValidator.validateListQuery(req);
      expect(result.sort).toEqual({ isFeatured: -1, createdAt: -1, _id: -1 });
    });

    it('should enforce in-stock variants and discount price guards on storefront price filtering', () => {
      const req = createMockReq('http://localhost/api/products?minPrice=6000&maxPrice=10000');
      const result = ProductValidator.validateListQuery(req);
      const andConditions = (result.filters as any).$and as any[];
      const priceCond = andConditions.find((cond: any) => cond.$or && cond.$or[0]?.specialPrice?.$gte === 6000);

      expect(priceCond).toBeDefined();
      expect(priceCond.$or[1].$or).toBeDefined();
      expect(priceCond.$or[2].variants.$elemMatch.stock).toEqual({ $gt: 0 });
    });

    it('should honor hiddenCategorySlugs overrides on price-SEO category pages for both manual and dynamic matches', () => {
      const req = createMockReq('http://localhost/api/products?category=helmets-between-rs-5000-6000');
      const result = ProductValidator.validateListQuery(req);
      const andConditions = (result.filters as any).$and as any[];

      const priceSeoOr = andConditions.find(
        (cond: any) =>
          Array.isArray(cond.$or) &&
          cond.$or.some((sub: any) => sub.categorySlugs === 'helmets-between-rs-5000-6000')
      );
      expect(priceSeoOr).toBeDefined();

      const hiddenCond = andConditions.find((cond: any) => cond.hiddenCategorySlugs?.$nin);
      expect(hiddenCond).toBeDefined();
      expect(hiddenCond.hiddenCategorySlugs.$nin).toContain('helmets-between-rs-5000-6000');
      expect(hiddenCond.hiddenCategorySlugs.$nin).not.toContain('motorcycle-helmets');

      // Multi-category OR query wraps the price-SEO branch in $and with hiddenCategorySlugs
      const multiReq = createMockReq('http://localhost/api/products?category=helmets-between-rs-5000-6000,riding-pants');
      const multiRes = ProductValidator.validateListQuery(multiReq);
      const multiOr = (multiRes.filters as any).$and.find(
        (cond: any) =>
          Array.isArray(cond.$or) &&
          cond.$or.some((b: any) => Array.isArray(b.$and) && b.$and.some((p: any) => p.hiddenCategorySlugs?.$nin))
      );
      expect(multiOr).toBeDefined();
      const seoBranch = multiOr.$or.find(
        (b: any) =>
          Array.isArray(b.$and) &&
          b.$and.some((part: any) => part.hiddenCategorySlugs?.$nin?.includes('helmets-between-rs-5000-6000'))
      );
      expect(seoBranch).toBeDefined();

      // Admin query (scope=admin) does not apply storefront hiddenCategorySlugs filter
      const adminReq = createMockReq('http://localhost/api/products?category=helmets-between-rs-5000-6000&scope=admin');
      const adminRes = ProductValidator.validateListQuery(adminReq);
      const adminHidden = (adminRes.filters as any).$and.find((cond: any) => cond.hiddenCategorySlugs?.$nin);
      expect(adminHidden).toBeUndefined();
    });

    it('should scope price-SEO auto-match to the resolved direct L1 parent while preserving explicit admin/CSV assignments', () => {
      const tree = [
        {
          slug: 'motorcycle-helmets',
          children: [
            {
              slug: 'full-face-helmets',
              children: [
                { slug: 'best-helmets-under-rs-5000', children: [] },
                { slug: 'helmets-between-rs-5000-6000', children: [] },
              ],
            },
            {
              slug: 'off-road-helmets',
              children: [{ slug: 'smk-allterra-helmets', children: [] }],
            },
            {
              slug: 'soft-deleted-price',
              children: [{ slug: 'helmets-below-rs-3000', isDeleted: true, children: [] }],
            },
          ],
        },
      ];

      expect(extractPriceSeoCategorySlugs('best-helmets-under-rs-5000,riding-pants')).toEqual([
        'best-helmets-under-rs-5000',
      ]);
      expect(resolveDirectParentSlugInTree(tree, 'best-helmets-under-rs-5000')).toBe('full-face-helmets');
      expect(resolveDirectParentSlugInTree(tree, 'helmets-between-rs-5000-6000')).toBe('full-face-helmets');
      expect(resolveDirectParentSlugInTree(tree, 'helmets-below-rs-3000')).toBeNull();
      expect(resolveDirectParentSlugInTree([], 'best-helmets-under-rs-5000')).toBeNull();

      // Fallback to slug parentId when category wasn't nested inside a DB parent node
      expect(
        resolveDirectParentSlugInTree(
          [{ slug: 'best-helmets-under-rs-5000', parentId: 'full-face-helmets', children: [] }],
          'best-helmets-under-rs-5000'
        )
      ).toBe('full-face-helmets');

      const req = createMockReq('http://localhost/api/products?category=best-helmets-under-rs-5000');
      const result = ProductValidator.validateListQuery(req, undefined, {
        'best-helmets-under-rs-5000': 'full-face-helmets',
      });
      const andConditions = (result.filters as any).$and as any[];
      const priceSeoOr = andConditions.find(
        (cond: any) =>
          Array.isArray(cond.$or) &&
          cond.$or.some((sub: any) => sub.categorySlugs === 'best-helmets-under-rs-5000')
      );
      expect(priceSeoOr).toBeDefined();

      // Manual Admin / CSV assignments stay respected
      expect(priceSeoOr.$or.some((sub: any) => sub.categorySlugs === 'best-helmets-under-rs-5000')).toBe(true);
      expect(priceSeoOr.$or.some((sub: any) => sub.categoryId === 'best-helmets-under-rs-5000')).toBe(true);

      // Auto-match branch is strictly scoped to full-face-helmets (NOT motorcycle-helmets / helmets)
      const autoBranch = priceSeoOr.$or.find((sub: any) => Array.isArray(sub.$and));
      expect(autoBranch).toBeDefined();
      const autoBranchStr = JSON.stringify(autoBranch);
      expect(autoBranchStr).toContain('full-face-helmets');
      expect(autoBranchStr).not.toContain('"motorcycle-helmets"');
      expect(autoBranchStr).not.toContain('"helmets"');
      // Hidden check on L1 parent is enforced inside auto-match branch
      expect(autoBranchStr).toContain('hiddenCategorySlugs');

      // Outer $and ALSO enforces direct L1 exclusion & hiddenCategorySlugs so legacy
      // open-face/modular tags cannot leak through the manual branch
      const outerHiddenLists = andConditions
        .filter((c: any) => Array.isArray(c.hiddenCategorySlugs?.$nin))
        .flatMap((c: any) => c.hiddenCategorySlugs.$nin);
      expect(outerHiddenLists).toContain('best-helmets-under-rs-5000');
      expect(outerHiddenLists).toContain('full-face-helmets');
      expect(outerHiddenLists).not.toContain('motorcycle-helmets');
      const outerBlocksOpenFace = andConditions.some(
        (c: any) => c.name?.$not instanceof RegExp && c.name.$not.test('Axor Open Face Helmet')
      );
      expect(outerBlocksOpenFace).toBe(true);
    });

    it('should also inherit direct L1 exclusions and hiddenCategorySlugs for non-price L2 categories (e.g. buy-smk-stellar-helmets-online)', () => {
      const tree = [
        {
          slug: 'motorcycle-helmets',
          children: [
            {
              slug: 'full-face-helmets',
              children: [
                { slug: 'buy-smk-stellar-helmets-online', children: [] },
                { slug: 'ls2-ff800-storm-ii-helmets-touring-range', children: [] },
                { slug: 'smk-nova-helmets', children: [] },
              ],
            },
            {
              slug: 'modular-helmets',
              children: [{ slug: 'smk-gullwing-helmets', children: [] }],
            },
            {
              slug: 'off-road-helmets',
              children: [{ slug: 'smk-allterra-helmets', children: [] }],
            },
          ],
        },
      ];

      expect(extractCategoryLeafSlugs('motorcycle-helmets,buy-smk-stellar-helmets-online')).toEqual([
        'buy-smk-stellar-helmets-online',
      ]);
      // L1 directly under L0 root returns null (must NOT inherit L0 motorcycle-helmets hiddenCategorySlugs)
      expect(resolveDirectL1ParentSlugInTree(tree, 'full-face-helmets')).toBeNull();
      // Non-price L2s resolve their real direct L1 parent
      expect(resolveDirectL1ParentSlugInTree(tree, 'buy-smk-stellar-helmets-online')).toBe('full-face-helmets');
      expect(resolveDirectL1ParentSlugInTree(tree, 'ls2-ff800-storm-ii-helmets-touring-range')).toBe('full-face-helmets');
      expect(resolveDirectL1ParentSlugInTree(tree, 'smk-nova-helmets')).toBe('full-face-helmets');
      expect(resolveDirectL1ParentSlugInTree(tree, 'smk-gullwing-helmets')).toBe('modular-helmets');
      expect(resolveDirectL1ParentSlugInTree(tree, 'smk-allterra-helmets')).toBe('off-road-helmets');

      // Storefront query on `buy-smk-stellar-helmets-online` inherits `full-face-helmets` exclusions & hidden check
      const req = createMockReq('http://localhost/api/products?category=buy-smk-stellar-helmets-online');
      const result = ProductValidator.validateListQuery(req, undefined, {
        'buy-smk-stellar-helmets-online': 'full-face-helmets',
      });
      const andConditions = (result.filters as any).$and as any[];
      const hiddenLists = andConditions
        .filter((c: any) => Array.isArray(c.hiddenCategorySlugs?.$nin))
        .flatMap((c: any) => c.hiddenCategorySlugs.$nin);
      expect(hiddenLists).toContain('buy-smk-stellar-helmets-online');
      expect(hiddenLists).toContain('full-face-helmets');
      expect(hiddenLists).not.toContain('motorcycle-helmets');

      // Full-face exclusion regex (blocking modular / open face / off road) is inherited
      const hasFullFaceExclude = andConditions.some(
        (c: any) => c.name?.$not instanceof RegExp && c.name.$not.test('Axor Open Face Helmet')
      );
      expect(hasFullFaceExclude).toBe(true);

      // Admin scope bypasses inherited parent hiddenCategorySlugs & exclusions
      const adminReq = createMockReq('http://localhost/api/products?category=buy-smk-stellar-helmets-online&scope=admin');
      const adminRes = ProductValidator.validateListQuery(adminReq, undefined, {
        'buy-smk-stellar-helmets-online': 'full-face-helmets',
      });
      const adminHidden = (adminRes.filters as any).$and.find((c: any) => c.hiddenCategorySlugs?.$nin);
      expect(adminHidden).toBeUndefined();
    });
  });
});
