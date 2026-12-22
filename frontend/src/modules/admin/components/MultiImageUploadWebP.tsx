"use client";

import React, { useState, useRef } from "react";
import CdnImage from "@/components/ui/CdnImage";
import { UploadCloud, Trash2, ArrowLeft, ArrowRight, Loader2, Plus } from "lucide-react";
import { compressImageToWebP, uploadImageToS3 } from "@/core/utils/imageCompressor";
import { toast } from "sonner";
import { PromptModal, usePromptDialog } from "@/components/ui/ConfirmModal";

interface MultiImageUploadWebPProps {
  label?: string;
  values: string[];
  onChange: (urls: string[]) => void;
  aspectRatio?: string;
  hint?: string;
  maxImages?: number;
}

export function MultiImageUploadWebP({
  label,
  values = [],
  onChange,
  aspectRatio = "aspect-video",
  hint = "All uploaded images are automatically converted to optimized WebP in your browser.",
  maxImages = 10,
}: MultiImageUploadWebPProps) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [currentProgress, setCurrentProgress] = useState<string>("");
  const [isDragOver, setIsDragOver] = useState(false);
  const [draggedIdx, setDraggedIdx] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;

    const imageFiles = Array.from(files).filter(
      (file) =>
        file.type.startsWith("image/") ||
        /\.(jpe?g|png|webp|avif|gif|bmp|svg)$/i.test(file.name)
    );

    if (imageFiles.length === 0) {
      toast.error("Please select or drop valid image files");
      return;
    }

    if (values.length + imageFiles.length > maxImages) {
      toast.error(`Maximum ${maxImages} images allowed`);
      return;
    }

    try {
      setIsProcessing(true);
      const newUrls: string[] = [];

      for (let i = 0; i < imageFiles.length; i++) {
        const file = imageFiles[i];

        setCurrentProgress(`Converting ${i + 1}/${imageFiles.length} to WebP in browser...`);
        const result = await compressImageToWebP(file, 1200, 0.82);

        setCurrentProgress(`Uploading ${i + 1}/${imageFiles.length} to cloud...`);
        const url = await uploadImageToS3(result.file);
        newUrls.push(url);
      }

      onChange([...values, ...newUrls]);
      toast.success(`${newUrls.length} image(s) converted to WebP & uploaded!`);
    } catch (err: any) {
      console.error("Multi-image upload error:", err);
      toast.error(err.message || "Failed to process images");
    } finally {
      setIsProcessing(false);
      setCurrentProgress("");
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleRemove = (index: number) => {
    const updated = [...values];
    updated.splice(index, 1);
    onChange(updated);
  };

  const handleMove = (index: number, direction: "left" | "right") => {
    const targetIndex = direction === "left" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= values.length) return;
    const updated = [...values];
    const [movedItem] = updated.splice(index, 1);
    updated.splice(targetIndex, 0, movedItem);
    onChange(updated);
  };

  const {
    promptState,
    isPromptLoading,
    askPrompt,
    closePrompt,
    handlePromptConfirm,
  } = usePromptDialog();

  const handleAddManualUrl = () => {
    askPrompt({
      title: "Add Image URL",
      label: "Image URL",
      placeholder: "https://example.com/image.webp",
      confirmLabel: "Add Image",
      onConfirm: (url) => {
        onChange([...values, url]);
      },
    });
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        {label && (
          <label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
            {label} ({values.length}/{maxImages})
          </label>
        )}
        <button
          type="button"
          onClick={handleAddManualUrl}
          className="text-xs text-brand hover:text-brand/80 font-bold flex items-center gap-1 cursor-pointer transition-colors"
        >
          <Plus size={13} />
          <span>Add URL</span>
        </button>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*"
        onChange={(e) => handleFiles(e.target.files)}
        className="hidden"
      />

      {/* Grid of uploaded images */}
      {values.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3 mb-3">
          {values.map((url, idx) => (
            <div
              key={`${url}-${idx}`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", String(idx));
                setDraggedIdx(idx);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const rawIdx = e.dataTransfer?.getData("text/plain");
                const sourceIdx = draggedIdx !== null ? draggedIdx : (rawIdx !== "" && !Number.isNaN(Number(rawIdx)) ? Number(rawIdx) : null);
                if (sourceIdx !== null && sourceIdx !== idx) {
                  const updated = [...values];
                  const [movedItem] = updated.splice(sourceIdx, 1);
                  updated.splice(idx, 0, movedItem);
                  onChange(updated);
                }
                setDraggedIdx(null);
              }}
              onDragEnd={() => setDraggedIdx(null)}
              className={`relative group rounded-xl border border-slate-200 bg-slate-50 overflow-hidden shadow-xs cursor-grab active:cursor-grabbing ${
                draggedIdx === idx ? "opacity-50" : ""
              }`}
            >
              <div className={`relative w-full ${aspectRatio} bg-slate-100`}>
                <CdnImage
                  src={url}
                  alt={`Image ${idx + 1}`}
                  fill
                  draggable={false}
                  className="object-cover select-none"
                />
              </div>

              {/* Order Badge */}
              <div className="absolute top-1.5 left-1.5 bg-slate-900/80 text-white text-[10px] font-bold px-1.5 py-0.5 rounded shadow">
                #{idx + 1}
              </div>

              {/* Hover Controls */}
              <div className="absolute inset-0 bg-slate-900/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1.5">
                {idx > 0 && (
                  <button
                    type="button"
                    onClick={() => handleMove(idx, "left")}
                    title="Move left"
                    className="p-1 rounded-full bg-white text-slate-800 hover:bg-slate-100 shadow transition-colors cursor-pointer"
                  >
                    <ArrowLeft size={13} />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleRemove(idx)}
                  title="Remove"
                  className="p-1 rounded-full bg-red-600 text-white hover:bg-red-700 shadow transition-colors cursor-pointer"
                >
                  <Trash2 size={13} />
                </button>

                {idx < values.length - 1 && (
                  <button
                    type="button"
                    onClick={() => handleMove(idx, "right")}
                    title="Move right"
                    className="p-1 rounded-full bg-white text-slate-800 hover:bg-slate-100 shadow transition-colors cursor-pointer"
                  >
                    <ArrowRight size={13} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Upload Dropzone */}
      {values.length < maxImages && (
        <div
          onClick={() => !isProcessing && fileInputRef.current?.click()}
          onDragEnter={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragOver(true);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
            setIsDragOver(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!e.currentTarget.contains(e.relatedTarget as Node)) {
              setIsDragOver(false);
            }
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragOver(false);
            if (!isProcessing && e.dataTransfer?.files?.length) {
              handleFiles(e.dataTransfer.files);
            }
          }}
          className={`border-2 border-dashed rounded-lg p-3.5 flex flex-col items-center justify-center cursor-pointer transition-all text-center shadow-xs ${
            isDragOver
              ? "border-brand bg-brand/5 ring-2 ring-brand/20"
              : "border-slate-300 hover:border-brand bg-white hover:bg-slate-50/80"
          } ${isProcessing ? "opacity-75 pointer-events-none" : ""}`}
        >
          {isProcessing ? (
            <div className="flex flex-col items-center gap-1.5 py-2">
              <Loader2 className="w-6 h-6 text-brand animate-spin" />
              <p className="text-xs font-bold text-slate-800">{currentProgress}</p>
              <p className="text-[10px] text-slate-500">Auto-converting every image to .webp</p>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-1.5 py-1">
              <div className="w-8 h-8 rounded-full bg-red-50 border border-red-100 flex items-center justify-center text-brand">
                <UploadCloud size={16} />
              </div>
              <div>
                <p className="text-xs font-semibold text-slate-800">
                  Select Multiple Images (up to {maxImages})
                </p>
                <p className="text-[10px] text-slate-500">
                  Drag & drop or batch select • Auto WebP conversion
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {hint && <p className="text-[11px] text-slate-500">{hint}</p>}

      <PromptModal
        state={promptState}
        isLoading={isPromptLoading}
        onClose={closePrompt}
        onConfirm={handlePromptConfirm}
      />
    </div>
  );
}
