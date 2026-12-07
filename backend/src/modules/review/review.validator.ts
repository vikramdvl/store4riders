import { NextRequest } from "next/server";
import {
  createReviewSchema,
  storeReviewsQuerySchema,
  moderateReviewSchema,
  adminReviewsQuerySchema,
} from "@store4riders/shared-validation";
import { extractUserFromAuth } from "../../core/middlewares/auth";
import { ValidationError } from "../../core/errors/AppError";
import { randomUUID } from "crypto";

/**
 * @class ReviewValidator
 * @description Extracts and strictly validates incoming payloads and queries for reviews.
 */
export class ReviewValidator {
  static validateStoreReviewsQuery(req: NextRequest) {
    const searchParams = req.nextUrl.searchParams;
    const rawLimit = searchParams.get("limit") || undefined;
    const rawExclude = searchParams.get("exclude") || "";
    const excludeIds = rawExclude
      .split(",")
      .map((s) => s.replace(/[\0\$\{\}\[\]\<\>\\]/g, "").trim())
      .filter(Boolean);

    const parsed = storeReviewsQuerySchema.safeParse({
      limit: rawLimit,
      random: searchParams.get("random") === "true",
      excludeIds,
    });

    if (!parsed.success) {
      throw new ValidationError(parsed.error.errors[0]?.message || "Invalid store reviews query");
    }

    return parsed.data;
  }

  static validateAdminQuery(req: NextRequest) {
    const searchParams = req.nextUrl.searchParams;
    const parsed = adminReviewsQuerySchema.safeParse({
      page: searchParams.get("page") || undefined,
      limit: searchParams.get("limit") || undefined,
      status: searchParams.get("status") || undefined,
      search: searchParams.get("search") || undefined,
      rating: searchParams.get("rating") || undefined,
    });

    if (!parsed.success) {
      throw new ValidationError(parsed.error.errors[0]?.message || "Invalid review filter query");
    }

    return parsed.data;
  }

  static async validateModeration(req: NextRequest) {
    const body = await req.json();
    const parsed = moderateReviewSchema.safeParse(body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.errors[0]?.message || "Invalid moderation payload");
    }
    return parsed.data;
  }

  static async validateCreate(req: NextRequest) {
    const body = await req.json();
    const data = createReviewSchema.parse(body);

    if (data.website && data.website.trim().length > 0) {
      throw new ValidationError("Automated bot submission detected.");
    }

    let userId: string | null = null;
    let userName = data.userName?.trim();
    let city = data.city?.trim();

    try {
      userId = extractUserFromAuth(req);
    } catch {
      // User is not authenticated via cookie/bearer token
    }

    if (userId) {
      if (!userName || !city) {
        const { UserModel } = await import("../user/user.model");
        const user = await UserModel.findById(userId).select("firstName lastName email addresses").lean().exec() as any;
        if (user) {
          if (!userName) {
            userName = `${user.firstName || ""} ${user.lastName || ""}`.trim() || user.email?.split("@")[0] || "Verified Customer";
          }
          if (!city && user.addresses?.[0]?.city) {
            city = user.addresses[0].city;
          }
          if (!data.userEmail && user.email) {
            data.userEmail = user.email;
          }
        }
      }
    } else {
      if (!userName) {
        throw new ValidationError("Please provide your Name to leave a review.");
      }
      
      if (data.userEmail && data.userEmail.trim()) {
        userId = `guest:${data.userEmail.toLowerCase().trim()}`;
      } else {
        userId = `guest:${randomUUID()}`;
      }
    }

    if (!city || city.trim().length < 2) {
      throw new ValidationError("Please provide your City.");
    }

    const isVerified = Boolean(userId && !userId.startsWith("guest:"));

    return { 
      userId, 
      data: {
        ...data,
        userName: userName || (isVerified ? "Verified Rider" : "Rider"),
        city: city.trim(),
        isVerified,
      }
    };
  }
}
