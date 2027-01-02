"use client";

import React, { useState } from "react";
import { Plus, Trash2, Users, ShoppingBag, Send, UserPlus, Sparkles, Edit2, ChevronDown, ChevronUp } from "lucide-react";
import { toast } from "sonner";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import { ConfirmModal, useConfirmDialog } from "@/components/ui/ConfirmModal";
import {
  useCreateNewsletterGroup,
  useUpdateNewsletterGroup,
  useDeleteNewsletterGroup,
  useAddNewsletterGroupMembers,
  useRemoveNewsletterGroupMembers,
} from "@/core/hooks/useNewsletter";
import {
  CleanSearchDropdown,
  extractNewsletterError,
  parseEmailList,
  type CategoryFilterOption,
} from "./AdminNewsletterAudienceControls";
import type {
  INewsletterGroup,
  INewsletterSegmentOptions,
  INewsletterSegmentRules,
  NewsletterGroupType,
} from "@store4riders/shared-types";

interface AdminNewsletterGroupsPanelProps {
  groups: INewsletterGroup[];
  isLoading: boolean;
  categories: CategoryFilterOption[];
  segmentOptions?: INewsletterSegmentOptions;
  onUseGroupInComposer: (group: INewsletterGroup) => void;
}

function describeSegmentPlainly(rules?: INewsletterSegmentRules): string {
  if (!rules) return "All matching buyers";
  const parts: string[] = [];
  if (rules.purchasedCategorySlugs?.length) {
    parts.push(`bought ${rules.purchasedCategorySlugs.join(", ")}`);
  }
  if (rules.purchasedBrands?.length) {
    parts.push(`brand: ${rules.purchasedBrands.join(", ")}`);
  }
  if (rules.orderedMinDaysAgo !== undefined || rules.orderedMaxDaysAgo !== undefined) {
    const min = rules.orderedMinDaysAgo ?? 0;
    const max = rules.orderedMaxDaysAgo;
    parts.push(max !== undefined ? `${min}–${max} days ago` : `at least ${min} days ago`);
  }
  if (rules.city) parts.push(`in ${rules.city}`);
  if (rules.state) parts.push(`in ${rules.state}`);
  if (rules.minOrderValue !== undefined) parts.push(`order ≥ ₹${rules.minOrderValue}`);
  if (rules.minOrdersCount !== undefined && rules.minOrdersCount > 1) {
    parts.push(`${rules.minOrdersCount}+ orders`);
  }
  if (rules.orderStatuses?.length) parts.push(`status: ${rules.orderStatuses.join("/")}`);
  if (rules.sources?.length) parts.push(`signed up via ${rules.sources.join(", ")}`);
  return parts.length > 0 ? `Auto-picks riders who ${parts.join(", ")}` : "Auto-picks matching orders";
}

export function AdminNewsletterGroupsPanel({
  groups,
  isLoading,
  categories,
  segmentOptions,
  onUseGroupInComposer,
}: AdminNewsletterGroupsPanelProps) {
  const createGroup = useCreateNewsletterGroup();
  const updateGroup = useUpdateNewsletterGroup();
  const deleteGroup = useDeleteNewsletterGroup();
  const addMembers = useAddNewsletterGroupMembers();
  const removeMembers = useRemoveNewsletterGroupMembers();
  const { confirmState, isConfirmLoading, askConfirm, closeConfirm, handleConfirm } = useConfirmDialog();

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<INewsletterGroup | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [groupType, setGroupType] = useState<NewsletterGroupType>("manual");
  const [initialEmailsText, setInitialEmailsText] = useState("");
  const [createMissingOnCreate, setCreateMissingOnCreate] = useState(true);
  const [segmentRules, setSegmentRules] = useState<INewsletterSegmentRules>({});
  const [showMoreSegmentFilters, setShowMoreSegmentFilters] = useState(false);

  const toggleSegmentArray = (key: "orderStatuses" | "sources", value: string) => {
    const current = segmentRules[key] || [];
    const next = current.includes(value)
      ? current.filter((v) => v !== value)
      : [...current, value];
    setSegmentRules({ ...segmentRules, [key]: next.length > 0 ? next : undefined });
  };

  const [managingGroup, setManagingGroup] = useState<INewsletterGroup | null>(null);
  const [membersText, setMembersText] = useState("");
  const [createMissing, setCreateMissing] = useState(true);

  const openCreateModal = (preset?: {
    name: string;
    description: string;
    type: NewsletterGroupType;
    rules?: INewsletterSegmentRules;
  }) => {
    setEditingGroup(null);
    setName(preset?.name || "");
    setDescription(preset?.description || "");
    setGroupType(preset?.type || "manual");
    setSegmentRules(preset?.rules || {});
    setInitialEmailsText("");
    setCreateMissingOnCreate(true);
    setShowMoreSegmentFilters(false);
    setIsCreateOpen(true);
  };

  const openEditModal = (group: INewsletterGroup) => {
    setEditingGroup(group);
    setName(group.name);
    setDescription(group.description || "");
    setGroupType(group.type);
    const rules = group.segmentRules || {};
    setSegmentRules(rules);
    setShowMoreSegmentFilters(
      Boolean(
        rules.state ||
          rules.minOrderValue !== undefined ||
          rules.minOrdersCount !== undefined ||
          rules.orderStatuses?.length ||
          rules.sources?.length
      )
    );
    setInitialEmailsText("");
    setIsCreateOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingGroup) {
        const editId = String(editingGroup._id || editingGroup.id);
        await updateGroup.mutateAsync({
          id: editId,
          data: {
            name: name.trim(),
            description: description.trim(),
            type: groupType,
            ...(groupType === "segment" ? { segmentRules } : {}),
            isActive: editingGroup.isActive !== false,
          },
        });
        toast.success(`List "${name.trim()}" updated!`);
        setIsCreateOpen(false);
        setEditingGroup(null);
        return;
      }

      const created = await createGroup.mutateAsync({
        name: name.trim(),
        description: description.trim(),
        type: groupType,
        ...(groupType === "segment" ? { segmentRules } : {}),
        isActive: true,
      });

      // Let admin paste emails directly during group creation so there's no extra hunting step
      if (groupType === "manual" && initialEmailsText.trim()) {
        const emails = parseEmailList(initialEmailsText);
        if (emails.length > 0 && (created?._id || created?.id)) {
          const res = await addMembers.mutateAsync({
            id: String(created._id || created.id),
            data: {
              emails,
              subscriberIds: [],
              createMissing: createMissingOnCreate,
              source: "admin_group_import",
            },
          });
          toast.success(
            `Group "${created.name}" created with ${res.added + res.created} email(s)!`
          );
        } else {
          toast.success(`Group "${created.name}" created! Click "Members" anytime to add emails.`);
        }
      } else {
        toast.success(`Group "${created.name}" created!`);
      }

      setIsCreateOpen(false);
      setName("");
      setDescription("");
      setInitialEmailsText("");
      setSegmentRules({});
    } catch (err: unknown) {
      toast.error(extractNewsletterError(err, "Failed to create subscriber group."));
    }
  };

  const handleDelete = (group: INewsletterGroup) => {
    const id = String(group._id || group.id);
    askConfirm({
      title: "Delete Group",
      message: `Delete "${group.name}"? Subscribers themselves will NOT be deleted.`,
      confirmLabel: "Delete",
      variant: "danger",
      onConfirm: async () => {
        try {
          await deleteGroup.mutateAsync(id);
          toast.success("Group deleted");
        } catch (err: unknown) {
          toast.error(extractNewsletterError(err, "Failed to delete subscriber group."));
        }
      },
    });
  };

  const handleAddMembers = async () => {
    if (!managingGroup) return;
    const emails = parseEmailList(membersText);
    if (emails.length === 0) {
      toast.error("Paste at least one valid email address (e.g., rider@gmail.com).");
      return;
    }
    try {
      const res = await addMembers.mutateAsync({
        id: String(managingGroup._id || managingGroup.id),
        data: {
          emails,
          subscriberIds: [],
          createMissing,
          source: "admin_group_import",
        },
      });
      toast.success(
        `Done! Added ${res.added} existing subscriber(s)${res.created > 0 ? ` and ${res.created} new email(s)` : ""}.`
      );
      setMembersText("");
      setManagingGroup(null);
    } catch (err: unknown) {
      toast.error(extractNewsletterError(err, "Failed to add members to group."));
    }
  };

  const handleRemoveMembers = async () => {
    if (!managingGroup) return;
    const emails = parseEmailList(membersText);
    if (emails.length === 0) {
      toast.error("Paste at least one valid email address to remove.");
      return;
    }
    try {
      const res = await removeMembers.mutateAsync({
        id: String(managingGroup._id || managingGroup.id),
        data: { emails, subscriberIds: [], createMissing: false, source: "admin_group_import" },
      });
      toast.success(`Removed ${res.removed} member(s) from this group.`);
      setMembersText("");
      setManagingGroup(null);
    } catch (err: unknown) {
      toast.error(extractNewsletterError(err, "Failed to remove members from group."));
    }
  };

  const initialEmailsCount = parseEmailList(initialEmailsText).length;
  const helmetCategory = categories.find((c) =>
    c.slug.toLowerCase().includes("helmet")
  );

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">Your Saved Audience Lists</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Save a list once, then click <strong>Send to List</strong> whenever you want to email them.
          </p>
        </div>
        <Button size="sm" onClick={() => openCreateModal()}>
          <Plus className="w-4 h-4 mr-1.5" />
          New List
        </Button>
      </div>

      {/* Quick 1-click starter ideas so nobody has to guess */}
      <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
        <p className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-brand" />
          Quick Start Templates (click to pre-fill)
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() =>
              openCreateModal({
                name: "VIP Riders",
                description: "Top loyal customers and manually picked emails",
                type: "manual",
              })
            }
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-brand hover:text-brand text-xs font-medium text-slate-700 transition-colors"
          >
            + Custom Email List (e.g., VIP)
          </button>
          <button
            type="button"
            onClick={() =>
              openCreateModal({
                name: "Recent Buyers (Last 15 Days)",
                description: "Customers who placed an order in the last 15 days",
                type: "segment",
                rules: { orderedMinDaysAgo: 0, orderedMaxDaysAgo: 15 },
              })
            }
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-blue-500 hover:text-blue-700 text-xs font-medium text-slate-700 transition-colors"
          >
            + Recent Buyers (0–15 days)
          </button>
          <button
            type="button"
            onClick={() =>
              openCreateModal({
                name: "Helmet Buyers (5–15 Days Ago)",
                description: "Cross-sell gloves, visors, or helmet care after purchase",
                type: "segment",
                rules: {
                  ...(helmetCategory ? { purchasedCategorySlugs: [helmetCategory.slug] } : {}),
                  orderedMinDaysAgo: 5,
                  orderedMaxDaysAgo: 15,
                },
              })
            }
            className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-blue-500 hover:text-blue-700 text-xs font-medium text-slate-700 transition-colors"
          >
            + Helmet Buyers (5–15 days ago)
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="py-10 flex justify-center">
          <div className="w-8 h-8 border-4 border-brand border-t-transparent rounded-full animate-spin" />
        </div>
      ) : groups.length === 0 ? (
        <div className="text-center py-8 border border-dashed border-slate-200 rounded-xl bg-slate-50/40 px-4">
          <p className="text-sm font-semibold text-slate-700">No lists created yet</p>
          <p className="text-xs text-slate-500 mt-1">
            Click one of the <strong>Quick Start Templates</strong> above or press <strong>+ New List</strong>.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {groups.map((g) => {
            const gid = String(g._id || g.id);
            const isSegment = g.type === "segment";
            return (
              <div
                key={gid}
                className="border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3 bg-slate-50/40"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded ${
                        isSegment
                          ? "bg-blue-50 text-blue-700"
                          : "bg-slate-200 text-slate-700"
                      }`}
                    >
                      {isSegment ? (
                        <ShoppingBag className="w-2.5 h-2.5" />
                      ) : (
                        <Users className="w-2.5 h-2.5" />
                      )}
                      {isSegment ? "Auto (By Orders)" : "Custom Email List"}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(g)}
                        className="p-1 text-slate-400 hover:text-slate-900"
                        title="Edit List"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(g)}
                        className="p-1 text-slate-400 hover:text-red-600"
                        title="Delete List"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <h3 className="text-sm font-bold text-slate-900">{g.name}</h3>
                  {g.description && (
                    <p className="text-xs text-slate-500 line-clamp-2">{g.description}</p>
                  )}
                  <p className="text-[11px] font-medium text-slate-600">
                    {isSegment
                      ? describeSegmentPlainly(g.segmentRules)
                      : `${g.memberCount ?? 0} email(s) in this list`}
                  </p>
                </div>

                <div className="flex gap-2">
                  {!isSegment && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="flex-1"
                      onClick={() => {
                        setManagingGroup(g);
                        setMembersText("");
                        setCreateMissing(true);
                      }}
                    >
                      <UserPlus className="w-3.5 h-3.5 mr-1" />
                      Add Emails
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    className="flex-1"
                    onClick={() => onUseGroupInComposer(g)}
                  >
                    <Send className="w-3.5 h-3.5 mr-1" />
                    Send to List
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Simple Create / Edit List Modal */}
      <Modal
        isOpen={isCreateOpen}
        onClose={() => {
          setIsCreateOpen(false);
          setEditingGroup(null);
        }}
        title={editingGroup ? "Edit Audience List" : "Create Audience List"}
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="List Name *"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. VIP Riders or Helmet Buyers"
            required
          />

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              How should emails be picked?
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setGroupType("manual")}
                className={`p-3 rounded-lg text-left border transition-colors ${
                  groupType === "manual"
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300"
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <Users className="w-3.5 h-3.5" />
                  Custom Email List
                </div>
                <p
                  className={`text-[10px] mt-1 ${
                    groupType === "manual" ? "text-slate-300" : "text-slate-500"
                  }`}
                >
                  Paste your own emails (VIP, Batch 1, friends).
                </p>
              </button>
              <button
                type="button"
                onClick={() => setGroupType("segment")}
                className={`p-3 rounded-lg text-left border transition-colors ${
                  groupType === "segment"
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-slate-50 text-slate-700 border-slate-200 hover:border-slate-300"
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <ShoppingBag className="w-3.5 h-3.5" />
                  Auto Filter (By Orders)
                </div>
                <p
                  className={`text-[10px] mt-1 ${
                    groupType === "segment" ? "text-blue-100" : "text-slate-500"
                  }`}
                >
                  Auto-picks customers from Orders (e.g., bought Helmet).
                </p>
              </button>
            </div>
          </div>

          {groupType === "manual" && !editingGroup && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-semibold text-slate-700">
                  Paste Emails Now (optional — or add later)
                </label>
                {initialEmailsCount > 0 && (
                  <span className="text-[10px] font-bold text-emerald-700">
                    {initialEmailsCount} valid email(s)
                  </span>
                )}
              </div>
              <textarea
                value={initialEmailsText}
                onChange={(e) => setInitialEmailsText(e.target.value)}
                rows={3}
                placeholder={"rider1@gmail.com\nrider2@gmail.com"}
                className="w-full px-2.5 py-2 border border-slate-300 rounded-md text-xs bg-white focus:outline-none focus:ring-2 focus:ring-brand"
              />
              <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={createMissingOnCreate}
                  onChange={(e) => setCreateMissingOnCreate(e.target.checked)}
                  className="rounded border-slate-300 text-brand focus:ring-brand"
                />
                Also subscribe these emails if they aren&apos;t in our list yet
              </label>
            </div>
          )}

          {groupType === "segment" && (
            <div className="bg-blue-50/50 border border-blue-200 rounded-lg p-3 space-y-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Which category did they buy? ({categories.length} visible)
                </label>
                <CleanSearchDropdown
                  value={segmentRules.purchasedCategorySlugs?.[0] || ""}
                  onChange={(val) =>
                    setSegmentRules({
                      ...segmentRules,
                      purchasedCategorySlugs: val ? [val] : undefined,
                    })
                  }
                  placeholder="Any category"
                  searchPlaceholder="Search category (e.g. helmet, jacket, boots)..."
                  options={[
                    { label: "Any category", value: "", depth: 0 },
                    ...categories.map((c) => ({
                      label: c.name,
                      value: c.slug,
                      depth: c.depth,
                      hint: c.parentName,
                    })),
                  ]}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">
                    From (days ago)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={segmentRules.orderedMinDaysAgo ?? ""}
                    onChange={(e) =>
                      setSegmentRules({
                        ...segmentRules,
                        orderedMinDaysAgo: e.target.value === "" ? undefined : Number(e.target.value),
                      })
                    }
                    placeholder="e.g. 5"
                    className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">
                    To (days ago)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={segmentRules.orderedMaxDaysAgo ?? ""}
                    onChange={(e) =>
                      setSegmentRules({
                        ...segmentRules,
                        orderedMaxDaysAgo: e.target.value === "" ? undefined : Number(e.target.value),
                      })
                    }
                    placeholder="e.g. 15"
                    className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white text-xs"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">
                    Brand (optional)
                  </label>
                  <CleanSearchDropdown
                    value={segmentRules.purchasedBrands?.[0] || ""}
                    onChange={(val) =>
                      setSegmentRules({
                        ...segmentRules,
                        purchasedBrands: val ? [val] : undefined,
                      })
                    }
                    placeholder="Any brand"
                    searchPlaceholder="Search brand..."
                    options={[
                      { label: "Any brand", value: "" },
                      ...(segmentOptions?.brands || []).map((b) => ({
                        label: b,
                        value: b,
                      })),
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">
                    City (optional)
                  </label>
                  <input
                    type="text"
                    value={segmentRules.city || ""}
                    onChange={(e) =>
                      setSegmentRules({ ...segmentRules, city: e.target.value || undefined })
                    }
                    placeholder="e.g. Pune"
                    className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white text-xs"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMoreSegmentFilters((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:text-blue-900"
              >
                {showMoreSegmentFilters ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                {showMoreSegmentFilters ? "Hide extra filters" : "More filters (State, Order Value, Repeat Buyers, Status, Source)"}
              </button>

              {showMoreSegmentFilters && (
                <div className="border-t border-blue-200/70 pt-2.5 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">
                        State (optional)
                      </label>
                      <input
                        type="text"
                        value={segmentRules.state || ""}
                        onChange={(e) =>
                          setSegmentRules({ ...segmentRules, state: e.target.value || undefined })
                        }
                        placeholder="e.g. Maharashtra"
                        className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">
                        Min Order Value (&#8377;)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={segmentRules.minOrderValue ?? ""}
                        onChange={(e) =>
                          setSegmentRules({
                            ...segmentRules,
                            minOrderValue: e.target.value === "" ? undefined : Number(e.target.value),
                          })
                        }
                        placeholder="e.g. 3000"
                        className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-700 mb-0.5">
                        Repeat Buyers (Min Orders)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={segmentRules.minOrdersCount ?? ""}
                        onChange={(e) =>
                          setSegmentRules({
                            ...segmentRules,
                            minOrdersCount: e.target.value === "" ? undefined : Number(e.target.value),
                          })
                        }
                        placeholder="e.g. 2"
                        className="w-full px-2 py-1.5 border border-slate-300 rounded bg-white text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-slate-700 mb-1">
                      Order Status (defaults to paid orders)
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {(segmentOptions?.orderStatuses || ["confirmed", "shipped", "delivered"]).map((st) => {
                        const selected = (segmentRules.orderStatuses || []).includes(st);
                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() => toggleSegmentArray("orderStatuses", st)}
                            className={`px-2 py-0.5 rounded border text-[10px] font-semibold capitalize ${
                              selected
                                ? "bg-slate-900 text-white border-slate-900"
                                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                            }`}
                          >
                            {st.replace("_", " ")}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {(segmentOptions?.sources || []).length > 0 && (
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-700 mb-1">
                        Signup Source
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {(segmentOptions?.sources || []).map((src) => {
                          const selected = (segmentRules.sources || []).includes(src);
                          return (
                            <button
                              key={src}
                              type="button"
                              onClick={() => toggleSegmentArray("sources", src)}
                              className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                                selected
                                  ? "bg-blue-600 text-white border-blue-600"
                                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
                              }`}
                            >
                              {src}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <p className="text-[11px] text-blue-800 bg-white border border-blue-200 rounded px-2.5 py-1.5">
                {describeSegmentPlainly(segmentRules)}
              </p>
            </div>
          )}

          <Input
            label="Note (optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Short note for your team"
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setIsCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createGroup.isPending || updateGroup.isPending || addMembers.isPending}>
              {editingGroup ? "Save Changes" : "Create List"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add / Remove Emails Modal */}
      <Modal
        isOpen={Boolean(managingGroup)}
        onClose={() => setManagingGroup(null)}
        title={`Emails in "${managingGroup?.name || ""}"`}
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-600">
            Paste emails one per line (or comma-separated).
          </p>
          <textarea
            value={membersText}
            onChange={(e) => setMembersText(e.target.value)}
            rows={5}
            placeholder={"rider1@gmail.com\nrider2@gmail.com"}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-brand"
          />
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={createMissing}
              onChange={(e) => setCreateMissing(e.target.checked)}
              className="rounded border-slate-300 text-brand focus:ring-brand"
            />
            Also subscribe emails not yet in our list
          </label>
          <div className="flex justify-between gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              disabled={removeMembers.isPending}
              onClick={handleRemoveMembers}
            >
              Remove Listed
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setManagingGroup(null)}>
                Close
              </Button>
              <Button
                type="button"
                disabled={addMembers.isPending}
                onClick={handleAddMembers}
              >
                Add Emails
              </Button>
            </div>
          </div>
        </div>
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
