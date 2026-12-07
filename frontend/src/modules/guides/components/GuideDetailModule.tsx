"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { notFound, useRouter } from "next/navigation";
import { IBlogPost, IGuidePost } from "@store4riders/shared-types";
import { cleanRichContent, handleRichTextClick } from "@/core/utils/cleanRichContent";
import { apiClient } from "@/core/api/client";
import { toast } from "sonner";
import { normalizeExternalImageUrl } from "@/core/utils/mediaUrlHelper";
import {
  useRelatedBlogPosts,
  useRelatedBlogProducts,
  useBlogComments,
  useSubmitBlogComment,
} from "@/core/hooks/useBlog";
import { Breadcrumb } from "@/components/ui/Breadcrumb";
import { getVideoEmbedInfo } from "../utils/video";
import { GuideAuthorCard } from "./GuideAuthorCard";
import { GuideCard } from "./GuideCard";
import {
  Calendar,
  Clock,
  Share2,
  Check,
  ArrowLeft,
  BookOpen,
  Tag,
  MessageSquare,
  ShoppingBag,
} from "lucide-react";

interface GuideDetailModuleProps {
  slug: string;
  initialPost?: IBlogPost | IGuidePost | null;
  initialRelatedPosts?: IBlogPost[];
}

export const GuideDetailModule: React.FC<GuideDetailModuleProps> = ({
  slug,
  initialPost,
  initialRelatedPosts,
}) => {
  const router = useRouter();
  const post = initialPost;
  const [copied, setCopied] = useState(false);
  const [currentUrl, setCurrentUrl] = useState("");
  const [guideEmail, setGuideEmail] = useState("");
  const [isSubscribing, setIsSubscribing] = useState(false);
  const [commentAuthor, setCommentAuthor] = useState("");
  const [commentEmail, setCommentEmail] = useState("");
  const [commentText, setCommentText] = useState("");

  const handleGuideSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = guideEmail.trim();
    if (!trimmed) {
      toast.error("Please enter your email address");
      return;
    }
    setIsSubscribing(true);
    try {
      const res = await apiClient.post("/newsletter/subscribe", {
        email: trimmed,
        source: "guides",
      });
      toast.success(res.data?.message || "Subscribed to Store4Riders updates!");
      setGuideEmail("");
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Could not subscribe. Please try again.");
    } finally {
      setIsSubscribing(false);
    }
  };

  const { data: relatedPosts = [] } = useRelatedBlogPosts(post?.slug || slug, 3, {
    initialData: initialRelatedPosts,
  });
  const { data: relatedProducts = [] } = useRelatedBlogProducts(post?.slug || slug);
  const { data: comments = [] } = useBlogComments(post?.slug || slug);
  const submitCommentMutation = useSubmitBlogComment(post?.slug || slug);

  const handleCommentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (commentAuthor.trim().length < 2) {
      toast.error("Please enter your name (at least 2 characters)");
      return;
    }
    if (commentText.trim().length < 5) {
      toast.error("Please write a comment (at least 5 characters)");
      return;
    }
    submitCommentMutation.mutate(
      {
        authorName: commentAuthor.trim(),
        authorEmail: commentEmail.trim() || undefined,
        comment: commentText.trim(),
      },
      {
        onSuccess: () => {
          setCommentAuthor("");
          setCommentEmail("");
          setCommentText("");
        },
      }
    );
  };

  const postContent = post?.content || "";
  const cleanedHtml = useMemo(
    () => cleanRichContent(postContent, { preserveFaqs: true }),
    [postContent]
  );

  const activeSlug = post?.slug || slug;
  useEffect(() => {
    if (typeof window !== "undefined") {
      setCurrentUrl(window.location.href);
    }
  }, [activeSlug]);

  if (!post) {
    notFound();
  }

  const videoEmbed = getVideoEmbedInfo((post as IBlogPost)?.videoUrl);
  const heroImage = normalizeExternalImageUrl(post.featuredImage);
  const summaryText =
    (post as IBlogPost).excerpt || (post as IGuidePost).description || "";

  const rawPublishedDate =
    (post as IBlogPost).publishedAt || (post as IGuidePost).publishedDate;
  const formattedDate = rawPublishedDate
    ? new Date(rawPublishedDate).toLocaleDateString("en-IN", {
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : "";

  const authorName = post.author?.name || "Store4Riders Editorial";
  const authorAvatar = normalizeExternalImageUrl(post.author?.avatar);
  const authorInitials =
    authorName
      .trim()
      .split(/\s+/)
      .map((part: string) => part[0]?.toUpperCase())
      .filter(Boolean)
      .slice(0, 2)
      .join("") || "SR";

  const handleCopyLink = () => {
    if (typeof window !== "undefined") {
      navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const shareUrl = currentUrl ? encodeURIComponent(currentUrl) : "";
  const shareTitle = encodeURIComponent(post.title);

  const hasCategory = Boolean(post.categorySlug && post.categoryName);
  const breadcrumbItems = [
    { label: "Home", href: "/" },
    { label: "Guides", href: "/guides" },
    ...(hasCategory
      ? [
          {
            label: post.categoryName!,
            href: `/guides/category/${post.categorySlug}`,
          },
        ]
      : []),
    { label: post.title },
  ];

  const authorCardData = {
    name: post.author?.name || "Store4Riders Team",
    url: post.author?.url || "",
    jobTitle: post.author?.jobTitle,
    avatar: authorAvatar || undefined,
    bio: post.author?.bio,
    sameAs: Array.isArray(post.author?.sameAs) ? post.author.sameAs : [],
  };

  return (
    <article className="w-full min-w-0 min-h-screen bg-neutral-50/50 pb-20">
      {/* Breadcrumb Navigation */}
      <Breadcrumb items={breadcrumbItems} containerClassName="max-w-4xl" />

      {/* Post Header */}
      <header className="bg-white border-b border-neutral-200/80 pt-6 pb-7 sm:pt-7 sm:pb-8">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          {/* Top navigation & category row */}
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <Link
              href={hasCategory ? `/guides/category/${post.categorySlug}` : "/guides"}
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-neutral-500 hover:text-brand transition-colors uppercase tracking-wider"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{hasCategory ? `Back to ${post.categoryName}` : "Back to All Guides"}</span>
            </Link>

            {hasCategory && (
              <Link
                href={`/guides/category/${post.categorySlug}`}
                className="inline-block bg-brand/10 text-brand text-[11px] font-bold uppercase tracking-wider px-3 py-1 rounded-full hover:bg-brand hover:text-white transition-colors"
              >
                {post.categoryName}
              </Link>
            )}
          </div>

          {/* Headline - CSS Selector matched in speakable spec */}
          <h1 className="guide-headline text-xl sm:text-2xl lg:text-[28px] font-sans font-bold text-neutral-900 tracking-tight leading-snug mb-2.5 break-words">
            {post.title}
          </h1>

          {/* Excerpt / Summary */}
          {summaryText && (
            <p className="text-sm sm:text-[15px] text-neutral-600 leading-relaxed mb-5 font-normal">
              {summaryText}
            </p>
          )}

          {/* Metadata Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-neutral-100 text-xs text-neutral-600">
            {/* Author info */}
            <div className="flex items-center gap-2.5">
              {authorAvatar ? (
                <div className="relative w-8 h-8 rounded-full overflow-hidden border border-slate-200 bg-slate-100 shrink-0">
                  <Image
                    src={authorAvatar}
                    alt={authorName}
                    fill
                    sizes="32px"
                    className="object-cover"
                  />
                </div>
              ) : (
                <div className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center font-bold text-[11px] tracking-wider shadow-2xs border border-slate-800 shrink-0">
                  {authorInitials}
                </div>
              )}
              <div>
                <p className="font-semibold text-neutral-900 leading-tight text-xs sm:text-[13px]">
                  {authorName}
                </p>
                <p className="text-[11px] text-brand font-medium">
                  {post.author?.jobTitle || "Motorcycle Gear Specialist"}
                </p>
              </div>
            </div>

            {/* Date and Reading Time */}
            <div className="flex items-center gap-3.5 text-[11px] sm:text-xs font-medium text-neutral-500">
              {formattedDate && (
                <span className="flex items-center gap-1.5" suppressHydrationWarning>
                  <Calendar className="w-3.5 h-3.5 text-neutral-400" />
                  <span suppressHydrationWarning>{formattedDate}</span>
                </span>
              )}
              {post.readingTimeMinutes ? (
                <span className="flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-neutral-400" />
                  <span>{post.readingTimeMinutes} min read</span>
                </span>
              ) : null}
              {post.wordCount ? (
                <span className="hidden sm:flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-neutral-400" />
                  <span>{post.wordCount.toLocaleString()} words</span>
                </span>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 mt-6 sm:mt-8">
        {/* Featured Video Embed (if provided) or Featured Cover Image */}
        {videoEmbed ? (
          <div className="mb-7">
            <div className="relative aspect-video w-full rounded-xl overflow-hidden shadow-md border border-neutral-200/90 bg-neutral-950">
              {videoEmbed.type === "youtube" || videoEmbed.type === "vimeo" || videoEmbed.type === "iframe" ? (
                <iframe
                  src={videoEmbed.embedUrl}
                  title={`${post.title} - Video Review`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
              ) : (
                <video
                  src={videoEmbed.embedUrl}
                  controls
                  playsInline
                  className="w-full h-full object-cover"
                />
              )}
            </div>
            <div className="flex items-center gap-2 mt-2.5 px-1 text-xs text-neutral-600">
              <span className="w-2 h-2 rounded-full bg-brand animate-pulse" />
              <span className="font-semibold text-neutral-900">Featured Video Walkthrough / Review</span>
              <span className="text-neutral-400">•</span>
              <span className="text-neutral-500">Official Store4Riders Channel</span>
            </div>
          </div>
        ) : heroImage ? (
          <div className="relative aspect-[16/9] max-h-[420px] w-full rounded-xl overflow-hidden shadow-sm border border-neutral-200/80 mb-7 bg-neutral-100">
            <Image
              src={heroImage}
              alt={post.title}
              fill
              priority
              sizes="(max-width: 896px) 100vw, 832px"
              className="object-cover"
            />
          </div>
        ) : null}

        {/* Article Body - CSS Selector matched in speakable spec */}
        <div className="bg-white rounded-xl p-5 sm:p-7 lg:p-9 border border-neutral-200/80 shadow-xs mb-10 min-w-0">
          <div
            onClick={(e) => handleRichTextClick(e, router)}
            className="guide-article-body s4r-rich-content w-full min-w-0 prose prose-neutral prose-sm sm:prose-base text-left prose-p:text-left max-w-none 
              prose-headings:font-bold prose-headings:tracking-tight prose-headings:text-neutral-900
              prose-h1:text-xl sm:prose-h1:text-2xl prose-h1:mt-5 prose-h1:mb-3
              prose-h2:text-lg sm:prose-h2:text-xl prose-h2:mt-7 prose-h2:mb-2.5 prose-h2:border-b prose-h2:border-neutral-100 prose-h2:pb-1.5
              prose-h3:text-base sm:prose-h3:text-[17px] prose-h3:mt-5 prose-h3:mb-2
              prose-p:text-[14.5px] sm:prose-p:text-[15.5px] prose-p:text-neutral-700 prose-p:leading-[1.7] prose-p:mb-3.5
              prose-ul:my-3.5 prose-ul:list-disc prose-ul:pl-5 prose-li:text-[14.5px] sm:prose-li:text-[15.5px] prose-li:text-neutral-700 prose-li:my-1
              prose-ol:my-3.5 prose-ol:list-decimal prose-ol:pl-5
              prose-strong:text-neutral-900 prose-strong:font-semibold
              prose-a:text-blue-600 hover:prose-a:text-blue-800 prose-a:underline prose-a:font-medium
              prose-img:rounded-lg prose-img:shadow-sm prose-img:my-4 prose-img:mx-auto"
            dangerouslySetInnerHTML={{ __html: cleanedHtml }}
          />

          {/* Article Topic Tags */}
          {Array.isArray(post.tags) && post.tags.length > 0 && (
            <div className="mt-8 pt-6 border-t border-neutral-100">
              <div className="flex items-center gap-2 mb-3 text-xs font-bold uppercase tracking-wider text-neutral-500">
                <Tag className="w-3.5 h-3.5 text-brand" />
                <span>Related Topics &amp; Tags:</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {post.tags.map((tag: string) => (
                  <Link
                    key={tag}
                    href={`/guides?tag=${encodeURIComponent(tag)}`}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-neutral-100 hover:bg-brand/10 text-neutral-700 hover:text-brand border border-neutral-200/80 hover:border-brand/30 transition-all duration-200"
                    title={`View more guides tagged "${tag}"`}
                  >
                    <span>#{tag}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* Social Share Bar */}
          <div className="mt-12 pt-8 border-t border-neutral-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <Share2 className="w-4 h-4 text-neutral-500" />
              <span className="text-xs font-bold text-neutral-700 uppercase tracking-wider">
                Share this guide:
              </span>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <a
                href={`https://api.whatsapp.com/send?text=${shareTitle}%20${shareUrl}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-1.5 bg-[#25D366] text-white text-xs font-bold rounded-lg hover:opacity-90 transition-opacity flex items-center gap-1.5 shadow-sm"
              >
                WhatsApp
              </a>
              <a
                href={`https://twitter.com/intent/tweet?text=${shareTitle}&url=${shareUrl}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-1.5 bg-black text-white text-xs font-bold rounded-lg hover:opacity-90 transition-opacity flex items-center gap-1.5 shadow-sm"
              >
                X / Twitter
              </a>
              <a
                href={`https://www.facebook.com/sharer/sharer.php?u=${shareUrl}`}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-1.5 bg-[#1877F2] text-white text-xs font-bold rounded-lg hover:opacity-90 transition-opacity flex items-center gap-1.5 shadow-sm"
              >
                Facebook
              </a>
              <button
                type="button"
                onClick={handleCopyLink}
                className="px-3.5 py-1.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 text-xs font-bold rounded-lg transition-colors flex items-center gap-1.5"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : null}
                <span>{copied ? "Copied!" : "Copy Link"}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Author Bio Card */}
        <div className="mb-10">
          <GuideAuthorCard
            author={authorCardData}
            publishedDate={typeof rawPublishedDate === "string" ? rawPublishedDate : rawPublishedDate?.toISOString?.()}
            readingTimeMinutes={post.readingTimeMinutes}
          />
        </div>

        {/* Store4Riders Guides Newsletter Subscribe Card */}
        <section className="mb-14 bg-neutral-950 text-white rounded-2xl p-6 sm:p-8 border border-neutral-800 shadow-sm">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-5">
            <div className="max-w-lg">
              <span className="inline-block text-[10px] font-bold uppercase tracking-widest text-amber-400 mb-1.5">
                Rider Updates &amp; Gear Drops
              </span>
              <h3 className="text-lg sm:text-xl font-bold text-white leading-snug">
                Get New Rider Guides &amp; Exclusive Gear Deals
              </h3>
              <p className="text-xs sm:text-sm text-neutral-400 mt-1">
                Join fellow Indian riders for helmet reviews, touring checklists, and early access to offers.
              </p>
            </div>
            <form
              onSubmit={handleGuideSubscribe}
              className="flex flex-col sm:flex-row gap-2.5 w-full md:w-auto md:min-w-[340px]"
            >
              <input
                type="email"
                required
                value={guideEmail}
                onChange={(e) => setGuideEmail(e.target.value)}
                placeholder="Enter your email address"
                className="flex-1 px-4 py-2.5 rounded-lg bg-neutral-900 border border-neutral-700 text-sm text-white placeholder:text-neutral-500 focus:outline-none focus:ring-2 focus:ring-brand"
              />
              <button
                type="submit"
                disabled={isSubscribing}
                className="px-5 py-2.5 rounded-lg bg-brand hover:opacity-90 text-white text-sm font-bold transition-opacity disabled:opacity-60 shrink-0 cursor-pointer"
              >
                {isSubscribing ? "Subscribing..." : "Subscribe"}
              </button>
            </form>
          </div>
        </section>

        {/* Recommended Riding Gear (Manual Related Products) */}
        {relatedProducts.length > 0 && (
          <section className="mt-12">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
              <div>
                <h3 className="text-xl sm:text-2xl font-bold text-neutral-900 tracking-tight flex items-center gap-2">
                  <ShoppingBag className="w-5 h-5 text-brand" />
                  Recommended Riding Gear
                </h3>
                <p className="text-xs text-neutral-500 mt-1">
                  Gear featured and recommended in this guide.
                </p>
              </div>
              <Link
                href="/products"
                className="text-xs font-bold text-banner hover:text-brand transition-colors"
              >
                Browse All Gear &rarr;
              </Link>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {relatedProducts.map((prod: any) => {
                const imgUrl = normalizeExternalImageUrl(
                  prod.images?.[0]?.url || prod.images?.[0] || ""
                );
                const base = Number(prod.basePrice) || 0;
                const special =
                  prod.specialPrice && Number(prod.specialPrice) > 0 && Number(prod.specialPrice) < base
                    ? Number(prod.specialPrice)
                    : base;
                return (
                  <Link
                    key={prod._id || prod.sku}
                    href={`/${prod.slug}`}
                    className="group bg-white rounded-xl border border-neutral-200/80 overflow-hidden hover:border-brand/40 hover:shadow-md transition-all flex flex-col"
                  >
                    <div className="relative aspect-square bg-slate-50 p-3">
                      {imgUrl ? (
                        <Image
                          src={imgUrl}
                          alt={prod.name}
                          fill
                          sizes="(max-width: 640px) 50vw, 25vw"
                          className="object-contain p-2 group-hover:scale-105 transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-slate-300">
                          <ShoppingBag className="w-8 h-8" />
                        </div>
                      )}
                    </div>
                    <div className="p-3 flex-1 flex flex-col justify-between gap-1.5">
                      <div>
                        {prod.brand && (
                          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                            {prod.brand}
                          </p>
                        )}
                        <h4 className="text-xs sm:text-sm font-semibold text-slate-900 line-clamp-2 group-hover:text-brand transition-colors">
                          {prod.name}
                        </h4>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-bold text-slate-900">
                          ₹{special.toLocaleString("en-IN")}
                        </span>
                        {special < base && (
                          <span className="text-[11px] text-slate-400 line-through">
                            ₹{base.toLocaleString("en-IN")}
                          </span>
                        )}
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {/* Related Guides Section */}
        {relatedPosts.length > 0 && (
          <section className="mt-14">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
              <div>
                <h3 className="text-xl sm:text-2xl font-bold text-neutral-900 tracking-tight">
                  Related Guides &amp; Tips
                </h3>
                <p className="text-xs text-neutral-500 mt-1">
                  Continue exploring rider knowledge and gear recommendations.
                </p>
              </div>
              <Link
                href="/guides"
                className="text-xs font-bold text-banner hover:text-brand transition-colors"
              >
                View All Guides &rarr;
              </Link>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {relatedPosts.map((relPost) => (
                <GuideCard key={relPost.slug} post={relPost} />
              ))}
            </div>
          </section>
        )}

        {/* Reader Comments & Discussion */}
        <section id="comments" className="mt-14 bg-white rounded-2xl border border-neutral-200/80 p-6 sm:p-8 shadow-xs space-y-6">
          <div className="border-b border-neutral-100 pb-4">
            <h3 className="text-xl font-bold text-neutral-900 flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-brand" />
              Rider Comments ({comments.length})
            </h3>
            <p className="text-xs text-neutral-500 mt-1">
              Have a question about this guide or riding gear? Leave a comment below.
            </p>
          </div>

          <form onSubmit={handleCommentSubmit} className="space-y-3 bg-slate-50 p-4 rounded-xl border border-slate-200/80">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={commentAuthor}
                onChange={(e) => setCommentAuthor(e.target.value)}
                placeholder="Your Name *"
                className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-brand"
              />
              <input
                type="email"
                value={commentEmail}
                onChange={(e) => setCommentEmail(e.target.value)}
                placeholder="Email (optional, kept private)"
                className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-brand"
              />
            </div>
            <textarea
              rows={3}
              required
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Share your thoughts or ask our gear specialists..."
              className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-brand"
            />
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitCommentMutation.isPending}
                className="px-5 py-2 rounded-lg bg-brand text-white text-xs font-bold uppercase tracking-wider hover:opacity-90 transition-opacity disabled:opacity-50 cursor-pointer"
              >
                {submitCommentMutation.isPending ? "Submitting..." : "Post Comment"}
              </button>
            </div>
          </form>

          {comments.length > 0 ? (
            <div className="divide-y divide-neutral-100">
              {comments.map((c) => (
                <div key={String(c._id || c.id)} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-neutral-900">{c.authorName}</span>
                    <span className="text-[11px] text-neutral-400">
                      {c.createdAt
                        ? new Date(c.createdAt).toLocaleDateString("en-IN", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })
                        : ""}
                    </span>
                  </div>
                  <p className="text-sm text-neutral-700 whitespace-pre-line">{c.comment}</p>
                  {c.adminReply && (
                    <div className="mt-2 pl-3 border-l-2 border-brand bg-slate-50 p-2.5 rounded-r text-xs text-slate-700">
                      <span className="font-bold text-brand">Store4Riders: </span>
                      {c.adminReply}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-neutral-500">No comments yet. Be the first rider to comment!</p>
          )}
        </section>
      </div>
    </article>
  );
};
