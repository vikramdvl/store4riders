"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { toast } from "sonner";
import {
  Plus,
  Edit2,
  Trash2,
  ArrowLeft,
  UserCircle,
  BookOpen,
  Check,
  X,
  Upload,
  ExternalLink,
  Instagram,
  Youtube,
  Facebook,
  Globe,
} from "lucide-react";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import {
  useAdminBlogAuthors,
  useCreateBlogAuthor,
  useUpdateBlogAuthor,
  useDeleteBlogAuthor,
} from "@/core/hooks/useBlog";
import { IBlogAuthorProfile } from "@store4riders/shared-types";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { createBlogAuthorSchema } from "@store4riders/shared-validation";
import { slugify } from "@store4riders/shared-utils";
import { compressImageToWebP, uploadImageToS3 } from "@/core/utils/imageCompressor";

type AuthorFormValues = {
  name: string;
  slug?: string;
  jobTitle?: string;
  avatar?: string;
  bio?: string;
  sameAs?: string[];
  isActive?: boolean;
};

export function AdminBlogAuthors() {
  const { data: authors = [], isLoading } = useAdminBlogAuthors();
  const createAuthor = useCreateBlogAuthor();
  const updateAuthor = useUpdateBlogAuthor();
  const deleteAuthor = useDeleteBlogAuthor();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAuthor, setEditingAuthor] = useState<IBlogAuthorProfile | null>(null);
  const [authorToDelete, setAuthorToDelete] = useState<IBlogAuthorProfile | null>(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [socialDrafts, setSocialDrafts] = useState({
    instagram: "",
    youtube: "",
    facebook: "",
    website: "",
    custom: "",
  });

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<AuthorFormValues>({
    resolver: zodResolver(createBlogAuthorSchema),
    defaultValues: {
      name: "",
      slug: "",
      jobTitle: "Riding Gear Specialist",
      avatar: "",
      bio: "",
      sameAs: [],
      isActive: true,
    },
  });

  const nameValue = watch("name");
  const avatarValue = watch("avatar") || "";
  const sameAsValue = watch("sameAs") || [];

  const openCreateModal = () => {
    setEditingAuthor(null);
    reset({
      name: "",
      slug: "",
      jobTitle: "Riding Gear Specialist",
      avatar: "",
      bio: "",
      sameAs: [],
      isActive: true,
    });
    setSocialDrafts({ instagram: "", youtube: "", facebook: "", website: "", custom: "" });
    setIsModalOpen(true);
  };

  const openEditModal = (author: IBlogAuthorProfile) => {
    setEditingAuthor(author);
    const links = Array.isArray(author.sameAs) ? author.sameAs : [];
    reset({
      name: author.name,
      slug: author.slug,
      jobTitle: author.jobTitle || "Riding Gear Specialist",
      avatar: author.avatar || "",
      bio: author.bio || "",
      sameAs: links,
      isActive: author.isActive !== false,
    });
    setSocialDrafts({
      instagram: links.find((l) => l.toLowerCase().includes("instagram.com")) || "",
      youtube: links.find((l) => l.toLowerCase().includes("youtube.com") || l.toLowerCase().includes("youtu.be")) || "",
      facebook: links.find((l) => l.toLowerCase().includes("facebook.com") || l.toLowerCase().includes("linkedin.com")) || "",
      website:
        links.find((l) => {
          const low = l.toLowerCase();
          return (
            !low.includes("instagram.com") &&
            !low.includes("youtube.com") &&
            !low.includes("youtu.be") &&
            !low.includes("facebook.com") &&
            !low.includes("linkedin.com")
          );
        }) || "",
      custom: "",
    });
    setIsModalOpen(true);
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setIsUploadingAvatar(true);
      toast.info("Compressing author avatar...");
      const compressed = await compressImageToWebP(file, 400, 0.85);
      const s3Url = await uploadImageToS3(compressed.file);
      setValue("avatar", s3Url, { shouldDirty: true });
      toast.success("Author photo uploaded!");
    } catch (err: any) {
      toast.error(err?.message || "Failed to upload avatar");
    } finally {
      setIsUploadingAvatar(false);
      if (avatarInputRef.current) avatarInputRef.current.value = "";
    }
  };

  const syncSocialField = (platform: "instagram" | "youtube" | "facebook" | "website", rawUrl: string) => {
    const nextDrafts = { ...socialDrafts, [platform]: rawUrl };
    setSocialDrafts(nextDrafts);
    const currentLinks = (watch("sameAs") || []).filter((l) => {
      const low = l.toLowerCase();
      if (platform === "instagram") return !low.includes("instagram.com");
      if (platform === "youtube") return !low.includes("youtube.com") && !low.includes("youtu.be");
      if (platform === "facebook") return !low.includes("facebook.com") && !low.includes("linkedin.com");
      return (
        low.includes("instagram.com") ||
        low.includes("youtube.com") ||
        low.includes("youtu.be") ||
        low.includes("facebook.com") ||
        low.includes("linkedin.com")
      );
    });
    const trimmed = rawUrl.trim();
    const merged = trimmed ? [...currentLinks, trimmed] : currentLinks;
    setValue("sameAs", Array.from(new Set(merged)), { shouldDirty: true });
  };

  const onInvalid = (formErrors: Record<string, any>) => {
    const firstError = Object.values(formErrors)[0];
    toast.error(firstError?.message || "Please check required fields before saving.");
  };

  const onSubmit = async (data: AuthorFormValues) => {
    const payload = {
      ...data,
      slug: data.slug?.trim() ? slugify(data.slug) : slugify(data.name),
      sameAs: (data.sameAs || []).map((s) => s.trim()).filter(Boolean),
    };

    if (editingAuthor?._id) {
      await updateAuthor.mutateAsync({ id: String(editingAuthor._id), data: payload });
    } else {
      await createAuthor.mutateAsync(payload);
    }
    setIsModalOpen(false);
  };

  const handleConfirmDelete = async () => {
    if (!authorToDelete?._id) return;
    await deleteAuthor.mutateAsync(String(authorToDelete._id));
    setAuthorToDelete(null);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 mb-1">
            <Link href="/admin/blog" className="hover:text-brand flex items-center gap-1 font-medium">
              <ArrowLeft size={13} /> Blog &amp; Guides
            </Link>
            <span>/</span>
            <span className="text-slate-700 font-semibold">Authors</span>
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2">
            <UserCircle className="text-brand" size={24} />
            Blog Authors &amp; Writers
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Manage writer profiles in one place. Editing an author automatically updates their bio, photo, and social links across all linked articles.
          </p>
        </div>

        <Button
          onClick={openCreateModal}
          className="bg-brand hover:bg-brand/90 text-white font-bold text-xs uppercase tracking-wider flex items-center gap-1.5 px-4 py-2.5 rounded-lg shadow-sm self-start sm:self-auto"
        >
          <Plus size={16} /> Add Author
        </Button>
      </div>

      {/* Authors List */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        {isLoading ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading authors...</div>
        ) : authors.length === 0 ? (
          <div className="p-12 text-center">
            <UserCircle className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <h3 className="text-sm font-bold text-slate-900">No central authors added yet</h3>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
              Create your writers here once (for example, &quot;Store4Riders Team&quot; or individual gear experts), then pick them from a dropdown when publishing any guide.
            </p>
            <Button
              onClick={openCreateModal}
              className="mt-4 bg-brand hover:bg-brand/90 text-white text-xs font-bold px-4 py-2 rounded-lg"
            >
              <Plus size={14} className="mr-1.5 inline" /> Create First Author
            </Button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {authors.map((author) => {
              const initials = author.name
                .trim()
                .split(/\s+/)
                .map((p) => p[0]?.toUpperCase())
                .filter(Boolean)
                .slice(0, 2)
                .join("") || "SR";

              return (
                <div
                  key={String(author._id || author.slug)}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="flex items-start gap-4 min-w-0">
                    {author.avatar ? (
                      <div className="relative w-12 h-12 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-slate-100">
                        <Image
                          src={author.avatar}
                          alt={author.name}
                          fill
                          sizes="48px"
                          className="object-cover"
                        />
                      </div>
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold text-sm shrink-0">
                        {initials}
                      </div>
                    )}

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-bold text-slate-900">{author.name}</h3>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                            author.isActive !== false
                              ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                              : "bg-slate-100 text-slate-500 border border-slate-200"
                          }`}
                        >
                          {author.isActive !== false ? <Check size={10} /> : <X size={10} />}
                          {author.isActive !== false ? "Active" : "Inactive"}
                        </span>
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-600">
                          <BookOpen size={10} /> {author.articleCount || 0} guides
                        </span>
                      </div>

                      <p className="text-xs font-medium text-brand mt-0.5">
                        {author.jobTitle || "Riding Gear Specialist"}
                      </p>

                      {author.bio && (
                        <p className="text-xs text-slate-500 mt-1 line-clamp-2 max-w-2xl">
                          {author.bio}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[11px] text-slate-400">
                        <Link
                          href={`/guides/author/${author.slug}`}
                          target="_blank"
                          className="hover:text-brand inline-flex items-center gap-1 font-medium"
                        >
                          /guides/author/{author.slug} <ExternalLink size={11} />
                        </Link>
                        {Array.isArray(author.sameAs) && author.sameAs.length > 0 && (
                          <span>• {author.sameAs.length} social link(s)</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                    <Button
                      variant="outline"
                      onClick={() => openEditModal(author)}
                      className="text-xs font-semibold px-3 py-1.5 border-slate-200 hover:bg-slate-100 flex items-center gap-1.5"
                    >
                      <Edit2 size={13} /> Edit
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => setAuthorToDelete(author)}
                      className="text-xs font-semibold px-3 py-1.5 border-red-200 text-red-600 hover:bg-red-50 flex items-center gap-1.5"
                    >
                      <Trash2 size={13} /> Delete
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Author Modal */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={editingAuthor ? `Edit Author — ${editingAuthor.name}` : "Add New Author"}
      >
        <form onSubmit={handleSubmit(onSubmit, onInvalid)} className="space-y-4">
          {/* Avatar Upload */}
          <div className="flex items-center gap-4 p-3 bg-slate-50 rounded-xl border border-slate-200">
            {avatarValue ? (
              <div className="relative w-16 h-16 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-white">
                <Image src={avatarValue} alt="Author avatar" fill sizes="64px" className="object-cover" />
              </div>
            ) : (
              <div className="w-16 h-16 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold text-lg shrink-0">
                {(nameValue || "SR").slice(0, 2).toUpperCase()}
              </div>
            )}

            <div className="flex-1 min-w-0">
              <p className="text-xs font-bold text-slate-800">Author Photo / Avatar</p>
              <p className="text-[11px] text-slate-500 mb-2">
                Shown on article bylines, Schema.org metadata, and the author bio page.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => avatarInputRef.current?.click()}
                  disabled={isUploadingAvatar}
                  className="text-xs font-semibold px-3 py-1.5"
                >
                  <Upload size={13} className="mr-1.5 inline" />
                  {isUploadingAvatar ? "Uploading..." : "Upload Photo"}
                </Button>
                {avatarValue && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setValue("avatar", "", { shouldDirty: true })}
                    className="text-xs font-semibold px-3 py-1.5 text-red-600 border-red-200 hover:bg-red-50"
                  >
                    Remove
                  </Button>
                )}
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarUpload}
                  className="hidden"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Full Name <span className="text-red-500">*</span>
              </label>
              <Input
                {...register("name")}
                placeholder="e.g. Vikram Kumar"
                onChange={(e) => {
                  register("name").onChange(e);
                  if (!editingAuthor) {
                    setValue("slug", slugify(e.target.value));
                  }
                }}
              />
              {errors.name && <p className="text-[11px] text-red-600 mt-1">{errors.name.message}</p>}
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                URL Slug
              </label>
              <Input {...register("slug")} placeholder="e.g. vikram-kumar" />
              <p className="text-[10px] text-slate-400 mt-1">
                Bio page URL: /guides/author/{watch("slug") || slugify(nameValue || "author-name")}
              </p>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Title / Credentials
            </label>
            <Input
              {...register("jobTitle")}
              placeholder="e.g. Riding Gear Specialist & Track Coach"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Author Bio (Experience &amp; Expertise)
            </label>
            <textarea
              {...register("bio")}
              rows={3}
              placeholder="Write a short bio describing the writer's riding background, gear testing experience, and expertise..."
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand/20 focus:border-brand"
            />
          </div>

          {/* Social Links */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <p className="text-xs font-bold text-slate-700">Social &amp; Verification Links (sameAs)</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="flex items-center gap-2">
                <Instagram size={15} className="text-pink-600 shrink-0" />
                <Input
                  value={socialDrafts.instagram}
                  onChange={(e) => syncSocialField("instagram", e.target.value)}
                  placeholder="https://instagram.com/..."
                />
              </div>
              <div className="flex items-center gap-2">
                <Youtube size={15} className="text-red-600 shrink-0" />
                <Input
                  value={socialDrafts.youtube}
                  onChange={(e) => syncSocialField("youtube", e.target.value)}
                  placeholder="https://youtube.com/..."
                />
              </div>
              <div className="flex items-center gap-2">
                <Facebook size={15} className="text-blue-600 shrink-0" />
                <Input
                  value={socialDrafts.facebook}
                  onChange={(e) => syncSocialField("facebook", e.target.value)}
                  placeholder="https://facebook.com/... or LinkedIn"
                />
              </div>
              <div className="flex items-center gap-2">
                <Globe size={15} className="text-slate-600 shrink-0" />
                <Input
                  value={socialDrafts.website}
                  onChange={(e) => syncSocialField("website", e.target.value)}
                  placeholder="https://website.com/..."
                />
              </div>
            </div>
            {sameAsValue.length > 0 && (
              <p className="text-[11px] text-slate-500">
                {sameAsValue.length} link(s) will be saved in Schema.org and shown on the author bio card.
              </p>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 pt-1">
            <input type="checkbox" {...register("isActive")} className="rounded border-slate-300" />
            Active author (available in blog editor dropdown)
          </label>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={createAuthor.isPending || updateAuthor.isPending}
              className="bg-brand hover:bg-brand/90 text-white font-bold text-xs px-5 py-2 rounded-lg"
            >
              {createAuthor.isPending || updateAuthor.isPending
                ? "Saving..."
                : editingAuthor
                ? "Save & Sync All Articles"
                : "Create Author"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={Boolean(authorToDelete)}
        onClose={() => setAuthorToDelete(null)}
        title="Delete Author?"
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            Are you sure you want to delete <strong>{authorToDelete?.name}</strong>? Existing blog posts will keep their saved author name and bio, so nothing on the storefront will break.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setAuthorToDelete(null)}>
              Cancel
            </Button>
            <Button
              onClick={handleConfirmDelete}
              disabled={deleteAuthor.isPending}
              className="bg-red-600 hover:bg-red-700 text-white font-bold text-xs px-4 py-2 rounded-lg"
            >
              {deleteAuthor.isPending ? "Deleting..." : "Delete Author"}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
