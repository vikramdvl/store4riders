import {
  addExportCsvJob,
  addMigrationJob,
  addPreviewCsvJob,
  MigrationJobData,
} from "../../core/queue/migration.queue";
import { getMigrationPresignedUrl, getS3Stream } from "../../core/storage/s3";
import { AppError } from "../../core/errors/AppError";
import csv from "csv-parser";
import { Readable } from "stream";
import { ProductRepository } from "../product/product.repository";
import {
  buildCsvMigrationPreview,
  createCsvImageUrlFormatter,
  getCsvColumnValue,
  ICsvMigrationPreviewReport,
} from "../../core/utils/csvMigrationHelper";

export class MigrationService {
  /**
   * Generates a pre-signed S3 upload URL for direct browser CSV upload
   */
  static async getPresignedUploadUrl(fileName: string, fileType = "text/csv") {
    if (!fileName) {
      throw new AppError("File name is required", 400);
    }
    if (!fileName.toLowerCase().endsWith(".csv")) {
      throw new AppError("Only CSV files are allowed", 400);
    }
    return await getMigrationPresignedUrl(fileName, fileType);
  }

  /**
   * Starts a background migration job for a given CSV file (via S3 or local path)
   */
  static async startCsvMigration(
    pathOrData: string | MigrationJobData,
    adminId?: string
  ) {
    let jobData: MigrationJobData;

    if (typeof pathOrData === "string") {
      jobData = { filePath: pathOrData, adminId: adminId || "admin" };
    } else {
      jobData = pathOrData;
    }

    if (!jobData.filePath && !jobData.s3Key) {
      throw new AppError("Either filePath or s3Key must be provided", 400);
    }

    // Add job to BullMQ
    const job = await addMigrationJob(jobData);

    return {
      jobId: job.id,
      message: "Migration job added successfully. Processing in background.",
    };
  }

  private static clearedCompletedJobs = new Set<string>();

  static async getJobStatus(jobId: string) {
    const { getMigrationJob } = await import("../../core/queue/migration.queue");
    const job = await getMigrationJob(jobId);
    
    if (!job) {
      throw new AppError("Job not found", 404);
    }
    
    const state = await job.getState();
    const progress = job.progress;

    if (
      state === "completed" &&
      job.name !== "previewCSV" &&
      job.name !== "exportCSV" &&
      !MigrationService.clearedCompletedJobs.has(String(job.id))
    ) {
      MigrationService.clearedCompletedJobs.add(String(job.id));
      try {
        const redisCache = await import("../../core/cache/redis");
        await redisCache.clearProductCaches();
        if (typeof redisCache.clearBrandCaches === "function") {
          await redisCache.clearBrandCaches();
        }
        const { CategoryService } = await import("../category/category.service");
        if (typeof CategoryService?.invalidateCache === "function") {
          await CategoryService.invalidateCache();
        }
      } catch {
        // Non-blocking cache eviction in API process
      }
    }
    
    return {
      jobId: job.id,
      state,
      progress,
      result: job.returnvalue || null,
      failedReason: job.failedReason || null
    };
  }

  /**
   * Starts a background CSV export job (all products or filtered by brand)
   */
  static async startCsvExport(params: { brand?: string; adminId: string }) {
    const cleanBrand =
      typeof params.brand === "string" && params.brand.trim() && params.brand.trim() !== "all"
        ? params.brand.trim()
        : undefined;

    const job = await addExportCsvJob({
      brand: cleanBrand,
      adminId: params.adminId || "admin",
    });

    return {
      jobId: job.id,
      message: "CSV export job added successfully. Generating in background.",
    };
  }

  /**
   * Returns status and download URL for an async CSV export job
   */
  static async getExportJobStatus(jobId: string) {
    const { getMigrationJob } = await import("../../core/queue/migration.queue");
    const job = await getMigrationJob(jobId);

    if (!job || job.name !== "exportCSV") {
      throw new AppError("Export job not found", 404);
    }

    const state = await job.getState();
    const progress = job.progress;
    const rawResult = job.returnvalue || null;
    const result =
      rawResult && !rawResult.downloadUrl && rawResult.localFilePath
        ? { ...rawResult, downloadUrl: `/migration/export/download/${job.id}` }
        : rawResult;

    return {
      jobId: job.id,
      state,
      progress,
      result,
      failedReason: job.failedReason || null,
    };
  }

  /**
   * Resolves a locally staged CSV export file for Admin-authenticated download
   */
  static async getExportFileForDownload(jobId: string): Promise<{ filePath: string; filename: string }> {
    const { getMigrationJob } = await import("../../core/queue/migration.queue");
    const { getLocalCsvExportDir } = await import("../../core/storage/s3");
    const path = await import("path");
    const fs = await import("fs");

    const job = await getMigrationJob(jobId);
    if (!job || job.name !== "exportCSV") {
      throw new AppError("Export job not found", 404);
    }

    const result = job.returnvalue as { localFilePath?: string; filename?: string } | null;
    if (!result?.localFilePath) {
      throw new AppError("Local export file is not available for this job", 404);
    }

    const exportRoot = path.resolve(getLocalCsvExportDir());
    const resolvedFile = path.resolve(result.localFilePath);
    if (!resolvedFile.startsWith(exportRoot + path.sep)) {
      throw new AppError("Invalid export file path", 403);
    }
    if (!fs.existsSync(resolvedFile)) {
      throw new AppError("Export file has expired or been removed", 404);
    }

    return {
      filePath: resolvedFile,
      filename: result.filename || "store4riders_products.csv",
    };
  }

  /**
   * Starts a background CSV dry-run preview job for a large CSV staged on S3
   */
  static async startCsvPreview(params: {
    s3Key: string;
    fileName?: string;
    adminId?: string;
  }) {
    if (!params.s3Key || !params.s3Key.startsWith("migrations/") || params.s3Key.includes("..")) {
      throw new AppError("Invalid migration S3 key", 400);
    }
    if (params.fileName && !params.fileName.toLowerCase().endsWith(".csv")) {
      throw new AppError("Only CSV files are allowed", 400);
    }

    const job = await addPreviewCsvJob({
      s3Key: params.s3Key,
      fileName: params.fileName,
      adminId: params.adminId || "admin",
    });

    return {
      jobId: job.id,
      status: "queued",
      message: "CSV preview started in background.",
    };
  }

  /**
   * Parses and validates a CSV file in dry-run mode against existing MongoDB products
   * without mutating any data, returning exact creations, updates, variant patches, and skips.
   */
  static async previewCsvMigration(source: {
    buffer?: Buffer;
    s3Key?: string;
  }): Promise<ICsvMigrationPreviewReport> {
    let stream: NodeJS.ReadableStream;

    if (source.buffer) {
      if (source.buffer.length === 0) {
        throw new AppError("Uploaded CSV file is empty", 400);
      }
      stream = Readable.from(source.buffer);
    } else if (source.s3Key) {
      if (!source.s3Key.startsWith("migrations/") || source.s3Key.includes("..")) {
        throw new AppError("Invalid migration S3 key", 400);
      }
      stream = await getS3Stream(source.s3Key);
    } else {
      throw new AppError("Either CSV file or s3Key must be provided", 400);
    }

    let detectedHeaders: string[] = [];
    const allRows: Record<string, any>[] = [];

    await new Promise<void>((resolve, reject) => {
      stream
        .pipe(
          csv({
            mapHeaders: ({ header }) => header.trim().replace(/^\ufeff/, ""),
          })
        )
        .on("headers", (headers: string[]) => {
          detectedHeaders = headers.filter((h) => Boolean(h && h.trim().length > 0));
        })
        .on("data", (row: Record<string, any>) => {
          const hasAnyValue = Object.values(row).some(
            (v) => v !== undefined && v !== null && String(v).trim() !== ""
          );
          if (hasAnyValue) {
            allRows.push(row);
          }
        })
        .on("end", resolve)
        .on("error", reject);
    });

    if (detectedHeaders.length === 0 && allRows.length > 0) {
      detectedHeaders = Object.keys(allRows[0]).filter((h) => Boolean(h && h.trim().length > 0));
    }

    if (allRows.length === 0) {
      throw new AppError("CSV file contains no data rows", 400);
    }

    const candidateSkus = new Set<string>();
    for (const row of allRows) {
      const sku = getCsvColumnValue(row, ["sku", "\ufeffsku"]);
      if (sku && sku.toLowerCase() !== "sku") candidateSkus.add(sku);
      const oldSku = getCsvColumnValue(row, ["old_sku", "oldsku"]);
      if (oldSku) candidateSkus.add(oldSku);
      const parentSku = getCsvColumnValue(row, ["parent_sku", "parentsku"]);
      if (parentSku) candidateSkus.add(parentSku);
      const variationsStr = getCsvColumnValue(row, ["configurable_variations"]);
      if (variationsStr) {
        if (variationsStr.includes("sku=")) {
          const matches = variationsStr.match(/sku=([^,|]+)/g);
          matches?.forEach((m) => {
            const childSku = m.split("=")[1]?.trim();
            if (childSku) candidateSkus.add(childSku);
          });
        } else {
          variationsStr
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
            .forEach((childSku) => candidateSkus.add(childSku));
        }
      }
    }

    const { existingRoots, existingVariantParents } =
      await ProductRepository.findMigrationPreviewCandidates(Array.from(candidateSkus));

    let existingBrands: Array<{ _id?: unknown; name?: string; slug?: string; aliases?: string[]; isDeleted?: boolean }> | undefined;
    let existingCategories: Array<{ slug?: string; name?: string; isDeleted?: boolean }> | undefined;
    try {
      const [{ BrandModel }, { CategoryModel }] = await Promise.all([
        import("../brand/brand.model"),
        import("../category/category.model"),
      ]);
      if (typeof BrandModel?.find === "function") {
        existingBrands = (await BrandModel.find({}).select("_id name slug aliases isDeleted").lean().exec()) as any[];
      }
      if (typeof CategoryModel?.find === "function") {
        existingCategories = (await CategoryModel.find({}).select("slug name isDeleted").lean().exec()) as any[];
      }
    } catch {
      // Non-blocking in isolated unit tests
    }

    return buildCsvMigrationPreview({
      allRows,
      headers: detectedHeaders,
      existingRoots,
      existingVariantParents,
      existingBrands,
      existingCategories,
      formatImageUrl: createCsvImageUrlFormatter(),
    });
  }
}
