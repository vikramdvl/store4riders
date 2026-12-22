import { Types } from "mongoose";
import { ReviewModel, StoreReviewModel } from "./review.model";
import { IReview, IStoreReview } from "@store4riders/shared-types";

export class ReviewRepository {
  static async create(data: Partial<IReview>): Promise<IReview> {
    const review = new ReviewModel(data);
    return (await review.save()).toObject() as IReview;
  }

  static async findByProductId(productId: string): Promise<IReview[]> {
    return ReviewModel.find({
      productId,
      status: { $nin: ["pending", "rejected"] },
    })
      .sort({ createdAt: -1 })
      .select("-userEmail")
      .lean()
      .exec() as unknown as IReview[];
  }

  static async findByUserAndProduct(userId: string, productId: string): Promise<IReview | null> {
    return ReviewModel.findOne({ userId, productId }).lean().exec() as unknown as IReview | null;
  }

  static async findById(id: string): Promise<IReview | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return ReviewModel.findById(id).lean().exec() as unknown as IReview | null;
  }

  static async findAllAdmin(params: {
    page: number;
    limit: number;
    status?: "all" | "pending" | "approved" | "rejected";
    search?: string;
    rating?: number;
  }): Promise<{
    items: IReview[];
    totalCount: number;
    page: number;
    limit: number;
    counts: { all: number; approved: number; pending: number; rejected: number };
  }> {
    const { page, limit, status = "all", search = "", rating } = params;
    const filter: Record<string, any> = {};

    if (status === "approved") {
      filter.status = { $nin: ["pending", "rejected"] };
    } else if (status === "pending" || status === "rejected") {
      filter.status = status;
    }

    if (rating && rating >= 1 && rating <= 5) {
      filter.rating = rating;
    }

    if (search.trim()) {
      const escaped = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const regex = new RegExp(escaped, "i");
      filter.$or = [
        { userName: regex },
        { city: regex },
        { title: regex },
        { comment: regex },
      ];
    }

    const skip = (page - 1) * limit;
    const [rawItems, totalCount, allCount, pendingCount, rejectedCount] = await Promise.all([
      ReviewModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean()
        .exec() as unknown as Promise<IReview[]>,
      ReviewModel.countDocuments(filter),
      ReviewModel.countDocuments({}),
      ReviewModel.countDocuments({ status: "pending" }),
      ReviewModel.countDocuments({ status: "rejected" }),
    ]);

    const productIds = Array.from(
      new Set(
        rawItems
          .map((r) => String(r.productId || ""))
          .filter((id) => Types.ObjectId.isValid(id))
      )
    );

    const productMap = new Map<string, { name: string; slug: string }>();
    if (productIds.length > 0) {
      const { ProductModel } = await import("../product/product.model");
      const products = await ProductModel.find({ _id: { $in: productIds } })
        .select("name slug")
        .lean()
        .exec();
      for (const p of products as any[]) {
        productMap.set(String(p._id), { name: p.name || "", slug: p.slug || "" });
      }
    }

    const items = rawItems.map((r) => {
      const prod = productMap.get(String(r.productId || ""));
      return {
        ...r,
        status: r.status || "approved",
        productName: prod?.name,
        productSlug: prod?.slug,
      };
    });

    const approvedCount = Math.max(0, allCount - pendingCount - rejectedCount);

    return {
      items,
      totalCount,
      page,
      limit,
      counts: {
        all: allCount,
        approved: approvedCount,
        pending: pendingCount,
        rejected: rejectedCount,
      },
    };
  }

  static async updateModeration(
    id: string,
    updates: {
      status?: "pending" | "approved" | "rejected";
      isVerified?: boolean;
      adminReply?: string;
      repliedAt?: Date;
    }
  ): Promise<IReview | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return ReviewModel.findByIdAndUpdate(id, { $set: updates }, { new: true })
      .lean()
      .exec() as unknown as IReview | null;
  }

  static async deleteById(id: string): Promise<IReview | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return ReviewModel.findByIdAndDelete(id).lean().exec() as unknown as IReview | null;
  }

  static async incrementHelpfulVotes(id: string, userId: string): Promise<{ review: IReview | null; alreadyVoted: boolean }> {
    if (!Types.ObjectId.isValid(id)) return { review: null, alreadyVoted: false };
    const updated = await ReviewModel.findOneAndUpdate(
      { _id: id, status: { $nin: ["pending", "rejected"] }, helpfulVoterIds: { $ne: userId } },
      { $inc: { helpfulVotes: 1 }, $addToSet: { helpfulVoterIds: userId } },
      { new: true }
    )
      .select("-userEmail")
      .lean()
      .exec() as unknown as IReview | null;

    if (updated) return { review: updated, alreadyVoted: false };

    const exists = await ReviewModel.exists({ _id: id, status: { $nin: ["pending", "rejected"] } });
    return { review: null, alreadyVoted: Boolean(exists) };
  }

  static async calculateRatingStats(
    productId: string
  ): Promise<{ avgRating: number; reviewCount: number }> {
    const reviews = await ReviewModel.find({
      productId,
      status: { $nin: ["pending", "rejected"] },
    })
      .select("rating")
      .lean()
      .exec();
    if (!reviews || reviews.length === 0) {
      return { avgRating: 0, reviewCount: 0 };
    }
    const total = reviews.reduce((sum, r: any) => sum + (r.rating || 0), 0);
    const avgRating = Number((total / reviews.length).toFixed(1));
    return { avgRating, reviewCount: reviews.length };
  }

  static async getStoreReviews(
    limit: number = 20,
    random: boolean = false,
    excludeIds: string[] = []
  ): Promise<IStoreReview[]> {
    const matchConditions: any = { isActive: true };

    if (excludeIds && excludeIds.length > 0) {
      const validObjectIds = excludeIds
        .filter((id) => Types.ObjectId.isValid(id))
        .map((id) => new Types.ObjectId(id));

      matchConditions.$and = [
        ...(validObjectIds.length > 0 ? [{ _id: { $nin: validObjectIds } }] : []),
        { externalId: { $nin: excludeIds } },
      ];
    }

    if (random) {
      return StoreReviewModel.aggregate([
        { $match: matchConditions },
        { $sort: { isoDate: -1, createdAt: -1 } },
        { $limit: Math.max(limit, 100) },
        { $sample: { size: limit } },
      ]).exec() as unknown as IStoreReview[];
    }

    return StoreReviewModel.find(matchConditions)
      .sort({ isoDate: -1, createdAt: -1 })
      .limit(limit)
      .lean()
      .exec() as unknown as IStoreReview[];
  }

  static async countStoreReviews(): Promise<number> {
    return StoreReviewModel.countDocuments({ isActive: true });
  }

  static async calculateStoreRatingStats(): Promise<{ avgRating: number; reviewCount: number }> {
    const reviews = await StoreReviewModel.find({ isActive: true }).select("rating").lean().exec();
    if (!reviews || reviews.length === 0) {
      return { avgRating: 0, reviewCount: 0 };
    }
    const total = reviews.reduce((sum, r: any) => sum + (r.rating || 0), 0);
    const avgRating = Number((total / reviews.length).toFixed(1));
    return { avgRating, reviewCount: reviews.length };
  }

  static async saveStoreReviews(reviews: Partial<IStoreReview>[]): Promise<IStoreReview[]> {
    if (!reviews || reviews.length === 0) {
      return this.getStoreReviews(100);
    }

    const operations = reviews.map((r, idx) => {
      const externalId =
        r.externalId ||
        `google-review-${(r.author || "customer").toLowerCase().replace(/[^a-z0-9]/g, "-")}-${idx}`;

      return {
        updateOne: {
          filter: { externalId },
          update: {
            $set: {
              author: r.author,
              rating: typeof r.rating === "number" ? r.rating : 5,
              date: r.date || "Recently",
              ...(r.isoDate ? { isoDate: r.isoDate } : {}),
              text: r.text || "",
              link: r.link,
              avatarUrl: r.avatarUrl,
              source: r.source || "google",
              externalId,
              isActive: r.isActive !== undefined ? r.isActive : true,
            },
            $setOnInsert: {
              createdAt: new Date(),
            },
          },
          upsert: true,
        },
      };
    });

    await StoreReviewModel.bulkWrite(operations);
    return this.getStoreReviews(100);
  }
}
