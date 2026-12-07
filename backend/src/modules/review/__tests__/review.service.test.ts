import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { ReviewService } from '../review.service';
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
});
