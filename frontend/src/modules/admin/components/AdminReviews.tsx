"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Star,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  MessageSquareReply,
  Trash2,
  Search,
  ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { ConfirmModal, useConfirmDialog } from "@/components/ui/ConfirmModal";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import {
  useAdminReviews,
  useModerateReview,
  useDeleteAdminReview,
} from "@/core/hooks/useAdminReviews";
import type { IReview, ReviewStatus } from "@store4riders/shared-types";

export function AdminReviews() {
  const [statusFilter, setStatusFilter] = useState<"all" | ReviewStatus>("all");
  const [ratingFilter, setRatingFilter] = useState<number | undefined>(undefined);
  const [searchInput, setSearchInput] = useState("");
  const [page, setPage] = useState(1);

  const [replyModalReview, setReplyModalReview] = useState<IReview | null>(null);
  const [replyText, setReplyText] = useState("");

  const { data, isLoading } = useAdminReviews({
    page,
    limit: 20,
    status: statusFilter,
    search: searchInput,
    rating: ratingFilter,
  });

  const moderateReview = useModerateReview();
  const deleteReview = useDeleteAdminReview();
  const { confirmState, isConfirmLoading, askConfirm, closeConfirm, handleConfirm } =
    useConfirmDialog();

  const items = data?.items || [];
  const counts = data?.counts || { all: 0, approved: 0, pending: 0, rejected: 0 };
  const totalPages = Math.max(1, Math.ceil((data?.totalCount || 0) / (data?.limit || 20)));

  const handleStatusChange = async (review: IReview, nextStatus: ReviewStatus) => {
    const id = String(review._id || review.id || "");
    if (!id) return;
    try {
      await moderateReview.mutateAsync({ id, data: { status: nextStatus } });
      toast.success(`Review marked as ${nextStatus}`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to update review status");
    }
  };

  const handleToggleVerified = async (review: IReview) => {
    const id = String(review._id || review.id || "");
    if (!id) return;
    try {
      await moderateReview.mutateAsync({
        id,
        data: { isVerified: !review.isVerified },
      });
      toast.success(
        !review.isVerified ? "Marked as Verified Buyer" : "Removed Verified Buyer badge"
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to update verification badge");
    }
  };

  const openReplyModal = (review: IReview) => {
    setReplyModalReview(review);
    setReplyText(review.adminReply || "");
  };

  const handleSaveReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const id = String(replyModalReview?._id || replyModalReview?.id || "");
    if (!id) return;
    try {
      await moderateReview.mutateAsync({
        id,
        data: { adminReply: replyText.trim() },
      });
      toast.success(replyText.trim() ? "Admin reply saved" : "Admin reply cleared");
      setReplyModalReview(null);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to save reply");
    }
  };

  const handleDelete = (review: IReview) => {
    const id = String(review._id || review.id || "");
    if (!id) return;
    askConfirm({
      title: "Delete Review",
      message: `Permanently delete review by "${review.userName || "Customer"}"? Product rating will be recalculated.`,
      confirmLabel: "Delete",
      variant: "danger",
      onConfirm: async () => {
        try {
          await deleteReview.mutateAsync(id);
          toast.success("Review deleted and product rating updated");
        } catch (err: any) {
          toast.error(err?.response?.data?.error || "Failed to delete review");
        }
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Star className="w-6 h-6 text-amber-500 fill-amber-500" />
            Product Review Moderation
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Approve or hide customer reviews, mark verified buyers, reply publicly, and keep product ratings accurate.
          </p>
        </div>
      </div>

      {/* Status Filter Pills */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { key: "all", label: `All (${counts.all})` },
            { key: "approved", label: `Approved (${counts.approved})` },
            { key: "pending", label: `Pending (${counts.pending})` },
            { key: "rejected", label: `Rejected (${counts.rejected})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => {
              setStatusFilter(tab.key);
              setPage(1);
            }}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors ${
              statusFilter === tab.key
                ? "bg-brand text-white"
                : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Search & Rating Filter */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
              setPage(1);
            }}
            placeholder="Search by customer name, city, or review text..."
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-brand"
          />
        </div>
        <SearchableSelect
          value={ratingFilter !== undefined ? String(ratingFilter) : ""}
          onChange={(val) => {
            setRatingFilter(val ? Number(val) : undefined);
            setPage(1);
          }}
          searchable={false}
          ariaLabel="Filter reviews by star rating"
          className="w-full sm:w-44"
          buttonClassName="!px-3 !py-2 !border-slate-300 !text-xs"
          options={[
            { label: "All Star Ratings", value: "" },
            ...[5, 4, 3, 2, 1].map((r) => ({
              label: `${r} Star${r > 1 ? "s" : ""}`,
              value: String(r),
            })),
          ]}
        />
      </div>

      {/* Reviews List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {isLoading ? (
          <div className="py-12 flex justify-center">
            <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin" />
          </div>
        ) : items.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-12">
            No reviews match the current filters.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {items.map((rev) => {
              const id = String(rev._id || rev.id || "");
              const status = rev.status || "approved";
              return (
                <div key={id} className="p-4 sm:p-5 space-y-3 hover:bg-slate-50/50 transition-colors">
                  <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900">
                          {rev.userName || "Customer"}
                        </span>
                        {rev.city && (
                          <span className="text-xs text-slate-500">({rev.city})</span>
                        )}
                        {rev.isVerified && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <ShieldCheck className="w-3 h-3" />
                            Verified
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                            status === "approved"
                              ? "bg-emerald-50 text-emerald-700"
                              : status === "rejected"
                                ? "bg-red-50 text-red-700"
                                : "bg-amber-50 text-amber-700"
                          }`}
                        >
                          {status}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="inline-flex items-center gap-0.5 text-amber-500 font-bold">
                          {[...Array(5)].map((_, idx) => (
                            <Star
                              key={idx}
                              className={`w-3.5 h-3.5 ${
                                idx < Math.round(rev.rating)
                                  ? "fill-amber-400 text-amber-400"
                                  : "text-slate-300"
                              }`}
                            />
                          ))}
                        </span>
                        <span>&bull;</span>
                        <span>
                          {rev.createdAt
                            ? new Date(rev.createdAt).toLocaleDateString("en-IN")
                            : ""}
                        </span>
                        {rev.productName && (
                          <>
                            <span>&bull;</span>
                            {rev.productSlug ? (
                              <Link
                                href={`/${rev.productSlug}`}
                                target="_blank"
                                className="inline-flex items-center gap-1 text-brand font-semibold hover:underline"
                              >
                                {rev.productName}
                                <ExternalLink className="w-3 h-3" />
                              </Link>
                            ) : (
                              <span className="font-semibold text-slate-700">
                                {rev.productName}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {/* Moderation Action Buttons */}
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {status !== "approved" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleStatusChange(rev, "approved")}
                          disabled={moderateReview.isPending}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5 mr-1 text-emerald-600" />
                          Approve
                        </Button>
                      )}
                      {status !== "rejected" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleStatusChange(rev, "rejected")}
                          disabled={moderateReview.isPending}
                        >
                          <XCircle className="w-3.5 h-3.5 mr-1 text-red-600" />
                          Reject
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleToggleVerified(rev)}
                        disabled={moderateReview.isPending}
                      >
                        <ShieldCheck className="w-3.5 h-3.5 mr-1 text-blue-600" />
                        {rev.isVerified ? "Unverify" : "Verify"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => openReplyModal(rev)}
                      >
                        <MessageSquareReply className="w-3.5 h-3.5 mr-1" />
                        {rev.adminReply ? "Edit Reply" : "Reply"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleDelete(rev)}
                        disabled={deleteReview.isPending}
                      >
                        <Trash2 className="w-3.5 h-3.5 text-red-600" />
                      </Button>
                    </div>
                  </div>

                  {rev.title && (
                    <p className="text-xs font-bold text-slate-800">{rev.title}</p>
                  )}
                  <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
                    {rev.comment}
                  </p>

                  {rev.adminReply && (
                    <div className="bg-slate-50 border-l-4 border-brand rounded-r-lg p-3 text-xs text-slate-700">
                      <span className="font-bold text-slate-900 block mb-0.5">
                        Store4Riders Response:
                      </span>
                      {rev.adminReply}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 text-xs">
            <span>
              Page {page} of {totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Prev
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Admin Reply Modal */}
      <Modal
        isOpen={Boolean(replyModalReview)}
        onClose={() => setReplyModalReview(null)}
        title="Reply to Customer Review"
      >
        <form onSubmit={handleSaveReply} className="space-y-4">
          {replyModalReview && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs text-slate-700">
              <p className="font-bold text-slate-900 mb-1">
                {replyModalReview.userName} ({replyModalReview.rating}★)
              </p>
              <p>{replyModalReview.comment}</p>
            </div>
          )}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Store4Riders Public Reply
            </label>
            <textarea
              rows={4}
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Write a helpful public response (leave blank to remove reply)..."
              maxLength={1000}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-brand"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setReplyModalReview(null)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={moderateReview.isPending}>
              Save Reply
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        state={confirmState}
        isLoading={isConfirmLoading}
        onClose={closeConfirm}
        onConfirm={handleConfirm}
      />
    </div>
  );
}
