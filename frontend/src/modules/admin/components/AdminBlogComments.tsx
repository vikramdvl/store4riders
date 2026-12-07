"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  useAdminBlogComments,
  useModerateBlogComment,
  useDeleteBlogComment,
} from "@/core/hooks/useBlog";
import { IBlogComment, BlogCommentStatus } from "@store4riders/shared-types";
import { ConfirmModal, useConfirmDialog } from "@/components/ui/ConfirmModal";
import Modal from "@/components/ui/Modal";
import {
  MessageSquare,
  Search,
  CheckCircle2,
  XCircle,
  Trash2,
  Reply,
  ExternalLink,
} from "lucide-react";

const STATUS_TABS: Array<{ id: "all" | BlogCommentStatus; label: string }> = [
  { id: "all", label: "All" },
  { id: "pending", label: "Pending" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
];

export function AdminBlogComments() {
  const [statusFilter, setStatusFilter] = useState<"all" | BlogCommentStatus>("all");
  const [searchInput, setSearchInput] = useState("");
  const [page, setPage] = useState(1);
  const [replyTarget, setReplyTarget] = useState<IBlogComment | null>(null);
  const [replyText, setReplyText] = useState("");

  const { data, isLoading } = useAdminBlogComments({
    page,
    limit: 20,
    status: statusFilter,
    search: searchInput.trim() || undefined,
  });

  const moderateMutation = useModerateBlogComment();
  const deleteMutation = useDeleteBlogComment();
  const { confirmState, isConfirmLoading, askConfirm, closeConfirm, handleConfirm } =
    useConfirmDialog();

  const counts = data?.counts || { all: 0, pending: 0, approved: 0, rejected: 0 };
  const items = data?.items || [];
  const totalPages = data?.totalPages || 1;

  const handleSaveReply = (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyTarget?._id) return;
    moderateMutation.mutate(
      {
        id: String(replyTarget._id),
        status: "approved",
        adminReply: replyText.trim(),
      },
      {
        onSuccess: () => {
          setReplyTarget(null);
          setReplyText("");
        },
      }
    );
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
          <MessageSquare className="w-6 h-6 text-brand" />
          Blog Comments Moderation
        </h1>
        <p className="text-xs text-slate-500 mt-1">
          Approve, reject, reply to, or remove reader comments on Store4Riders Guides &amp; Blog posts.
        </p>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200">
        <div className="flex flex-wrap gap-2">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setStatusFilter(tab.id);
                setPage(1);
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                statusFilter === tab.id
                  ? "bg-brand text-white"
                  : "bg-slate-100 text-slate-700 hover:bg-slate-200"
              }`}
            >
              {tab.label} ({counts[tab.id] ?? 0})
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
              setPage(1);
            }}
            placeholder="Search author, comment, post..."
            className="w-full pl-9 pr-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:border-brand"
          />
        </div>
      </div>

      {/* Comments List */}
      <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
        {isLoading ? (
          <div className="p-8 text-center text-xs text-slate-400">Loading comments...</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No comments found for this filter.
          </div>
        ) : (
          items.map((c) => {
            const commentId = String(c._id || c.id);
            return (
              <div key={commentId} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1.5 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm text-slate-900">{c.authorName}</span>
                    {c.authorEmail && (
                      <span className="text-xs text-slate-400">{c.authorEmail}</span>
                    )}
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                        c.status === "approved"
                          ? "bg-emerald-100 text-emerald-800"
                          : c.status === "rejected"
                          ? "bg-red-100 text-red-800"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {c.status}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {c.createdAt ? new Date(c.createdAt).toLocaleDateString("en-IN") : ""}
                    </span>
                  </div>

                  <div className="text-xs text-slate-500 flex items-center gap-1.5">
                    <span>On article:</span>
                    <Link
                      href={`/guides/${c.postSlug}`}
                      target="_blank"
                      className="font-semibold text-brand hover:underline inline-flex items-center gap-1"
                    >
                      {c.postTitle || c.postSlug}
                      <ExternalLink className="w-3 h-3" />
                    </Link>
                  </div>

                  <p className="text-sm text-slate-800 whitespace-pre-line">{c.comment}</p>

                  {c.adminReply && (
                    <div className="mt-2 pl-3 border-l-2 border-brand bg-slate-50 p-2 rounded-r text-xs text-slate-700">
                      <span className="font-bold text-brand">Store4Riders: </span>
                      {c.adminReply}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {c.status !== "approved" && (
                    <button
                      type="button"
                      onClick={() =>
                        moderateMutation.mutate({ id: commentId, status: "approved" })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                    </button>
                  )}
                  {c.status !== "rejected" && (
                    <button
                      type="button"
                      onClick={() =>
                        moderateMutation.mutate({ id: commentId, status: "rejected" })
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-amber-50 text-amber-700 hover:bg-amber-100 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setReplyTarget(c);
                      setReplyText(c.adminReply || "");
                    }}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Reply className="w-3.5 h-3.5" /> Reply
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      askConfirm({
                        title: "Delete Comment",
                        message: `Permanently delete comment by ${c.authorName}?`,
                        confirmLabel: "Delete",
                        variant: "danger",
                        onConfirm: () => deleteMutation.mutate(commentId),
                      })
                    }
                    className="px-2.5 py-1.5 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex justify-end items-center gap-2">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-3 py-1.5 border rounded-lg text-xs font-semibold disabled:opacity-40"
          >
            Previous
          </button>
          <span className="text-xs text-slate-600">
            Page {page} of {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="px-3 py-1.5 border rounded-lg text-xs font-semibold disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}

      {/* Reply Modal */}
      <Modal
        isOpen={Boolean(replyTarget)}
        onClose={() => setReplyTarget(null)}
        title={`Reply to ${replyTarget?.authorName || "Reader"}`}
      >
        <form onSubmit={handleSaveReply} className="space-y-4">
          <textarea
            rows={4}
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            placeholder="Write an official Store4Riders reply (saving also approves the comment)..."
            className="w-full p-3 border border-slate-300 rounded-lg text-sm focus:outline-none focus:border-brand"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReplyTarget(null)}
              className="px-4 py-2 border rounded-lg text-xs font-bold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={moderateMutation.isPending}
              className="px-4 py-2 bg-brand text-white rounded-lg text-xs font-bold disabled:opacity-50"
            >
              {moderateMutation.isPending ? "Saving..." : "Save & Approve"}
            </button>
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
