import mongoose, { Schema } from "mongoose";
import { IBlogPost, IBlogCategory, IBlogComment, IBlogAuthorProfile } from "@store4riders/shared-types";

const blogAuthorSchema = new Schema<IBlogAuthorProfile>(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true, index: true },
    jobTitle: { type: String, default: "Riding Gear Specialist", trim: true },
    avatar: { type: String, default: "", trim: true },
    bio: { type: String, default: "", trim: true },
    sameAs: { type: [String], default: [] },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

blogAuthorSchema.index({ isActive: 1, name: 1 });

const blogCategorySchema = new Schema<IBlogCategory>(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true, index: true },
    description: { type: String, default: "" },
    articleCount: { type: Number, default: 0 },
    order: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true, index: true },
    metaTitle: { type: String, default: "" },
    metaDescription: { type: String, default: "" },
    metaKeywords: { type: String, default: "" },
  },
  { timestamps: true }
);

const blogPostSchema = new Schema<IBlogPost>(
  {
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, trim: true, lowercase: true, index: true },
    content: { type: String, required: true },
    excerpt: { type: String, default: "" },
    featuredImage: { type: String, default: "" },
    videoUrl: { type: String, default: "" },
    categoryId: { type: String, ref: "BlogCategory", default: "" },
    categoryName: { type: String, default: "" },
    categorySlug: { type: String, default: "", index: true },
    tags: { type: [String], default: [], index: true },
    authorId: { type: String, ref: "BlogAuthor", default: "", index: true },
    author: {
      name: { type: String, default: "Store4Riders Team" },
      url: { type: String, default: "" },
      jobTitle: { type: String, default: "" },
      avatar: { type: String, default: "" },
      bio: { type: String, default: "" },
      sameAs: { type: [String], default: [] },
    },
    status: {
      type: String,
      enum: ["draft", "published"],
      default: "published",
      index: true,
    },
    publishedAt: { type: Date, default: Date.now, index: true },
    guideAlertSentAt: { type: Date },
    readingTimeMinutes: { type: Number, default: 1 },
    wordCount: { type: Number, default: 0 },
    views: { type: Number, default: 0 },
    relatedPostIds: { type: [String], default: [] },
    relatedProductSkus: { type: [String], default: [] },
    metaTitle: { type: String, default: "" },
    metaDescription: { type: String, default: "" },
    metaKeywords: { type: String, default: "" },
  },
  { timestamps: true }
);

// Full text search index & compound query indexes
blogCategorySchema.index({ isActive: 1, order: 1, name: 1 });
blogPostSchema.index({ status: 1, publishedAt: -1 });
blogPostSchema.index({ status: 1, categorySlug: 1, publishedAt: -1 });
blogPostSchema.index({ status: 1, tags: 1, publishedAt: -1 });
blogPostSchema.index({ title: "text", excerpt: "text", tags: "text" });

const blogCommentSchema = new Schema<IBlogComment>(
  {
    postId: { type: String, required: true, index: true },
    postSlug: { type: String, required: true, lowercase: true, trim: true, index: true },
    authorName: { type: String, required: true, trim: true },
    authorEmail: { type: String, trim: true, default: "" },
    comment: { type: String, required: true, trim: true },
    likes: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: ["pending", "approved", "rejected"],
      default: "pending",
      index: true,
    },
    adminReply: { type: String, trim: true, default: "" },
    repliedAt: { type: Date },
  },
  { timestamps: true }
);

blogCommentSchema.index({ postSlug: 1, status: 1, createdAt: -1 });

export const BlogCategoryModel =
  mongoose.models.BlogCategory || mongoose.model<IBlogCategory>("BlogCategory", blogCategorySchema);

export const BlogAuthorModel =
  mongoose.models.BlogAuthor || mongoose.model<IBlogAuthorProfile>("BlogAuthor", blogAuthorSchema);

if (
  mongoose.models.BlogPost &&
  (!mongoose.models.BlogPost.schema.path("relatedPostIds") ||
    !mongoose.models.BlogPost.schema.path("relatedProductSkus") ||
    !mongoose.models.BlogPost.schema.path("authorId"))
) {
  delete (mongoose.models as any).BlogPost;
}

export const BlogPostModel =
  mongoose.models.BlogPost || mongoose.model<IBlogPost>("BlogPost", blogPostSchema);

export const BlogCommentModel =
  mongoose.models.BlogComment || mongoose.model<IBlogComment>("BlogComment", blogCommentSchema);
