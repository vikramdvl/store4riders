import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getRobotsMetadata, getSiteUrl } from "@/core/utils/seo-schema";
import {
  GuidesAuthorModule,
  fetchPublicBlogPosts,
  fetchPublicBlogAuthorBySlug,
  buildAuthorSchema,
  buildBreadcrumbSchema,
} from "@/modules/guides";

export const revalidate = 3600;
export const dynamicParams = true;

interface Props {
  params: Promise<{ authorSlug: string }>;
  searchParams?: Promise<{ page?: string }>;
}

function formatAuthorFallbackName(slug: string): string {
  return slug
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { authorSlug } = await params;
  const cleanSlug = decodeURIComponent(authorSlug || "").toLowerCase().trim();
  const [centralAuthor, result] = await Promise.all([
    fetchPublicBlogAuthorBySlug(cleanSlug),
    fetchPublicBlogPosts(1, 1, "", "", "", cleanSlug),
  ]);

  if (!centralAuthor && (!result.items || result.items.length === 0)) {
    return {
      title: "Author Not Found | Store4Riders Guides",
      description: "The requested guide author could not be found.",
    };
  }

  const author = centralAuthor || result.items[0]?.author;
  const authorName = author?.name || formatAuthorFallbackName(cleanSlug);
  const title = `${authorName} — Motorcycle Gear Guides | Store4Riders`;
  const description =
    author?.bio?.trim() ||
    `Read expert motorcycle gear guides, reviews, and riding maintenance tips written by ${authorName} at Store4Riders.`;
  const canonical = `${getSiteUrl()}/guides/author/${cleanSlug}`;

  return {
    title: {
      absolute: title,
    },
    description,
    alternates: {
      canonical,
    },
    robots: getRobotsMetadata(),
    openGraph: {
      title,
      description,
      url: canonical,
      siteName: "Store4Riders",
      type: "profile",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
}

export default async function GuidesAuthorPage({ params, searchParams }: Props) {
  const [{ authorSlug }, resolvedSearchParams] = await Promise.all([
    params,
    searchParams ?? Promise.resolve<{ page?: string }>({}),
  ]);
  const cleanSlug = decodeURIComponent(authorSlug || "").toLowerCase().trim();
  if (!cleanSlug) {
    notFound();
  }

  const parsedPage = parseInt(resolvedSearchParams?.page || "1", 10);
  const initialPage = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;

  const [centralAuthor, initialPostsData] = await Promise.all([
    fetchPublicBlogAuthorBySlug(cleanSlug),
    fetchPublicBlogPosts(initialPage, 18, "", "", "", cleanSlug),
  ]);

  if (!centralAuthor && (!initialPostsData.items || initialPostsData.items.length === 0)) {
    notFound();
  }

  const author = centralAuthor || initialPostsData.items[0]?.author;
  const authorName = author?.name || formatAuthorFallbackName(cleanSlug);
  const siteUrl = getSiteUrl();
  const authorSchema = buildAuthorSchema(
    { ...author, name: authorName },
    siteUrl
  );
  const breadcrumbSchema = buildBreadcrumbSchema(
    [
      { name: "Home", url: "/" },
      { name: "Guides", url: "/guides" },
      { name: authorName, url: `/guides/author/${cleanSlug}` },
    ],
    siteUrl
  );

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(authorSchema) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbSchema) }}
      />
      <GuidesAuthorModule
        authorSlug={cleanSlug}
        authorName={authorName}
        initialPage={initialPage}
        initialPostsData={initialPostsData}
        initialAuthorProfile={centralAuthor}
      />
    </>
  );
}
