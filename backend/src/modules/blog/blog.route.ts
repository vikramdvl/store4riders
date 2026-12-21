import { NextRequest, NextResponse } from "next/server";
import { BlogController } from "./blog.controller";
import { extractUserFromAuth } from "../../core/middlewares/auth";
import { checkPermission } from "../../core/middlewares/permission";
import { PermissionAction } from "../../core/config/permissions";
import { UserService } from "../user/user.service";
import { consumeRateLimit, resolveRateLimitKey } from "../../core/middlewares/rateLimiter";
import { RATE_LIMIT_CONFIG } from "../../core/config/rateLimit.config";

/**
 * @swagger
 * tags:
 *   name: Blog
 *   description: Blog posts and category management
 */

export async function blogRouter(req: NextRequest, routePath: string[]): Promise<NextResponse | null> {
  const method = req.method;
  const pathLen = routePath.length;

  // ========================================================
  // PUBLIC ROUTES
  // ========================================================

  // GET /api/v1/blog/page-seo -> public page SEO for /guides
  if (method === "GET" && pathLen === 1 && routePath[0] === "page-seo") {
    return await BlogController.getPageSeo(req);
  }

  /**
   * @swagger
   * /api/v1/blog/sitemap:
   *   get:
   *     summary: Get lightweight published blog post slugs and timestamps for sitemap generation
   *     tags: [Blog]
   *     responses:
   *       200:
   *         description: Blog sitemap entries fetched successfully
   */
  if (method === "GET" && pathLen === 1 && routePath[0] === "sitemap") {
    return await BlogController.getSitemap(req);
  }

  // GET /api/v1/blog/posts -> public list
  if (method === "GET" && pathLen === 1 && routePath[0] === "posts") {
    return await BlogController.getPublicPosts(req);
  }

  // GET /api/v1/blog/posts/:slug/related -> related posts
  if (method === "GET" && pathLen === 3 && routePath[0] === "posts" && routePath[2] === "related") {
    return await BlogController.getRelatedPosts(req, routePath[1]);
  }

  // GET /api/v1/blog/posts/:slug/related-products -> manual related products
  if (method === "GET" && pathLen === 3 && routePath[0] === "posts" && routePath[2] === "related-products") {
    return await BlogController.getRelatedProducts(req, routePath[1]);
  }

  // GET /api/v1/blog/posts/:slug/comments -> approved blog comments
  if (method === "GET" && pathLen === 3 && routePath[0] === "posts" && routePath[2] === "comments") {
    return await BlogController.getPostComments(req, routePath[1]);
  }

  // POST /api/v1/blog/posts/:slug/comments -> submit blog comment (rate-limited + anti-bot)
  if (method === "POST" && pathLen === 3 && routePath[0] === "posts" && routePath[2] === "comments") {
    await consumeRateLimit(RATE_LIMIT_CONFIG.REVIEW, resolveRateLimitKey(req, "blog-comment"));
    return await BlogController.addPostComment(req, routePath[1]);
  }

  // POST /api/v1/blog/comments/:id/like -> toggle like on approved blog comment
  if (method === "POST" && pathLen === 3 && routePath[0] === "comments" && routePath[2] === "like") {
    await consumeRateLimit(RATE_LIMIT_CONFIG.GENERAL_API_WRITE, resolveRateLimitKey(req, "blog-comment-like"));
    return await BlogController.likePostComment(req, routePath[1]);
  }

  // GET /api/v1/blog/posts/:slug -> single post
  if (method === "GET" && pathLen === 2 && routePath[0] === "posts") {
    return await BlogController.getPostBySlug(req, routePath[1]);
  }

  // GET /api/v1/blog/categories -> public category list
  if (method === "GET" && pathLen === 1 && routePath[0] === "categories") {
    return await BlogController.getPublicCategories(req);
  }

  // GET /api/v1/blog/categories/:slug -> single category
  if (method === "GET" && pathLen === 2 && routePath[0] === "categories") {
    return await BlogController.getCategoryBySlug(req, routePath[1]);
  }

  // GET /api/v1/blog/authors -> public author list
  if (method === "GET" && pathLen === 1 && routePath[0] === "authors") {
    return await BlogController.getPublicAuthors(req);
  }

  // GET /api/v1/blog/authors/:slug -> single public author
  if (method === "GET" && pathLen === 2 && routePath[0] === "authors") {
    return await BlogController.getAuthorBySlug(req, routePath[1]);
  }

  // PUT /api/v1/blog/page-seo -> admin update page SEO for /guides
  if (method === "PUT" && pathLen === 1 && routePath[0] === "page-seo") {
    const userId = extractUserFromAuth(req);
    await checkPermission(userId, PermissionAction.MANAGE_BLOGS, UserService.getRole);
    return await BlogController.updatePageSeo(req);
  }

  // ========================================================
  // ADMIN ROUTES (Protected by PermissionAction.MANAGE_BLOGS)
  // ========================================================
  if (pathLen >= 1 && routePath[0] === "admin") {
    const userId = extractUserFromAuth(req);
    await checkPermission(userId, PermissionAction.MANAGE_BLOGS, UserService.getRole);

    // POST /api/v1/blog/admin/seed
    if (method === "POST" && pathLen === 2 && routePath[1] === "seed") {
      return await BlogController.seedInitial(req);
    }

    // GET /api/v1/blog/admin/posts
    if (method === "GET" && pathLen === 2 && routePath[1] === "posts") {
      return await BlogController.adminGetPosts(req);
    }

    // POST /api/v1/blog/admin/posts
    if (method === "POST" && pathLen === 2 && routePath[1] === "posts") {
      return await BlogController.createPost(req);
    }

    // GET /api/v1/blog/admin/posts/:id
    if (method === "GET" && pathLen === 3 && routePath[1] === "posts") {
      return await BlogController.adminGetPostById(req, routePath[2]);
    }

    // PUT /api/v1/blog/admin/posts/:id
    if (method === "PUT" && pathLen === 3 && routePath[1] === "posts") {
      return await BlogController.updatePost(req, routePath[2]);
    }

    // DELETE /api/v1/blog/admin/posts/:id
    if (method === "DELETE" && pathLen === 3 && routePath[1] === "posts") {
      return await BlogController.deletePost(req, routePath[2]);
    }

    // GET /api/v1/blog/admin/categories
    if (method === "GET" && pathLen === 2 && routePath[1] === "categories") {
      return await BlogController.adminGetCategories(req);
    }

    // POST /api/v1/blog/admin/categories
    if (method === "POST" && pathLen === 2 && routePath[1] === "categories") {
      return await BlogController.createCategory(req);
    }

    // PUT /api/v1/blog/admin/categories/:id
    if (method === "PUT" && pathLen === 3 && routePath[1] === "categories") {
      return await BlogController.updateCategory(req, routePath[2]);
    }

    // DELETE /api/v1/blog/admin/categories/:id
    if (method === "DELETE" && pathLen === 3 && routePath[1] === "categories") {
      return await BlogController.deleteCategory(req, routePath[2]);
    }

    // GET /api/v1/blog/admin/comments
    if (method === "GET" && pathLen === 2 && routePath[1] === "comments") {
      return await BlogController.adminGetComments(req);
    }

    // PATCH /api/v1/blog/admin/comments/:id
    if (method === "PATCH" && pathLen === 3 && routePath[1] === "comments") {
      return await BlogController.adminModerateComment(req, routePath[2]);
    }

    // DELETE /api/v1/blog/admin/comments/:id
    if (method === "DELETE" && pathLen === 3 && routePath[1] === "comments") {
      return await BlogController.adminDeleteComment(req, routePath[2]);
    }

    // GET /api/v1/blog/admin/authors
    if (method === "GET" && pathLen === 2 && routePath[1] === "authors") {
      return await BlogController.adminGetAuthors(req);
    }

    // POST /api/v1/blog/admin/authors
    if (method === "POST" && pathLen === 2 && routePath[1] === "authors") {
      return await BlogController.createAuthor(req);
    }

    // PUT /api/v1/blog/admin/authors/:id
    if (method === "PUT" && pathLen === 3 && routePath[1] === "authors") {
      return await BlogController.updateAuthor(req, routePath[2]);
    }

    // DELETE /api/v1/blog/admin/authors/:id
    if (method === "DELETE" && pathLen === 3 && routePath[1] === "authors") {
      return await BlogController.deleteAuthor(req, routePath[2]);
    }
  }

  return null;
}
