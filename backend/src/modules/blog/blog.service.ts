import { BlogRepository } from "./blog.repository";
import {
  IBlogPost,
  IBlogCategory,
  IBlogComment,
  IBlogPostQuery,
  IBlogAuthor,
  IBlogAuthorProfile,
} from "@store4riders/shared-types";
import { NotFoundError, ConflictError, ValidationError } from "../../core/errors/AppError";
import { slugify, sanitizeAuthorBioHtml } from "@store4riders/shared-utils";
import { FilterQuery } from "mongoose";
import { getCache, setCache, clearBlogCaches } from "../../core/cache/redis";
import {
  collectBlogRevalidatePaths,
  triggerStorefrontRevalidation,
} from "../../core/utils/storefrontRevalidate";

const BLOG_LIST_TTL = 1800; // 30 minutes (invalidated instantly on admin blog writes)
const BLOG_DETAIL_TTL = 3600; // 1 hour (invalidated instantly on admin blog writes)
const BLOG_CATEGORIES_TTL = 3600; // 1 hour (invalidated instantly on admin category writes)

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractWordStats(htmlOrText: string): { wordCount: number; readingTimeMinutes: number } {
  if (!htmlOrText) return { wordCount: 0, readingTimeMinutes: 1 };
  // Strip HTML tags to get pure text content
  const cleanText = htmlOrText.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  const words = cleanText ? cleanText.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const readingTimeMinutes = Math.max(1, Math.ceil(wordCount / 200));
  return { wordCount, readingTimeMinutes };
}

function buildAuthorSnapshot(profile: IBlogAuthorProfile): IBlogAuthor {
  return {
    name: profile.name,
    url: `/guides/author/${profile.slug}`,
    jobTitle: profile.jobTitle || "",
    avatar: profile.avatar || "",
    bio: profile.bio ? sanitizeAuthorBioHtml(profile.bio) : "",
    sameAs: Array.isArray(profile.sameAs) ? profile.sameAs.filter(Boolean) : [],
  };
}

export class BlogService {
  // ===================== POSTS =====================

  static async getPosts(query: IBlogPostQuery = {}) {
    const page = query.page && query.page > 0 ? query.page : 1;
    const limit = query.limit && query.limit > 0 ? Math.min(query.limit, 100) : 10;
    const sortBy = query.sortBy || "publishedAt";
    const sortOrder = query.sortOrder || "desc";
    const isPublicQuery = query.status === "published";

    const cacheKey = isPublicQuery
      ? `blog_posts_v1_${page}_${limit}_${(query.categorySlug || "").toLowerCase()}_${query.categoryId || ""}_${(query.authorSlug || "").trim().toLowerCase()}_${(query.tag || "").trim().toLowerCase()}_${(query.search || "").trim().toLowerCase()}_${sortBy}_${sortOrder}`
      : "";

    if (cacheKey) {
      const cached = await getCache(cacheKey);
      if (cached) return cached;
    }

    const filter: FilterQuery<IBlogPost> = {};

    // Status filter
    if (query.status && query.status !== "all") {
      filter.status = query.status;
    }

    // Category filter
    if (query.categorySlug) {
      filter.categorySlug = query.categorySlug.toLowerCase();
    } else if (query.categoryId) {
      filter.categoryId = query.categoryId;
    }

    // Author filter (matches authorId, author.name slugified, or author.url ending with /<authorSlug>)
    if (query.authorSlug && query.authorSlug.trim()) {
      const cleanAuthorSlug = query.authorSlug.trim().toLowerCase();
      const tokens = cleanAuthorSlug.split(/[-_]+/).filter(Boolean);
      const authorUrlRegex = new RegExp(`/${escapeRegex(cleanAuthorSlug)}/?$`, "i");
      const authorOrConditions: FilterQuery<IBlogPost>[] = [
        { "author.url": authorUrlRegex },
      ];
      const matchedAuthor = await BlogRepository.findAuthorBySlug(cleanAuthorSlug, true);
      if (matchedAuthor?._id) {
        authorOrConditions.push({ authorId: String(matchedAuthor._id) });
      }
      if (tokens.length > 0) {
        const authorNameRegex = new RegExp(
          `^\\s*${tokens.map(escapeRegex).join("[\\s\\-_.,&]+")}\\s*$`,
          "i"
        );
        authorOrConditions.push({ "author.name": authorNameRegex });
      }
      if (cleanAuthorSlug === "store4riders-team") {
        authorOrConditions.push({ "author.name": { $in: [null, ""] } });
      }
      filter.$and = [...(filter.$and || []), { $or: authorOrConditions }];
    }

    // Tag filter (case-insensitive exact match)
    if (query.tag && query.tag.trim()) {
      filter.tags = new RegExp(`^${escapeRegex(query.tag.trim())}$`, "i");
    }

    // Search query
    if (query.search && query.search.trim()) {
      const searchRegex = new RegExp(escapeRegex(query.search.trim()), "i");
      filter.$or = [
        { title: searchRegex },
        { excerpt: searchRegex },
        { tags: searchRegex },
      ];
    }

    const { items, totalCount } = await BlogRepository.findPosts(
      filter,
      page,
      limit,
      sortBy,
      sortOrder
    );

    const result = {
      items,
      totalCount,
      page,
      limit,
      totalPages: Math.ceil(totalCount / limit) || 1,
    };

    if (cacheKey) {
      // Memory cache updates synchronously; remote Redis write stays non-blocking
      void setCache(cacheKey, result, BLOG_LIST_TTL).catch(() => {});
    }

    return result;
  }

  /**
   * Returns lightweight, Redis-cached published blog post slugs and timestamps for sitemap.xml.
   */
  static async getSitemapEntries(): Promise<
    Array<{ slug: string; updatedAt?: Date | string; publishedAt?: Date | string }>
  > {
    const cacheKey = "blog_sitemap_entries";
    const cached = await getCache<
      Array<{ slug: string; updatedAt?: Date | string; publishedAt?: Date | string }>
    >(cacheKey);
    if (cached) {
      return cached;
    }

    const entries = await BlogRepository.findSitemapEntries();
    await setCache(cacheKey, entries, BLOG_DETAIL_TTL);
    return entries;
  }

  static async getPostBySlug(slug: string, incrementView: boolean = true): Promise<IBlogPost> {
    if (!slug) throw new ValidationError("Blog slug is required");

    const cacheKey = `blog_post_v1_${slug.toLowerCase()}`;
    let post = (await getCache(cacheKey)) as IBlogPost | null;

    if (!post) {
      post = await BlogRepository.findPostBySlug(slug);
      if (!post) {
        throw new NotFoundError("Blog post not found");
      }
      if (post.status === "published") {
        void setCache(cacheKey, post, BLOG_DETAIL_TTL).catch(() => {});
      }
    }

    if (incrementView && post._id) {
      // Non-blocking view increment so remote DB write never stalls article rendering
      BlogRepository.incrementViews(post._id.toString()).catch(() => {});
    }

    return post;
  }

  static async getPostById(id: string): Promise<IBlogPost> {
    if (!id) throw new ValidationError("Blog post ID is required");

    const post = await BlogRepository.findPostById(id);
    if (!post) {
      throw new NotFoundError("Blog post not found");
    }
    return post;
  }

  static async getRelatedPosts(slug: string, limit: number = 4): Promise<IBlogPost[]> {
    if (!slug) return [];
    const cacheKey = `blog_related_v1_${slug.toLowerCase()}_${limit}`;
    const cached = await getCache(cacheKey);
    if (cached) return cached;

    const postCacheKey = `blog_post_v1_${slug.toLowerCase()}`;
    const post =
      ((await getCache(postCacheKey)) as Pick<IBlogPost, "slug" | "categorySlug" | "tags" | "relatedPostIds"> | null) ||
      (await BlogRepository.findPostBySlug(slug, "slug categorySlug tags relatedPostIds"));
    if (!post) {
      return [];
    }

    const related = await BlogRepository.findRelatedPosts(
      post.slug,
      post.categorySlug,
      post.tags,
      limit,
      post.relatedPostIds
    );
    void setCache(cacheKey, related, BLOG_LIST_TTL).catch(() => {});
    return related;
  }

  static async getRelatedProducts(slug: string): Promise<any[]> {
    if (!slug) return [];
    const cacheKey = `blog_related_products_v1_${slug.toLowerCase()}`;
    const cached = await getCache(cacheKey);
    if (cached) return cached;

    const postCacheKey = `blog_post_v1_${slug.toLowerCase()}`;
    const post =
      ((await getCache(postCacheKey)) as Pick<IBlogPost, "relatedProductSkus"> | null) ||
      (await BlogRepository.findPostBySlug(slug, "relatedProductSkus"));
    const skus = Array.isArray(post?.relatedProductSkus) ? post.relatedProductSkus : [];
    if (skus.length === 0) return [];

    const products = await BlogRepository.findRelatedProductsBySkus(skus);
    void setCache(cacheKey, products, BLOG_LIST_TTL).catch(() => {});
    return products;
  }

  static async createPost(data: Partial<IBlogPost>): Promise<IBlogPost> {
    if (!data.title) throw new ValidationError("Post title is required");
    if (!data.content) throw new ValidationError("Post content is required");

    const slug = data.slug ? slugify(data.slug) : slugify(data.title);
    const existing = await BlogRepository.findPostBySlug(slug);
    if (existing) {
      throw new ConflictError(`Blog post with slug "${slug}" already exists`);
    }

    const { wordCount, readingTimeMinutes } = extractWordStats(data.content);

    // If categoryId is provided, fill categoryName & categorySlug
    let categoryName = data.categoryName || "";
    let categorySlug = data.categorySlug || "";
    if (data.categoryId) {
      const category = await BlogRepository.findCategoryById(data.categoryId);
      if (category) {
        categoryName = category.name;
        categorySlug = category.slug;
      }
    }

    // If authorId is provided, sync author snapshot from central BlogAuthor
    let authorId = data.authorId || "";
    let author = data.author;
    if (authorId) {
      const authorProfile = await BlogRepository.findAuthorById(authorId);
      if (authorProfile) {
        authorId = String(authorProfile._id || authorId);
        author = buildAuthorSnapshot(authorProfile);
      }
    } else if (author && author.bio !== undefined) {
      author = {
        ...author,
        bio: author.bio ? sanitizeAuthorBioHtml(author.bio) : "",
      };
    }

    const postData: Partial<IBlogPost> = {
      ...data,
      slug,
      categoryName,
      categorySlug,
      authorId,
      author,
      wordCount,
      readingTimeMinutes,
      status: data.status || "published",
      publishedAt: data.status === "published" ? data.publishedAt || new Date() : undefined,
      guideAlertSentAt: data.status === "published" || !data.status ? new Date() : undefined,
    };

    const created = await BlogRepository.createPost(postData);

    // Update category article count
    if (categorySlug) {
      const count = await BlogRepository.countPostsByCategory(categorySlug);
      await BlogRepository.updateCategoryArticleCount(categorySlug, count);
    }

    if ((created.status || "published") === "published") {
      void import("../newsletter/newsletter.service")
        .then(({ NewsletterService }) => NewsletterService.sendNewGuideAlert(created))
        .catch(() => {});
    }

    await clearBlogCaches();
    if ((created.status || "published") === "published") {
      triggerStorefrontRevalidation(
        collectBlogRevalidatePaths({
          slug: created.slug,
          categorySlug: created.categorySlug,
        })
      );
    }
    return created;
  }

  static async updatePost(id: string, data: Partial<IBlogPost>): Promise<IBlogPost> {
    if (!id) throw new ValidationError("Post ID is required");

    const existing = await BlogRepository.findPostById(id);
    if (!existing) {
      throw new NotFoundError("Blog post not found");
    }

    let slug = existing.slug;
    if (data.slug && data.slug !== existing.slug) {
      slug = slugify(data.slug);
      const conflict = await BlogRepository.findPostBySlug(slug);
      if (conflict && conflict._id?.toString() !== existing._id?.toString()) {
        throw new ConflictError(`Blog post with slug "${slug}" already exists`);
      }
    }

    let { wordCount, readingTimeMinutes } = {
      wordCount: existing.wordCount || 0,
      readingTimeMinutes: existing.readingTimeMinutes || 1,
    };

    if (data.content && data.content !== existing.content) {
      const stats = extractWordStats(data.content);
      wordCount = stats.wordCount;
      readingTimeMinutes = stats.readingTimeMinutes;
    }

    let categoryName = data.categoryName !== undefined ? data.categoryName : existing.categoryName;
    let categorySlug = data.categorySlug !== undefined ? data.categorySlug : existing.categorySlug;

    if (data.categoryId && data.categoryId !== existing.categoryId) {
      const category = await BlogRepository.findCategoryById(data.categoryId);
      if (category) {
        categoryName = category.name;
        categorySlug = category.slug;
      }
    }

    let authorId = data.authorId !== undefined ? data.authorId : existing.authorId;
    let author = data.author !== undefined ? data.author : existing.author;
    if (data.authorId) {
      const authorProfile = await BlogRepository.findAuthorById(data.authorId);
      if (authorProfile) {
        authorId = String(authorProfile._id || data.authorId);
        author = buildAuthorSnapshot(authorProfile);
      }
    } else if (data.author && data.author.bio !== undefined) {
      author = {
        ...(author || { name: "Store4Riders Team" }),
        ...data.author,
        bio: data.author.bio ? sanitizeAuthorBioHtml(data.author.bio) : "",
      };
    }

    // Published date management
    let publishedAt = data.publishedAt !== undefined ? data.publishedAt : existing.publishedAt;
    if (data.status === "published" && !existing.publishedAt && !publishedAt) {
      publishedAt = new Date();
    }

    const shouldSendGuideAlert =
      data.status === "published" && !existing.guideAlertSentAt;

    const updatePayload: Partial<IBlogPost> = {
      ...data,
      slug,
      categoryName,
      categorySlug,
      authorId,
      author,
      wordCount,
      readingTimeMinutes,
      publishedAt,
      ...(shouldSendGuideAlert ? { guideAlertSentAt: new Date() } : {}),
    };

    const updated = await BlogRepository.updatePost(existing._id?.toString() || id, updatePayload);
    if (!updated) {
      throw new NotFoundError("Failed to update blog post");
    }

    if (shouldSendGuideAlert) {
      void import("../newsletter/newsletter.service")
        .then(({ NewsletterService }) => NewsletterService.sendNewGuideAlert(updated))
        .catch(() => {});
    }

    // Recalculate category counts if category or publish status changed
    if (categorySlug !== existing.categorySlug) {
      if (categorySlug) {
        const newCount = await BlogRepository.countPostsByCategory(categorySlug);
        await BlogRepository.updateCategoryArticleCount(categorySlug, newCount);
      }
      if (existing.categorySlug) {
        const oldCount = await BlogRepository.countPostsByCategory(existing.categorySlug);
        await BlogRepository.updateCategoryArticleCount(existing.categorySlug, oldCount);
      }
    } else if (data.status && data.status !== existing.status && categorySlug) {
      const count = await BlogRepository.countPostsByCategory(categorySlug);
      await BlogRepository.updateCategoryArticleCount(categorySlug, count);
    }

    await clearBlogCaches();
    if (existing.status === "published" || updated.status === "published") {
      triggerStorefrontRevalidation([
        ...collectBlogRevalidatePaths({
          slug: existing.slug,
          categorySlug: existing.categorySlug,
        }),
        ...collectBlogRevalidatePaths({
          slug: updated.slug,
          categorySlug: updated.categorySlug,
        }),
      ]);
    }
    if (existing.slug && updated.slug && existing.slug !== updated.slug) {
      const { UrlRedirectService } = await import("../url-redirect/url-redirect.service");
      await UrlRedirectService.recordSlugChange(
        `/guides/post/${existing.slug}`,
        `/guides/post/${updated.slug}`,
        "auto_blog",
        `Guide "${updated.title}" slug updated`
      );
      await UrlRedirectService.recordSlugChange(
        `/guides/${existing.slug}`,
        `/guides/${updated.slug}`,
        "auto_blog",
        `Guide "${updated.title}" slug updated`
      );
    }
    return updated;
  }

  static async deletePost(id: string): Promise<IBlogPost> {
    if (!id) throw new ValidationError("Post ID is required");

    const deleted = await BlogRepository.deletePost(id);
    if (!deleted) {
      throw new NotFoundError("Blog post not found");
    }

    if (deleted.categorySlug) {
      const count = await BlogRepository.countPostsByCategory(deleted.categorySlug);
      await BlogRepository.updateCategoryArticleCount(deleted.categorySlug, count);
    }

    await clearBlogCaches();
    if (deleted.status !== "draft") {
      triggerStorefrontRevalidation(
        collectBlogRevalidatePaths({
          slug: deleted.slug,
          categorySlug: deleted.categorySlug,
        })
      );
    }
    return deleted;
  }

  // ===================== CATEGORIES =====================

  static async getAllCategories(includeInactive: boolean = false): Promise<IBlogCategory[]> {
    if (!includeInactive) {
      const cacheKey = "blog_categories_public_v1";
      const cached = await getCache(cacheKey);
      if (cached) return cached;
      const categories = await BlogRepository.findAllCategories(false);
      await setCache(cacheKey, categories, BLOG_CATEGORIES_TTL);
      return categories;
    }
    return await BlogRepository.findAllCategories(includeInactive);
  }

  static async getCategoryById(id: string): Promise<IBlogCategory> {
    if (!id) throw new ValidationError("Category ID is required");
    const category = await BlogRepository.findCategoryById(id);
    if (!category) {
      throw new NotFoundError("Blog category not found");
    }
    return category;
  }

  static async getCategoryBySlug(slug: string): Promise<IBlogCategory> {
    if (!slug) throw new ValidationError("Category slug is required");
    const cacheKey = `blog_category_v1_${slug.toLowerCase()}`;
    const cached = await getCache(cacheKey);
    if (cached) return cached;

    const category = await BlogRepository.findCategoryBySlug(slug);
    if (!category) {
      throw new NotFoundError("Blog category not found");
    }
    if (category.isActive !== false) {
      await setCache(cacheKey, category, BLOG_CATEGORIES_TTL);
    }
    return category;
  }

  static async createCategory(data: Partial<IBlogCategory>): Promise<IBlogCategory> {
    if (!data.name) throw new ValidationError("Category name is required");

    const slug = data.slug ? slugify(data.slug) : slugify(data.name);
    const existing = await BlogRepository.findCategoryBySlug(slug);
    if (existing) {
      throw new ConflictError(`Blog category with slug "${slug}" already exists`);
    }

    const created = await BlogRepository.createCategory({
      ...data,
      slug,
      articleCount: 0,
    });
    await clearBlogCaches();
    triggerStorefrontRevalidation(
      collectBlogRevalidatePaths({ categorySlug: created.slug })
    );
    return created;
  }

  static async updateCategory(id: string, data: Partial<IBlogCategory>): Promise<IBlogCategory> {
    if (!id) throw new ValidationError("Category ID is required");

    const existing = await BlogRepository.findCategoryById(id);
    if (!existing) {
      throw new NotFoundError("Blog category not found");
    }

    let slug = existing.slug;
    if (data.slug && data.slug !== existing.slug) {
      slug = slugify(data.slug);
      const conflict = await BlogRepository.findCategoryBySlug(slug);
      if (conflict && conflict._id?.toString() !== id) {
        throw new ConflictError(`Blog category with slug "${slug}" already exists`);
      }
    }

    const updated = await BlogRepository.updateCategory(id, { ...data, slug });
    if (!updated) {
      throw new NotFoundError("Failed to update blog category");
    }
    if (updated.name !== existing.name || updated.slug !== existing.slug) {
      await BlogRepository.syncPostsOnCategoryUpdate(
        String(updated._id || id),
        existing.slug,
        updated.name,
        updated.slug
      );
    }
    await clearBlogCaches();
    triggerStorefrontRevalidation([
      ...collectBlogRevalidatePaths({ categorySlug: existing.slug }),
      ...collectBlogRevalidatePaths({ categorySlug: updated.slug }),
    ]);
    if (existing.slug && updated.slug && existing.slug !== updated.slug) {
      const { UrlRedirectService } = await import("../url-redirect/url-redirect.service");
      await UrlRedirectService.recordSlugChange(
        `/guides/category/${existing.slug}`,
        `/guides/category/${updated.slug}`,
        "auto_blog",
        `Guide category "${updated.name}" slug updated`
      );
    }
    return updated;
  }

  static async deleteCategory(id: string): Promise<IBlogCategory> {
    if (!id) throw new ValidationError("Category ID is required");
    const deleted = await BlogRepository.deleteCategory(id);
    if (!deleted) {
      throw new NotFoundError("Blog category not found");
    }
    await BlogRepository.clearCategoryFromPosts(String(deleted._id || id), deleted.slug);
    await clearBlogCaches();
    triggerStorefrontRevalidation(
      collectBlogRevalidatePaths({ categorySlug: deleted.slug })
    );
    return deleted;
  }

  // ===================== SEED / MIGRATION =====================

  static async seedFromGuides(categories: any[], posts: any[]): Promise<{ categoriesSeeded: number; postsSeeded: number }> {
    let categoriesSeeded = 0;
    let postsSeeded = 0;

    for (const cat of categories) {
      const slug = cat.slug || slugify(cat.name);
      const exists = await BlogRepository.findCategoryBySlug(slug);
      if (!exists) {
        await BlogRepository.createCategory({
          name: cat.name,
          slug,
          description: cat.description || "",
          articleCount: cat.articleCount || 0,
          isActive: true,
        });
        categoriesSeeded++;
      }
    }

    for (const p of posts) {
      const slug = p.slug || slugify(p.title);
      const exists = await BlogRepository.findPostBySlug(slug);
      if (!exists) {
        const stats = extractWordStats(p.content || "");
        await BlogRepository.createPost({
          title: p.title,
          slug,
          content: p.content,
          excerpt: p.description || "",
          featuredImage: p.featuredImage || "",
          categorySlug: p.categorySlug,
          categoryName: p.categoryName,
          tags: p.tags || [],
          author: p.author || { name: "Store4Riders Team" },
          status: "published",
          publishedAt: p.publishedDate ? new Date(p.publishedDate) : new Date(),
          wordCount: p.wordCount || stats.wordCount,
          readingTimeMinutes: p.readingTimeMinutes || stats.readingTimeMinutes,
          views: 0,
        });
        postsSeeded++;
      }
    }

    if (categoriesSeeded > 0 || postsSeeded > 0) {
      await clearBlogCaches();
      triggerStorefrontRevalidation(["/guides", "/sitemap.xml"]);
    }

    return { categoriesSeeded, postsSeeded };
  }

  // ===================== COMMENTS =====================

  static async getPostComments(slug: string): Promise<IBlogComment[]> {
    if (!slug) throw new ValidationError("Blog slug is required");
    const cacheKey = `blog_comments_v1_${slug.toLowerCase()}`;
    const cached = await getCache(cacheKey);
    if (cached) return cached;

    const comments = await BlogRepository.findApprovedCommentsByPostSlug(slug);
    void setCache(cacheKey, comments, BLOG_LIST_TTL).catch(() => {});
    return comments;
  }

  static async addPostComment(
    slug: string,
    data: {
      authorName: string;
      authorEmail: string;
      comment: string;
      website?: string;
      formLoadedAt?: number;
    }
  ): Promise<IBlogComment> {
    if (!slug) throw new ValidationError("Blog slug is required");
    if (data.website && data.website.trim().length > 0) {
      throw new ValidationError("Suspicious activity detected. Please try again.");
    }
    if (typeof data.formLoadedAt === "number" && data.formLoadedAt > 0 && Date.now() - data.formLoadedAt < 1500) {
      throw new ValidationError("Please wait a moment before submitting your comment.");
    }

    const cleanName = data.authorName.replace(/<[^>]*>/g, "").trim();
    const cleanComment = data.comment.replace(/<[^>]*>/g, "").trim();
    if (cleanName.length < 2) {
      throw new ValidationError("Name must be at least 2 characters");
    }
    if (cleanComment.length < 5) {
      throw new ValidationError("Comment must have at least 5 characters");
    }
    if (/(?:https?:\/\/|www\.)\S+/i.test(cleanComment)) {
      throw new ValidationError("Links are not allowed in comments.");
    }

    const cleanEmail = (data.authorEmail || "").trim().toLowerCase();
    if (!cleanEmail) {
      throw new ValidationError("Email is required");
    }

    const post = await BlogRepository.findPostBySlug(slug, "_id slug status");
    if (!post || post.status !== "published") {
      throw new NotFoundError("Blog post not found");
    }

    const created = await BlogRepository.createComment({
      postId: String(post._id),
      postSlug: post.slug.toLowerCase(),
      authorName: cleanName,
      authorEmail: cleanEmail,
      comment: cleanComment,
      likes: 0,
      status: "approved",
    });

    await clearBlogCaches();
    return created;
  }

  static async toggleCommentLike(id: string, action: "like" | "unlike" = "like"): Promise<IBlogComment> {
    const existing = await BlogRepository.findCommentById(id);
    if (!existing || existing.status !== "approved") {
      throw new NotFoundError("Blog comment not found");
    }
    if (action === "unlike" && (existing.likes || 0) <= 0) {
      return existing;
    }
    const updated = await BlogRepository.updateCommentLikes(id, action === "unlike" ? -1 : 1);
    if (!updated) throw new NotFoundError("Blog comment not found");

    await clearBlogCaches();
    return updated;
  }

  static async listAdminComments(query: {
    page: number;
    limit: number;
    status?: string;
    search?: string;
  }) {
    const { items, totalCount, counts } = await BlogRepository.findAllCommentsAdmin(query);
    return {
      items,
      totalCount,
      page: query.page,
      limit: query.limit,
      totalPages: Math.ceil(totalCount / query.limit) || 1,
      counts,
    };
  }

  static async moderateComment(
    id: string,
    data: { status?: "pending" | "approved" | "rejected"; adminReply?: string }
  ): Promise<IBlogComment> {
    const existing = await BlogRepository.findCommentById(id);
    if (!existing) throw new NotFoundError("Blog comment not found");

    const updateData: Partial<IBlogComment> = {};
    if (data.status !== undefined) updateData.status = data.status;
    if (data.adminReply !== undefined) {
      updateData.adminReply = data.adminReply.trim();
      updateData.repliedAt = data.adminReply.trim() ? new Date() : undefined;
    }

    const updated = await BlogRepository.updateCommentModeration(id, updateData);
    if (!updated) throw new NotFoundError("Blog comment not found");

    await clearBlogCaches();
    return updated;
  }

  static async deleteComment(id: string): Promise<void> {
    const existing = await BlogRepository.findCommentById(id);
    if (!existing) throw new NotFoundError("Blog comment not found");

    await BlogRepository.deleteCommentById(id);
    await clearBlogCaches();
  }

  // ===================== AUTHORS =====================

  static async getAllAuthors(includeInactive: boolean = false): Promise<IBlogAuthorProfile[]> {
    await BlogRepository.syncSeededAuthorsFromPosts();
    const [authors, counts] = await Promise.all([
      BlogRepository.findAllAuthors(includeInactive),
      BlogRepository.countPublishedPostsByAuthorIds(),
    ]);
    return authors.map((a) => ({
      ...a,
      articleCount: counts.get(String(a._id)) || 0,
    }));
  }

  static async getAuthorBySlug(slug: string, includeInactive: boolean = false): Promise<IBlogAuthorProfile> {
    if (!slug) throw new ValidationError("Author slug is required");
    const author = await BlogRepository.findAuthorBySlug(slug, includeInactive);
    if (!author) {
      throw new NotFoundError("Blog author not found");
    }
    return author;
  }

  static async createAuthor(data: Partial<IBlogAuthorProfile>): Promise<IBlogAuthorProfile> {
    if (!data.name) throw new ValidationError("Author name is required");
    const slug = data.slug ? slugify(data.slug) : slugify(data.name);
    const existing = await BlogRepository.findAuthorBySlug(slug, true);
    if (existing) {
      throw new ConflictError(`Author with slug "${slug}" already exists`);
    }

    const created = await BlogRepository.createAuthor({
      ...data,
      slug,
      bio: data.bio ? sanitizeAuthorBioHtml(data.bio) : "",
      sameAs: Array.isArray(data.sameAs) ? data.sameAs.filter(Boolean) : [],
    });

    await clearBlogCaches();
    return created;
  }

  static async updateAuthor(id: string, data: Partial<IBlogAuthorProfile>): Promise<IBlogAuthorProfile> {
    if (!id) throw new ValidationError("Author ID is required");
    const existing = await BlogRepository.findAuthorById(id);
    if (!existing) {
      throw new NotFoundError("Blog author not found");
    }

    let slug = existing.slug;
    if (data.slug && data.slug !== existing.slug) {
      slug = slugify(data.slug);
      const conflict = await BlogRepository.findAuthorBySlug(slug, true);
      if (conflict && conflict._id?.toString() !== existing._id?.toString()) {
        throw new ConflictError(`Author with slug "${slug}" already exists`);
      }
    } else if (data.name && !data.slug && data.name !== existing.name) {
      // Keep existing slug unless explicitly changed so existing author URLs do not break
      slug = existing.slug;
    }

    const updated = await BlogRepository.updateAuthor(existing._id?.toString() || id, {
      ...data,
      slug,
      ...(data.bio !== undefined ? { bio: sanitizeAuthorBioHtml(data.bio) } : {}),
      ...(data.sameAs !== undefined
        ? { sameAs: Array.isArray(data.sameAs) ? data.sameAs.filter(Boolean) : [] }
        : {}),
    });
    if (!updated) {
      throw new NotFoundError("Failed to update blog author");
    }

    // Sync updated author profile across all linked blog posts
    await BlogRepository.syncPostsForAuthor(
      String(updated._id || id),
      buildAuthorSnapshot(updated)
    );
    await clearBlogCaches();
    return updated;
  }

  static async deleteAuthor(id: string): Promise<IBlogAuthorProfile> {
    if (!id) throw new ValidationError("Author ID is required");
    const deleted = await BlogRepository.deleteAuthor(id);
    if (!deleted) {
      throw new NotFoundError("Blog author not found");
    }

    await BlogRepository.clearAuthorIdFromPosts(String(deleted._id || id));
    await clearBlogCaches();
    return deleted;
  }
}
