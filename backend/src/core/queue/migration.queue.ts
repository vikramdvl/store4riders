import { Queue } from "bullmq";
import { logger } from "../utils/logger";
import { getQueueRedisConnection } from "./redis-connection";

export interface MigrationJobData {
  filePath?: string;
  s3Key?: string;
  fileName?: string;
  adminId: string;
}

export interface ExportCsvJobData {
  brand?: string;
  adminId: string;
}

export interface PreviewCsvJobData {
  s3Key: string;
  fileName?: string;
  adminId: string;
}

export const migrationQueue = new Queue("migrationQueue", {
  connection: getQueueRedisConnection(),
});

export async function addMigrationJob(dataOrFilePath: string | MigrationJobData, maybeAdminId?: string) {
  try {
    const jobData: MigrationJobData = typeof dataOrFilePath === "string"
      ? { filePath: dataOrFilePath, adminId: maybeAdminId || "admin" }
      : dataOrFilePath;

    const job = await migrationQueue.add("migrateCSV", jobData, {
      attempts: 1, // We don't want to auto-retry massive imports on failure without user intervention
      removeOnComplete: { count: 100 },
      removeOnFail: { count: 100 },
    });
    logger.info(`Migration job added to queue with ID: ${job.id}`);
    return job;
  } catch (error) {
    logger.error("Failed to add migration job to queue", error);
    throw error;
  }
}

export async function addExportCsvJob(data: ExportCsvJobData) {
  try {
    const job = await migrationQueue.add("exportCSV", data, {
      attempts: 1,
      removeOnComplete: { count: 100 },
      removeOnFail: { count: 100 },
    });
    logger.info(`CSV export job added to queue with ID: ${job.id}`);
    return job;
  } catch (error) {
    logger.error("Failed to add CSV export job to queue", error);
    throw error;
  }
}

export async function addPreviewCsvJob(data: PreviewCsvJobData) {
  try {
    const job = await migrationQueue.add("previewCSV", data, {
      attempts: 1,
      removeOnComplete: { count: 10, age: 3600 },
      removeOnFail: { count: 20, age: 3600 },
    });
    logger.info(`CSV preview job added to queue with ID: ${job.id}`);
    return job;
  } catch (error) {
    logger.error("Failed to add CSV preview job to queue", error);
    throw error;
  }
}

export async function getMigrationJob(jobId: string) {
  return await migrationQueue.getJob(jobId);
}
