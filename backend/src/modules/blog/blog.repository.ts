import mongoose, { ClientSession, FilterQuery } from "mongoose";
import { BlogPostModel, BlogCategoryModel, BlogCommentModel, BlogAuthorModel } from "./blog.model";
import { slugify } from "@store4riders/shared-utils";
import {
  IBlogPost,
  IBlogCategory,
  IBlogComment,
  IBlogPostQuery,
  IBlogAuthor,
  IBlogAuthorProfile,
} from "@store4riders/shared-types";

export class BlogRepository {
  // ===================== POSTS =====================

  static async findPosts(
    filter: FilterQuery<IBlogPost>,
    page: number = 1,
    limit: number = 10,
    sortBy: string = "publishedAt",
    sortOrder: "asc" | "desc" = "desc"
  ): Promise<{ items: IBlogPost[]; totalCount: number }> {
    const skip = (page - 1) * limit;
    const sortField = sortBy === "views" ? "views" : sortBy === "title" ? "title" : sortBy === "createdAt" ? "createdAt" : "publishedAt";
    const sortDirection = sortOrder === "asc" ? 1 : -1;

    const [items, totalCount] = await Promise.all([
      BlogPostModel.find(filter)
        .select("-content")
        .sort({ [sortField]: sortDirection })
        .skip(skip)
        .limit(limit)
        .lean()
        .exec() as unknown as Promise<IBlogPost[]>,
      BlogPostModel.countDocuments(filter).exec(),
    ]);

    return { items, totalCount };
  }

  static async findPostById(id: string): Promise<IBlogPost | null> {
    if (mongoose.Types.ObjectId.isValid(id)) {
      const post = await BlogPostModel.findById(id).lean().exec();
      if (post) return post as unknown as IBlogPost;
    }
    return BlogPostModel.findOne({ slug: id.toLowerCase() }).lean().exec() as unknown as Promise<IBlogPost | null>;
  }

  static async findPostBySlug(slug: string, selectFields?: string): Promise<IBlogPost | null> {
    const query = BlogPostModel.findOne({ slug: slug.toLowerCase() });
    if (selectFields) {
      query.select(selectFields);
    }
    const post = await query.lean().exec();
    if (post) return post as unknown as IBlogPost;
    if (mongoose.Types.ObjectId.isValid(slug)) {
      const idQuery = BlogPostModel.findById(slug);
      if (selectFields) {
        idQuery.select(selectFields);
      }
      return idQuery.lean().exec() as unknown as Promise<IBlogPost | null>;
    }
    return null;
  }

  static async findRelatedPosts(
    currentSlug: string,
    categorySlug?: string,
    tags?: string[],
    limit: number = 4,
    manualPostIds?: string[]
  ): Promise<IBlogPost[]> {
    const normalizedCurrentSlug = currentSlug.toLowerCase();
    const picked: IBlogPost[] = [];
    const pickedObjectIds: mongoose.Types.ObjectId[] = [];
    const pickedSlugs = new Set<string>([normalizedCurrentSlug]);

    if (Array.isArray(manualPostIds) && manualPostIds.length > 0) {
      const objectIds = manualPostIds
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
        .map((id) => new mongoose.Types.ObjectId(id));
      const slugCandidates = manualPostIds
        .map((id) => String(id).trim().toLowerCase())
        .filter(Boolean);

      const manualDocs = (await BlogPostModel.find({
        status: "published",
        slug: { $ne: normalizedCurrentSlug },
        $or: [
          ...(objectIds.length > 0 ? [{ _id: { $in: objectIds } }] : []),
          ...(slugCandidates.length > 0 ? [{ slug: { $in: slugCandidates } }] : []),
        ],
      })
        .select("-content")
        .lean()
        .exec()) as unknown as IBlogPost[];

      const byKey = new Map<string, IBlogPost>();
      for (const doc of manualDocs) {
        if (doc._id) byKey.set(String(doc._id), doc);
        if (doc.slug) byKey.set(String(doc.slug).toLowerCase(), doc);
      }

      for (const ref of manualPostIds) {
        if (picked.length >= limit) break;
        const found = byKey.get(String(ref)) || byKey.get(String(ref).toLowerCase());
        if (found && !pickedSlugs.has(String(found.slug).toLowerCase())) {
          picked.push(found);
          pickedSlugs.add(String(found.slug).toLowerCase());
          if (found._id && mongoose.Types.ObjectId.isValid(String(found._id))) {
            pickedObjectIds.push(new mongoose.Types.ObjectId(String(found._id)));
          }
        }
      }
    }

    const remaining = limit - picked.length;
    if (remaining <= 0) {
      return picked;
    }

    const filter: FilterQuery<IBlogPost> = {
      slug: { $nin: Array.from(pickedSlugs) },
      ...(pickedObjectIds.length > 0 ? { _id: { $nin: pickedObjectIds } } : {}),
      status: "published",
    };

    const orConditions: any[] = [];
    if (categorySlug) {
      orConditions.push({ categorySlug });
    }
    if (tags && tags.length > 0) {
      orConditions.push({ tags: { $in: tags } });
    }

    if (orConditions.length > 0) {
      filter.$or = orConditions;
    }

    const autoPosts = (await BlogPostModel.find(filter)
      .select("-content")
      .sort({ publishedAt: -1 })
      .limit(remaining)
      .lean()
      .exec()) as unknown as IBlogPost[];

    return [...picked, ...autoPosts];
  }

  static async findRelatedProductsBySkus(skus: string[]): Promise<any[]> {
    const cleaned = Array.from(new Set(skus.map((s) => String(s).trim()).filter(Boolean)));
    if (cleaned.length === 0) return [];

    const { ProductModel } = await import("../product/product.model");
    const docs = await ProductModel.find({
      sku: { $in: cleaned },
      status: { $nin: ["draft", "archived"] },
      visibility: { $nin: ["1", "Not Visible Individually"] },
    })
      .select("name slug sku brand basePrice specialPrice images stockStatus qty allowBackorders variants")
      .lean()
      .exec();

    const bySku = new Map<string, any>();
    for (const doc of docs as any[]) {
      if (doc?.sku) bySku.set(String(doc.sku).toLowerCase(), doc);
    }

    return cleaned
      .map((sku) => bySku.get(sku.toLowerCase()))
      .filter(Boolean);
  }

  static async createPost(data: Partial<IBlogPost>, session?: ClientSession): Promise<IBlogPost> {
    const post = new BlogPostModel(data);
    const saved = await post.save({ session });
    return saved.toObject() as IBlogPost;
  }

  static async updatePost(
    id: string,
    data: Partial<IBlogPost>,
    session?: ClientSession
  ): Promise<IBlogPost | null> {
    if (mongoose.Types.ObjectId.isValid(id)) {
      const post = await BlogPostModel.findByIdAndUpdate(id, data, { new: true, session })
        .lean()
        .exec();
      if (post) return post as unknown as IBlogPost;
    }
    return BlogPostModel.findOneAndUpdate({ slug: id.toLowerCase() }, data, { new: true, session })
      .lean()
      .exec() as unknown as Promise<IBlogPost | null>;
  }

  static async deletePost(id: string, session?: ClientSession): Promise<IBlogPost | null> {
    if (mongoose.Types.ObjectId.isValid(id)) {
      const post = await BlogPostModel.findByIdAndDelete(id, { session })
        .lean()
        .exec();
      if (post) return post as unknown as IBlogPost;
    }
    return BlogPostModel.findOneAndDelete({ slug: id.toLowerCase() }, { session })
      .lean()
      .exec() as unknown as Promise<IBlogPost | null>;
  }

  static async incrementViews(id: string): Promise<void> {
    await BlogPostModel.findByIdAndUpdate(
      id,
      { $inc: { views: 1 } },
      { timestamps: false }
    ).exec();
  }

  static async countPostsByCategory(categorySlug: string): Promise<number> {
    return BlogPostModel.countDocuments({ categorySlug, status: "published" }).exec();
  }

  /**
   * Fetches lightweight published blog post slugs and timestamps for XML sitemap generation.
   */
  static async findSitemapEntries(): Promise<
    Array<{ slug: string; updatedAt?: Date; publishedAt?: Date }>
  > {
    return BlogPostModel.find({
      status: "published",
      slug: { $exists: true, $ne: "" },
    })
      .select("slug updatedAt publishedAt")
      .sort({ publishedAt: -1 })
      .lean()
      .exec() as unknown as Promise<
      Array<{ slug: string; updatedAt?: Date; publishedAt?: Date }>
    >;
  }

  // ===================== CATEGORIES =====================

  static async findAllCategories(includeInactive: boolean = false): Promise<IBlogCategory[]> {
    const filter = includeInactive ? {} : { isActive: { $ne: false } };
    return BlogCategoryModel.find(filter)
      .sort({ order: 1, name: 1 })
      .lean()
      .exec() as unknown as Promise<IBlogCategory[]>;
  }

  static async findCategoryById(id: string): Promise<IBlogCategory | null> {
    if (mongoose.Types.ObjectId.isValid(id)) {
      const cat = await BlogCategoryModel.findById(id).lean().exec();
      if (cat) return cat as unknown as IBlogCategory;
    }
    return BlogCategoryModel.findOne({ slug: id.toLowerCase() }).lean().exec() as unknown as Promise<IBlogCategory | null>;
  }

  static async findCategoryBySlug(slug: string): Promise<IBlogCategory | null> {
    return BlogCategoryModel.findOne({ slug: slug.toLowerCase() }).lean().exec() as unknown as Promise<IBlogCategory | null>;
  }

  static async createCategory(data: Partial<IBlogCategory>, session?: ClientSession): Promise<IBlogCategory> {
    const category = new BlogCategoryModel(data);
    const saved = await category.save({ session });
    return saved.toObject() as IBlogCategory;
  }

  static async updateCategory(
    id: string,
    data: Partial<IBlogCategory>,
    session?: ClientSession
  ): Promise<IBlogCategory | null> {
    return BlogCategoryModel.findByIdAndUpdate(id, data, { new: true, session })
      .lean()
      .exec() as unknown as Promise<IBlogCategory | null>;
  }

  static async deleteCategory(id: string, session?: ClientSession): Promise<IBlogCategory | null> {
    return BlogCategoryModel.findByIdAndDelete(id, { session })
      .lean()
      .exec() as unknown as Promise<IBlogCategory | null>;
  }

  static async syncPostsOnCategoryUpdate(
    categoryId: string,
    previousSlug: string,
    categoryName: string,
    categorySlug: string
  ): Promise<void> {
    await BlogPostModel.updateMany(
      { $or: [{ categoryId }, { categorySlug: previousSlug }] },
      { $set: { categoryName, categorySlug } }
    ).exec();
  }

  static async clearCategoryFromPosts(categoryId: string, categorySlug?: string): Promise<void> {
    const conditions: Record<string, any>[] = [{ categoryId }];
    if (categorySlug) {
      conditions.push({ categorySlug });
    }
    await BlogPostModel.updateMany(
      { $or: conditions },
      { $unset: { categoryId: 1, categoryName: 1, categorySlug: 1 } }
    ).exec();
  }

  static async updateCategoryArticleCount(slugOrId: string, count: number): Promise<void> {
    const filter = mongoose.Types.ObjectId.isValid(slugOrId)
      ? { $or: [{ _id: slugOrId }, { slug: slugOrId.toLowerCase() }] }
      : { slug: slugOrId.toLowerCase() };
    await BlogCategoryModel.updateOne(filter, { articleCount: count }).exec();
  }

  // ===================== COMMENTS =====================

  static async findApprovedCommentsByPostSlug(postSlug: string): Promise<IBlogComment[]> {
    return BlogCommentModel.find({
      postSlug: postSlug.toLowerCase(),
      status: "approved",
    })
      .select("-authorEmail")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean()
      .exec() as unknown as Promise<IBlogComment[]>;
  }

  static async createComment(data: Partial<IBlogComment>): Promise<IBlogComment> {
    const doc = new BlogCommentModel(data);
    const saved = await doc.save();
    return saved.toObject() as IBlogComment;
  }

  static async findCommentById(id: string): Promise<IBlogComment | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    return BlogCommentModel.findById(id).lean().exec() as unknown as Promise<IBlogComment | null>;
  }

  static async findAllCommentsAdmin(params: {
    page: number;
    limit: number;
    status?: string;
    search?: string;
  }): Promise<{
    items: IBlogComment[];
    totalCount: number;
    counts: { all: number; pending: number; approved: number; rejected: number };
  }> {
    const skip = (params.page - 1) * params.limit;
    const filter: FilterQuery<IBlogComment> = {};
    if (params.status && params.status !== "all") {
      filter.status = params.status;
    }
    if (params.search && params.search.trim()) {
      const escaped = params.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const rx = new RegExp(escaped, "i");
      filter.$or = [
        { authorName: rx },
        { authorEmail: rx },
        { comment: rx },
        { postSlug: rx },
      ];
    }

    const [items, totalCount, pendingCount, approvedCount, rejectedCount] = await Promise.all([
      BlogCommentModel.find(filter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(params.limit)
        .lean()
        .exec() as unknown as Promise<IBlogComment[]>,
      BlogCommentModel.countDocuments(filter).exec(),
      BlogCommentModel.countDocuments({ status: "pending" }).exec(),
      BlogCommentModel.countDocuments({ status: "approved" }).exec(),
      BlogCommentModel.countDocuments({ status: "rejected" }).exec(),
    ]);

    const postIds = Array.from(
      new Set(items.map((c) => c.postId).filter((id) => id && mongoose.Types.ObjectId.isValid(id)))
    );
    const postTitleById = new Map<string, string>();
    if (postIds.length > 0) {
      const posts = await BlogPostModel.find({ _id: { $in: postIds } })
        .select("_id title")
        .lean()
        .exec();
      for (const p of posts as any[]) {
        postTitleById.set(String(p._id), p.title);
      }
    }

    const enriched = items.map((item) => ({
      ...item,
      postTitle: postTitleById.get(String(item.postId)) || item.postSlug,
    }));

    return {
      items: enriched,
      totalCount,
      counts: {
        all: pendingCount + approvedCount + rejectedCount,
        pending: pendingCount,
        approved: approvedCount,
        rejected: rejectedCount,
      },
    };
  }

  static async updateCommentModeration(
    id: string,
    updateData: Partial<IBlogComment>
  ): Promise<IBlogComment | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    return BlogCommentModel.findByIdAndUpdate(id, updateData, { new: true })
      .lean()
      .exec() as unknown as Promise<IBlogComment | null>;
  }

  static async deleteCommentById(id: string): Promise<IBlogComment | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    return BlogCommentModel.findByIdAndDelete(id).lean().exec() as unknown as Promise<IBlogComment | null>;
  }

  static async updateCommentLikes(id: string, delta: 1 | -1): Promise<IBlogComment | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    const filter: any = { _id: id, status: "approved" };
    if (delta === -1) {
      filter.likes = { $gt: 0 };
    }
    return BlogCommentModel.findOneAndUpdate(
      filter,
      { $inc: { likes: delta } },
      { new: true }
    )
      .lean()
      .exec() as unknown as Promise<IBlogComment | null>;
  }

  // ===================== AUTHORS =====================

  static async findAllAuthors(includeInactive: boolean = false): Promise<IBlogAuthorProfile[]> {
    const filter = includeInactive ? {} : { isActive: true };
    return BlogAuthorModel.find(filter)
      .sort({ name: 1 })
      .lean()
      .exec() as unknown as Promise<IBlogAuthorProfile[]>;
  }

  static async findAuthorById(id: string): Promise<IBlogAuthorProfile | null> {
    if (mongoose.Types.ObjectId.isValid(id)) {
      const author = await BlogAuthorModel.findById(id).lean().exec();
      if (author) return author as unknown as IBlogAuthorProfile;
    }
    return BlogAuthorModel.findOne({ slug: id.toLowerCase() }).lean().exec() as unknown as Promise<IBlogAuthorProfile | null>;
  }

  static async findAuthorBySlug(slug: string, includeInactive: boolean = false): Promise<IBlogAuthorProfile | null> {
    const filter: Record<string, any> = { slug: slug.toLowerCase() };
    if (!includeInactive) {
      filter.isActive = true;
    }
    const author = await BlogAuthorModel.findOne(filter).lean().exec();
    if (author) return author as unknown as IBlogAuthorProfile;
    if (mongoose.Types.ObjectId.isValid(slug)) {
      const idFilter: Record<string, any> = { _id: slug };
      if (!includeInactive) idFilter.isActive = true;
      return BlogAuthorModel.findOne(idFilter).lean().exec() as unknown as Promise<IBlogAuthorProfile | null>;
    }
    return null;
  }

  static async createAuthor(data: Partial<IBlogAuthorProfile>): Promise<IBlogAuthorProfile> {
    const author = new BlogAuthorModel(data);
    const saved = await author.save();
    return saved.toObject() as unknown as IBlogAuthorProfile;
  }

  static async updateAuthor(id: string, data: Partial<IBlogAuthorProfile>): Promise<IBlogAuthorProfile | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    return BlogAuthorModel.findByIdAndUpdate(id, data, { new: true })
      .lean()
      .exec() as unknown as Promise<IBlogAuthorProfile | null>;
  }

  static async deleteAuthor(id: string): Promise<IBlogAuthorProfile | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    return BlogAuthorModel.findByIdAndDelete(id).lean().exec() as unknown as Promise<IBlogAuthorProfile | null>;
  }

  static async syncPostsForAuthor(authorId: string, authorSnapshot: IBlogAuthor): Promise<void> {
    if (!authorId) return;
    await BlogPostModel.updateMany(
      { authorId },
      { $set: { author: authorSnapshot } }
    ).exec();
  }

  static async clearAuthorIdFromPosts(authorId: string): Promise<void> {
    if (!authorId) return;
    await BlogPostModel.updateMany(
      { authorId },
      { $set: { authorId: "__detached__" } }
    ).exec();
  }

  static async syncSeededAuthorsFromPosts(): Promise<number> {
    const unlinkedFilter = {
      $or: [{ authorId: { $exists: false } }, { authorId: "" }, { authorId: null }],
    };
    const hasUnlinked = await BlogPostModel.exists(unlinkedFilter);
    if (!hasUnlinked) return 0;

    const groups = await BlogPostModel.aggregate([
      { $match: unlinkedFilter },
      {
        $project: {
          name: {
            $let: {
              vars: { trimmed: { $trim: { input: { $ifNull: ["$author.name", ""] } } } },
              in: { $cond: [{ $eq: ["$$trimmed", ""] }, "Store4Riders Team", "$$trimmed"] },
            },
          },
          jobTitle: { $ifNull: ["$author.jobTitle", ""] },
          avatar: { $ifNull: ["$author.avatar", ""] },
          bio: { $ifNull: ["$author.bio", ""] },
          sameAs: { $ifNull: ["$author.sameAs", []] },
        },
      },
      {
        $group: {
          _id: { $toLower: "$name" },
          name: { $first: "$name" },
          jobTitle: { $max: "$jobTitle" },
          avatar: { $max: "$avatar" },
          bio: { $max: "$bio" },
          sameAs: { $first: "$sameAs" },
          postIds: { $push: "$_id" },
        },
      },
    ]).exec();

    let syncedAuthors = 0;
    for (const group of groups) {
      const displayName = String(group?.name || "Store4Riders Team").trim() || "Store4Riders Team";
      const slug = slugify(displayName) || "store4riders-team";

      let authorDoc = (await BlogAuthorModel.findOne({ slug }).lean().exec()) as unknown as IBlogAuthorProfile | null;
      if (!authorDoc) {
        authorDoc = await this.createAuthor({
          name: displayName,
          slug,
          jobTitle: group.jobTitle || "Riding Gear Specialist",
          avatar: group.avatar || "",
          bio: group.bio || "",
          sameAs: Array.isArray(group.sameAs) ? group.sameAs.filter(Boolean) : [],
          isActive: true,
        });
        syncedAuthors++;
      }

      if (authorDoc?._id && Array.isArray(group.postIds) && group.postIds.length > 0) {
        await BlogPostModel.updateMany(
          { _id: { $in: group.postIds } },
          { $set: { authorId: String(authorDoc._id) } }
        ).exec();
      }
    }

    return syncedAuthors;
  }

  static async countPublishedPostsByAuthorIds(): Promise<Map<string, number>> {
    const rows = await BlogPostModel.aggregate([
      { $match: { status: "published", authorId: { $nin: [null, ""] } } },
      { $group: { _id: "$authorId", count: { $sum: 1 } } },
    ]).exec();
    const map = new Map<string, number>();
    for (const row of rows) {
      if (row?._id) {
        map.set(String(row._id), Number(row.count) || 0);
      }
    }
    return map;
  }
}
