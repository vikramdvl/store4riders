import { describe, it, expect, vi, beforeEach } from "vitest";
import { MigrationService } from "../migration.service";
import { ProductRepository } from "../../product/product.repository";

vi.mock("../../product/product.repository", () => ({
  ProductRepository: {
    findMigrationPreviewCandidates: vi.fn(),
  },
}));

const mockAddExportCsvJob = vi.fn();
const mockAddPreviewCsvJob = vi.fn();
const mockGetMigrationJob = vi.fn();
vi.mock("../../../core/queue/migration.queue", () => ({
  addMigrationJob: vi.fn(),
  addExportCsvJob: (...args: any[]) => mockAddExportCsvJob(...args),
  addPreviewCsvJob: (...args: any[]) => mockAddPreviewCsvJob(...args),
  getMigrationJob: (...args: any[]) => mockGetMigrationJob(...args),
}));

describe("MigrationService.previewCsvMigration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("streams BOM CSV buffer, extracts parent/child/rename SKUs, and builds dry-run preview without DB writes", async () => {
    vi.mocked(ProductRepository.findMigrationPreviewCandidates).mockResolvedValue({
      existingRoots: [
        { sku: "OLD-HELMET", name: "Existing Helmet", basePrice: 4500, qty: 4, status: "published" },
      ],
      existingVariantParents: [],
    });

    const csvContent = [
      "\ufeffsku,old_sku,name,product_type,price,qty,weight,configurable_variations",
      'NEW-HELMET,OLD-HELMET,"",simple,,12,1.6,""',
      'CONF-JACKET,,"Alpine Jacket",configurable,0,,"","sku=CONF-BLK-M,color=Black,size=M,price=6999,qty=4"',
    ].join("\n");

    const report = await MigrationService.previewCsvMigration({
      buffer: Buffer.from(csvContent, "utf-8"),
    });

    expect(ProductRepository.findMigrationPreviewCandidates).toHaveBeenCalledTimes(1);
    const queriedSkus = vi.mocked(ProductRepository.findMigrationPreviewCandidates).mock.calls[0][0];
    expect(queriedSkus).toEqual(
      expect.arrayContaining(["NEW-HELMET", "OLD-HELMET", "CONF-JACKET", "CONF-BLK-M"])
    );

    expect(report.summary.updateCount).toBe(1);
    expect(report.summary.createCount).toBe(1);
    expect(report.summary.skipCount).toBe(0);
    expect(report.rows.find((r) => r.sku === "NEW-HELMET")?.changes).toEqual(
      expect.arrayContaining(["sku: OLD-HELMET → NEW-HELMET", "qty: 4 → 12"])
    );
  });

  it("rejects empty buffers and path-traversal S3 keys", async () => {
    await expect(
      MigrationService.previewCsvMigration({ buffer: Buffer.from("", "utf-8") })
    ).rejects.toThrow("empty");

    await expect(
      MigrationService.previewCsvMigration({ s3Key: "migrations/../secrets.csv" })
    ).rejects.toThrow("Invalid migration S3 key");

    await expect(MigrationService.previewCsvMigration({})).rejects.toThrow(
      "Either CSV file or s3Key must be provided"
    );
  });
});

describe("MigrationService async CSV export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("normalizes 'all' brand to undefined and enqueues exportCSV job", async () => {
    mockAddExportCsvJob.mockResolvedValue({ id: "export-job-1" });

    const res = await MigrationService.startCsvExport({ brand: "all", adminId: "admin_1" });

    expect(mockAddExportCsvJob).toHaveBeenCalledWith({
      brand: undefined,
      adminId: "admin_1",
    });
    expect(res.jobId).toBe("export-job-1");
  });

  it("rejects getExportJobStatus when job does not exist or is not an exportCSV job", async () => {
    mockGetMigrationJob.mockResolvedValue({ id: "mig-1", name: "migrateCSV" });

    await expect(MigrationService.getExportJobStatus("mig-1")).rejects.toThrow("Export job not found");
  });

  it("returns export job status and downloadUrl when completed", async () => {
    mockGetMigrationJob.mockResolvedValue({
      id: "export-job-2",
      name: "exportCSV",
      progress: 100,
      returnvalue: {
        success: true,
        downloadUrl: "https://example.s3.amazonaws.com/exports/test.csv",
        filename: "store4riders_rynox_products.csv",
      },
      failedReason: null,
      getState: vi.fn().mockResolvedValue("completed"),
    });

    const status = await MigrationService.getExportJobStatus("export-job-2");
    expect(status.state).toBe("completed");
    expect(status.result.downloadUrl).toBe("https://example.s3.amazonaws.com/exports/test.csv");
  });

  it("synthesizes authenticated /migration/export/download/:jobId URL when localFilePath fallback is used", async () => {
    mockGetMigrationJob.mockResolvedValue({
      id: "export-job-3",
      name: "exportCSV",
      progress: 100,
      returnvalue: {
        success: true,
        downloadUrl: "",
        localFilePath: "/tmp/store4riders-exports/123-products.csv",
        filename: "store4riders_products.csv",
      },
      failedReason: null,
      getState: vi.fn().mockResolvedValue("completed"),
    });

    const status = await MigrationService.getExportJobStatus("export-job-3");
    expect(status.state).toBe("completed");
    expect(status.result.downloadUrl).toBe("/migration/export/download/export-job-3");
  });
});

describe("MigrationService async CSV preview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("enqueues previewCSV job for valid S3 key and fileName", async () => {
    mockAddPreviewCsvJob.mockResolvedValue({ id: "preview-job-1" });

    const res = await MigrationService.startCsvPreview({
      s3Key: "migrations/1700000-catalog.csv",
      fileName: "catalog.csv",
      adminId: "admin_1",
    });

    expect(mockAddPreviewCsvJob).toHaveBeenCalledWith({
      s3Key: "migrations/1700000-catalog.csv",
      fileName: "catalog.csv",
      adminId: "admin_1",
    });
    expect(res).toEqual({
      jobId: "preview-job-1",
      status: "queued",
      message: "CSV preview started in background.",
    });
  });

  it("rejects invalid S3 keys and non-CSV fileName in startCsvPreview", async () => {
    await expect(
      MigrationService.startCsvPreview({ s3Key: "migrations/../secret.csv" })
    ).rejects.toThrow("Invalid migration S3 key");

    await expect(
      MigrationService.startCsvPreview({ s3Key: "migrations/1-bad.xlsx", fileName: "bad.xlsx" })
    ).rejects.toThrow("Only CSV files are allowed");
  });
});
