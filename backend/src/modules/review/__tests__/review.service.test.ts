import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { ReviewService, parseStoreReviewTimestampMs, selectFreshStoreReviewPool } from '../review.service';
import { ReviewRepository } from '../review.repository';
import { ReviewController } from '../review.controller';
import { ConflictError, ValidationError, NotFoundError } from '../../../core/errors/AppError';
import { clearReviewCaches } from '../../../core/cache/redis';

describe('ReviewService', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await clearReviewCaches();
  });

  it('should successfully add a review and update product stats', async () => {
    vi.spyOn(ReviewRepository, 'findByUserAndProduct').mockResolvedValue(null);
    vi.spyOn(ReviewRepository, 'create').mockResolvedValue({
      id: 'rev_1',
      userId: 'user_123',
      userName: 'Rider Vikram',
      productId: 'prod_456',
      rating: 5,
      comment: 'Top quality riding jacket!',
      createdAt: new Date(),
    } as any);

    vi.spyOn(ReviewRepository, 'calculateRatingStats').mockResolvedValue({
      avgRating: 5.0,
      reviewCount: 1,
    });

    const { ProductRepository } = await import('../../product/product.repository');
    vi.spyOn(ProductRepository, 'updateRatingStats').mockResolvedValue(null as any);

    const result = await ReviewService.addReview('user_123', {
      productId: 'prod_456',
      rating: 5,
      comment: 'Top quality riding jacket!',
      userName: 'Rider Vikram',
    });

    expect(result).toBeDefined();
    expect(result.userId).toBe('user_123');
    expect(result.rating).toBe(5);
    expect(ReviewRepository.findByUserAndProduct).toHaveBeenCalledWith('user_123', 'prod_456');
    expect(ReviewRepository.create).toHaveBeenCalled();
  });

  it('should throw ConflictError if user has already reviewed the product', async () => {
    vi.spyOn(ReviewRepository, 'findByUserAndProduct').mockResolvedValue({
      id: 'existing_rev',
      userId: 'user_123',
      productId: 'prod_456',
      rating: 4,
      comment: 'Already reviewed',
      createdAt: new Date(),
    } as any);

    await expect(
      ReviewService.addReview('user_123', {
        productId: 'prod_456',
        rating: 5,
        comment: 'Trying to review again',
      })
    ).rejects.toThrow(ConflictError);
  });

  it('should calculate correct average rating stats', async () => {
    vi.spyOn(ReviewRepository, 'calculateRatingStats').mockResolvedValue({
      avgRating: 4.5,
      reviewCount: 2,
    });

    const stats = await ReviewRepository.calculateRatingStats('prod_456');
    expect(stats.avgRating).toBe(4.5);
    expect(stats.reviewCount).toBe(2);
  });

  it('should serve randomized and filtered store reviews from cached pool without repeating DB calls', async () => {
    const mockPool = [
      { _id: 'rev-1', externalId: 'ext-1', author: 'A', rating: 5, date: '2026', text: 'Great' },
      { _id: 'rev-2', externalId: 'ext-2', author: 'B', rating: 5, date: '2026', text: 'Awesome' },
      { _id: 'rev-3', externalId: 'ext-3', author: 'C', rating: 4, date: '2026', text: 'Solid' },
    ] as any[];

    const dbSpy = vi.spyOn(ReviewRepository, 'getStoreReviews').mockResolvedValue(mockPool);

    const first = await ReviewService.getStoreReviews(2, true, ['rev-1']);
    const second = await ReviewService.getStoreReviews(2, false, ['ext-2']);

    expect(dbSpy).toHaveBeenCalledTimes(1);
    expect(first.every((r: any) => r._id !== 'rev-1')).toBe(true);
    expect(first).toHaveLength(2);
    expect(second.every((r: any) => r.externalId !== 'ext-2')).toBe(true);
  });

  it('should produce randomized orderings across repeated random requests from the cached pool', async () => {
    const mockPool = Array.from({ length: 12 }, (_, idx) => ({
      _id: `rev-${idx + 1}`,
      externalId: `ext-${idx + 1}`,
      author: `Customer ${idx + 1}`,
      rating: 5,
      date: '2026',
      text: `Review ${idx + 1}`,
    })) as any[];

    vi.spyOn(ReviewRepository, 'getStoreReviews').mockResolvedValue(mockPool);

    const seenSignatures = new Set<string>();
    for (let i = 0; i < 10; i++) {
      const sample = await ReviewService.getStoreReviews(10, true, []);
      expect(sample).toHaveLength(10);
      seenSignatures.add(sample.map((r: any) => r._id).join(','));
    }

    expect(seenSignatures.size).toBeGreaterThan(1);
  });

  it('should set no-store Cache-Control header for random getStoreReviews requests and validate query params', async () => {
    const mockPool = [
      { _id: 'rev-1', externalId: 'ext-1', author: 'A', rating: 5, date: '2026', text: 'Great' },
      { _id: 'rev-2', externalId: 'ext-2', author: 'B', rating: 5, date: '2026', text: 'Awesome' },
    ] as any[];
    vi.spyOn(ReviewRepository, 'getStoreReviews').mockResolvedValue(mockPool);

    const randomReq = new NextRequest('http://localhost:4000/api/v1/reviews/store?random=true&limit=2');
    const randomRes = await ReviewController.getStoreReviews(randomReq);
    expect(randomRes.status).toBe(200);
    expect(randomRes.headers.get('Cache-Control')).toBe('no-store, max-age=0');

    const orderedReq = new NextRequest('http://localhost:4000/api/v1/reviews/store?limit=2');
    const orderedRes = await ReviewController.getStoreReviews(orderedReq);
    expect(orderedRes.status).toBe(200);
    expect(orderedRes.headers.get('Cache-Control')).toBeNull();

    const invalidReq = new NextRequest('http://localhost:4000/api/v1/reviews/store?limit=500');
    await expect(ReviewController.getStoreReviews(invalidReq)).rejects.toThrow(ValidationError);
  });

  it('should moderate review status/reply and recalculate product rating stats', async () => {
    vi.spyOn(ReviewRepository, 'findById').mockResolvedValue({
      _id: 'rev-mod-1',
      productId: 'prod-1',
      rating: 2,
      status: 'approved',
    } as any);
    vi.spyOn(ReviewRepository, 'updateModeration').mockResolvedValue({
      _id: 'rev-mod-1',
      productId: 'prod-1',
      status: 'rejected',
      adminReply: 'Issue resolved',
    } as any);
    vi.spyOn(ReviewRepository, 'calculateRatingStats').mockResolvedValue({
      avgRating: 4.8,
      reviewCount: 4,
    });
    const { ProductRepository } = await import('../../product/product.repository');
    const updateStatsSpy = vi.spyOn(ProductRepository, 'updateRatingStats').mockResolvedValue(null as any);

    const updated = await ReviewService.moderateReview('rev-mod-1', {
      status: 'rejected',
      adminReply: 'Issue resolved',
    });

    expect(updated.status).toBe('rejected');
    expect(updateStatsSpy).toHaveBeenCalledWith('prod-1', 4.8, 4);
  });

  it('should delete review, recalculate product rating stats, and throw NotFoundError if missing', async () => {
    vi.spyOn(ReviewRepository, 'deleteById').mockResolvedValueOnce(null);
    await expect(ReviewService.deleteReview('missing')).rejects.toThrow(NotFoundError);

    vi.spyOn(ReviewRepository, 'deleteById').mockResolvedValueOnce({
      _id: 'rev-del-1',
      productId: 'prod-2',
    } as any);
    vi.spyOn(ReviewRepository, 'calculateRatingStats').mockResolvedValue({
      avgRating: 0,
      reviewCount: 0,
    });
    const { ProductRepository } = await import('../../product/product.repository');
    const updateStatsSpy = vi.spyOn(ProductRepository, 'updateRatingStats').mockResolvedValue(null as any);

    const res = await ReviewService.deleteReview('rev-del-1');
    expect(res).toEqual({ deleted: true, id: 'rev-del-1' });
    expect(updateStatsSpy).toHaveBeenCalledWith('prod-2', 0, 0);
  });

  it('should parse isoDate, relative SerpApi dates, and handle stale anchors safely', () => {
    const now = Date.parse('2026-12-22T06:00:00.000Z');
    const dayMs = 24 * 60 * 60 * 1000;

    // Prefers isoDate over relative date string
    expect(
      parseStoreReviewTimestampMs(
        { isoDate: '2026-12-10T00:00:00.000Z', date: 'a year ago' },
        now
      )
    ).toBe(Date.parse('2026-12-10T00:00:00.000Z'));

    // Parses edited relative date strings
    expect(parseStoreReviewTimestampMs({ date: 'Edited 5 days ago' }, now)).toBe(now - 5 * dayMs);
    expect(parseStoreReviewTimestampMs({ date: 'a week ago' }, now)).toBe(now - 7 * dayMs);
    expect(parseStoreReviewTimestampMs({ date: 'in the last week' }, now)).toBe(now - 7 * dayMs);
    expect(parseStoreReviewTimestampMs({ date: 'yesterday' }, now)).toBe(now - dayMs);
    expect(parseStoreReviewTimestampMs({ date: 'a month ago' }, now)).toBe(now - 30 * dayMs);

    // Anchors relative dates to updatedAt so previously synced "2 weeks ago" reviews age naturally
    const syncedSixMonthsAgo = new Date(now - 180 * dayMs);
    expect(
      parseStoreReviewTimestampMs({ date: '2 weeks ago', updatedAt: syncedSixMonthsAgo }, now)
    ).toBe(now - 194 * dayMs);

    // Clamps future anchor to now
    const futureAnchor = new Date(now + 10 * dayMs);
    expect(
      parseStoreReviewTimestampMs({ date: '3 days ago', updatedAt: futureAnchor }, now)
    ).toBe(now - 3 * dayMs);

    // Does not fabricate an exact timestamp from bare 4-digit years or unknown text
    expect(parseStoreReviewTimestampMs({ date: '2026' }, now)).toBeNull();
    expect(parseStoreReviewTimestampMs({ date: 'Verified Google Review' }, now)).toBeNull();
  });

  it('should filter randomized pool to last 60 days with 4+ rating when at least 10 qualify', () => {
    const now = Date.parse('2026-12-22T06:00:00.000Z');
    const dayMs = 24 * 60 * 60 * 1000;

    const recentFourPlus = Array.from({ length: 12 }, (_, idx) => ({
      _id: `fresh-${idx}`,
      author: `Fresh ${idx}`,
      rating: idx % 2 === 0 ? 5 : 4,
      date: `${idx + 1} days ago`,
      isoDate: new Date(now - (idx + 1) * dayMs),
      text: 'Great riding gear',
    })) as any[];

    const recentLowRated = Array.from({ length: 5 }, (_, idx) => ({
      _id: `low-${idx}`,
      author: `Low ${idx}`,
      rating: idx < 2 ? 3 : 1,
      date: '2 days ago',
      isoDate: new Date(now - 2 * dayMs),
      text: 'Not happy',
    })) as any[];

    const staleReviews = Array.from({ length: 40 }, (_, idx) => ({
      _id: `stale-${idx}`,
      author: `Stale ${idx}`,
      rating: 5,
      date: `${idx + 3} months ago`,
      isoDate: new Date(now - (90 + idx * 10) * dayMs),
      text: 'Old review from last year',
    })) as any[];

    const selected = selectFreshStoreReviewPool(
      [...staleReviews, ...recentLowRated, ...recentFourPlus],
      now
    );

    expect(selected).toHaveLength(12);
    expect(selected.every((r) => String(r._id).startsWith('fresh-'))).toBe(true);
    expect(selected.every((r) => r.rating >= 4)).toBe(true);
  });

  it('should fall back to most recent 20 reviews with 4+ rating when fewer than 10 fall within 60 days', () => {
    const now = Date.parse('2026-12-22T06:00:00.000Z');
    const dayMs = 24 * 60 * 60 * 1000;

    const veryRecent = Array.from({ length: 6 }, (_, idx) => ({
      _id: `recent-${idx}`,
      author: `Recent ${idx}`,
      rating: 5,
      date: `${idx + 1} days ago`,
      text: 'Very fresh',
      createdAt: new Date(now),
    })) as any[];

    const olderButWithinTop20 = Array.from({ length: 14 }, (_, idx) => ({
      _id: `mid-${idx}`,
      author: `Mid ${idx}`,
      rating: 4,
      date: `${70 + idx * 3} days ago`,
      text: 'Fairly recent',
      createdAt: new Date(now),
    })) as any[];

    const veryStale = Array.from({ length: 50 }, (_, idx) => ({
      _id: `old-${idx}`,
      author: `Old ${idx}`,
      rating: 5,
      date: `${idx + 2} years ago`,
      text: 'Way too old',
      createdAt: new Date(now),
    })) as any[];

    const lowRated = [
      { _id: 'bad-1', author: 'Bad', rating: 2, date: '1 day ago', text: 'Bad', createdAt: new Date(now) },
    ] as any[];

    const unknownDate = [
      { _id: 'unknown-1', author: 'Unknown', rating: 5, date: 'on Google', text: 'No date', createdAt: new Date(now) },
    ] as any[];

    const selected = selectFreshStoreReviewPool(
      [...unknownDate, ...veryStale, ...lowRated, ...olderButWithinTop20, ...veryRecent],
      now
    );

    expect(selected).toHaveLength(20);
    expect(selected.slice(0, 6).every((r) => String(r._id).startsWith('recent-'))).toBe(true);
    expect(selected.slice(6, 20).every((r) => String(r._id).startsWith('mid-'))).toBe(true);
    expect(selected.some((r) => String(r._id).startsWith('old-'))).toBe(false);
    expect(selected.some((r) => r._id === 'bad-1')).toBe(false);
    expect(selected.some((r) => r._id === 'unknown-1')).toBe(false);
  });

  it('should filter stale and low-rated reviews only for random requests while keeping full pool for non-random admin view', async () => {
    const now = Date.now();
    const dayMs = 24 * 60 * 60 * 1000;

    const recentPool = Array.from({ length: 30 }, (_, idx) => ({
      _id: `fresh-${idx}`,
      externalId: `ext-fresh-${idx}`,
      author: `Fresh ${idx}`,
      rating: idx % 3 === 0 ? 4 : 5,
      date: `${idx + 1} days ago`,
      isoDate: new Date(now - (idx + 1) * dayMs),
      text: 'Fresh review',
    })) as any[];

    const staleAndLow = [
      {
        _id: 'old-1',
        externalId: 'ext-old-1',
        author: 'Old Customer',
        rating: 5,
        date: '2 years ago',
        isoDate: new Date(now - 730 * dayMs),
        text: 'Very old review',
      },
      {
        _id: 'low-1',
        externalId: 'ext-low-1',
        author: 'Low Customer',
        rating: 2,
        date: '1 day ago',
        isoDate: new Date(now - dayMs),
        text: 'Low rating',
      },
    ] as any[];

    const dbSpy = vi
      .spyOn(ReviewRepository, 'getStoreReviews')
      .mockResolvedValue([...staleAndLow, ...recentPool]);

    const randomSample = await ReviewService.getStoreReviews(10, true, []);
    expect(dbSpy).toHaveBeenCalledWith(1000, false, []);
    expect(randomSample).toHaveLength(10);
    expect(randomSample.every((r: any) => String(r._id).startsWith('fresh-'))).toBe(true);
    expect(randomSample.every((r: any) => r.rating >= 4)).toBe(true);

    const adminList = await ReviewService.getStoreReviews(100, false, []);
    expect(dbSpy).toHaveBeenCalledTimes(1);
    expect(adminList).toHaveLength(32);
    expect(adminList.some((r: any) => r._id === 'old-1')).toBe(true);
    expect(adminList.some((r: any) => r._id === 'low-1')).toBe(true);
  });

  it('should request newestFirst from SerpApi and persist isoDate during syncGoogleReviews', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      json: async () => ({
        reviews: [
          {
            review_id: 'google-1',
            user: { name: 'Rohan Kulkarni' },
            rating: 5,
            date: '3 days ago',
            iso_date: '2026-12-19T10:15:00Z',
            snippet: 'Awesome helmet collection!',
          },
        ],
      }),
    } as any);

    const saveSpy = vi.spyOn(ReviewRepository, 'saveStoreReviews').mockResolvedValue([] as any);

    await ReviewService.syncGoogleReviews('test-serp-key', 1);

    const calledUrl = String(fetchSpy.mock.calls[0]?.[0] || '');
    expect(calledUrl).toContain('sort_by=newestFirst');
    expect(saveSpy).toHaveBeenCalledTimes(1);
    const savedArg = saveSpy.mock.calls[0]?.[0] as any[];
    expect(savedArg).toHaveLength(1);
    expect(savedArg[0].isoDate).toBeInstanceOf(Date);
    expect(savedArg[0].isoDate.toISOString()).toBe('2026-12-19T10:15:00.000Z');
  });
});
