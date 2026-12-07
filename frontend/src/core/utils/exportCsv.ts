import { apiClient } from "@/core/api/client";
import { toast } from "sonner";

const EXPORT_POLL_INTERVAL_MS = 800;
const EXPORT_MAX_WAIT_MS = 5 * 60 * 1000;

async function triggerFileDownload(url: string, filename: string) {
  if (url.startsWith("/migration/")) {
    const fileRes = await apiClient.get(url, {
      responseType: "blob",
      timeout: 120000,
    });
    const blob = new Blob([fileRes.data], { type: "text/csv;charset=utf-8;" });
    const blobUrl = window.URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.setAttribute("download", filename);
    document.body.appendChild(link);
    link.click();
    link.parentNode?.removeChild(link);
    window.URL.revokeObjectURL(blobUrl);
    return;
  }

  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  link.rel = "noopener noreferrer";
  document.body.appendChild(link);
  link.click();
  link.parentNode?.removeChild(link);
}

/**
 * Downloads product catalog CSV either for a specific brand or all brands
 * via the background BullMQ export worker + S3 download URL.
 *
 * @param brandName Optional brand name or slug. If omitted or 'all', exports all products.
 */
export async function downloadBrandProductCsv(brandName?: string): Promise<void> {
  const isSpecificBrand = Boolean(brandName && brandName.trim() && brandName !== "all");
  const targetLabel = isSpecificBrand ? `"${brandName!.trim()}"` : "full catalog";
  const toastId = toast.loading(`Starting CSV export for ${targetLabel}...`);

  try {
    const payload = isSpecificBrand ? { brand: brandName!.trim() } : {};
    const startRes = await apiClient.post("/migration/export/start", payload);
    const jobId = startRes.data?.data?.jobId;

    if (!jobId) {
      throw new Error("Failed to start CSV export job");
    }

    const startedAt = Date.now();

    while (Date.now() - startedAt < EXPORT_MAX_WAIT_MS) {
      await new Promise((resolve) => setTimeout(resolve, EXPORT_POLL_INTERVAL_MS));

      const statusRes = await apiClient.get(`/migration/export/status/${jobId}`);
      const jobData = statusRes.data?.data;

      if (!jobData) {
        throw new Error("Invalid export status response");
      }

      if (typeof jobData.progress === "number" && jobData.progress > 0 && jobData.state !== "completed") {
        const stageLabel =
          jobData.progress >= 90
            ? "Preparing download"
            : jobData.progress >= 75
            ? "Formatting CSV file"
            : "Exporting products";
        toast.loading(`${stageLabel} for ${targetLabel} (${jobData.progress}%)...`, { id: toastId });
      }

      if (jobData.state === "completed") {
        const downloadUrl: string | undefined = jobData.result?.downloadUrl;
        const filename: string =
          jobData.result?.filename ||
          (isSpecificBrand
            ? `store4riders_${brandName!.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/(^_|_$)/g, "")}_products.csv`
            : "store4riders_products.csv");

        if (!downloadUrl) {
          throw new Error("Export completed without a download URL");
        }

        await triggerFileDownload(downloadUrl, filename);
        toast.success(`Downloaded CSV for ${targetLabel}!`, { id: toastId });
        return;
      }

      if (jobData.state === "failed") {
        throw new Error(jobData.failedReason || "CSV export job failed");
      }
    }

    throw new Error("CSV export timed out while waiting for background worker");
  } catch (err: any) {
    toast.error(err.response?.data?.error || err.message || "Failed to export CSV", { id: toastId });
  }
}
