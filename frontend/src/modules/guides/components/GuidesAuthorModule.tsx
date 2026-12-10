"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { IBlogPost, IBlogAuthorProfile } from "@store4riders/shared-types";
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import { Pagination } from "@/components/ui/Pagination";
import { PaginatedBlogResponse, usePublicBlogPosts } from "@/core/hooks/useBlog";
import { normalizeExternalImageUrl } from "@/core/utils/mediaUrlHelper";
import { syncPageQueryParam } from "@/core/utils/shallowUrl";
import { GuideCard } from "./GuideCard";
import { GuideAuthorCard } from "./GuideAuthorCard";
import { GuideCardsGridSkeleton } from "./GuideCardsGridSkeleton";
import { BookOpen } from "lucide-react";

const AUTHOR_GUIDES_PER_PAGE = 18;

interface GuidesAuthorModuleProps {
  authorSlug: string;
  authorName: string;
  initialPage?: number;
  initialPostsData?: PaginatedBlogResponse;
  initialAuthorProfile?: IBlogAuthorProfile | null;
}

export const GuidesAuthorModule: React.FC<GuidesAuthorModuleProps> = ({
  authorSlug,
  authorName,
  initialPage = 1,
  initialPostsData,
  initialAuthorProfile,
}) => {
  const [page, setPage] = useState<number>(initialPage);

  useEffect(() => {
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const urlPage = parseInt(params.get("page") || "1", 10);
      setPage(Number.isFinite(urlPage) && urlPage > 0 ? urlPage : 1);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const {
    data: postsData,
    isLoading,
    isFetching,
  } = usePublicBlogPosts(
    {
      page,
      limit: AUTHOR_GUIDES_PER_PAGE,
      authorSlug,
    },
    page === initialPage && initialPostsData
      ? { initialData: initialPostsData }
      : undefined
  );

  const posts: IBlogPost[] = postsData?.items || [];
  const totalCount = postsData?.totalCount ?? 0;
  const totalPages = postsData?.totalPages || 1;

  const handlePageChange = (nextPage: number) => {
    setPage(nextPage);
    syncPageQueryParam(nextPage);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 280, behavior: "smooth" });
    }
  };

  const firstAuthor = posts[0]?.author;
  const resolvedAuthor = initialAuthorProfile || firstAuthor;
  const authorProfile = {
    name: resolvedAuthor?.name || authorName,
    url: initialAuthorProfile ? `/guides/author/${initialAuthorProfile.slug}` : (firstAuthor?.url || ""),
    jobTitle: resolvedAuthor?.jobTitle,
    avatar: normalizeExternalImageUrl(resolvedAuthor?.avatar) || undefined,
    bio: resolvedAuthor?.bio,
    sameAs: Array.isArray(resolvedAuthor?.sameAs) ? resolvedAuthor.sameAs : [],
  };

  return (
    <div className="bg-slate-50 min-h-screen pb-16">
      <div className="bg-white border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3">
          <Breadcrumb
            items={[
              { label: "Home", href: "/" },
              { label: "Guides", href: "/guides" },
              { label: authorProfile.name },
            ]}
          />
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-8 sm:mt-10">
        <div className="mb-8">
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight mb-4">
            Articles by {authorProfile.name}
          </h1>
          <GuideAuthorCard author={authorProfile} disableProfileLink />
        </div>

        <div className="flex items-center justify-between mb-6 pb-3 border-b border-slate-200">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-brand" />
            <h2 className="text-sm sm:text-base font-bold text-slate-900">
              Published Guides ({totalCount})
            </h2>
          </div>
          <Link
            href="/guides"
            className="text-xs font-semibold text-brand hover:underline"
          >
            All Guides →
          </Link>
        </div>

        {isLoading ? (
          <GuideCardsGridSkeleton count={6} />
        ) : posts.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center">
            <p className="text-slate-600 text-sm">
              No published guides found for {authorProfile.name}.
            </p>
            <Link
              href="/guides"
              className="inline-block mt-4 text-xs font-bold text-brand hover:underline"
            >
              Browse all guides
            </Link>
          </div>
        ) : (
          <div className={isFetching ? "opacity-75 transition-opacity" : ""}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {posts.map((post) => (
                <GuideCard key={post._id || post.slug} post={post} />
              ))}
            </div>
            {totalPages > 1 && (
              <div className="mt-10">
                <Pagination
                  currentPage={page}
                  totalPages={totalPages}
                  onPageChange={handlePageChange}
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
