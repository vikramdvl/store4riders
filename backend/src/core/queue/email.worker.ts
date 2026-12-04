import { Worker, Job } from "bullmq";
import { sendEmail } from "../email/ses";
import { logger } from "../utils/logger";
import { createWorkerRedisConnection } from "./redis-connection";

export const emailWorker = new Worker(
  "emailQueue",
  async (job: Job) => {
    const { to, subject, html, attachments } = job.data;
    logger.info(`Processing email job for ${to}...`);
    const parsedAttachments = attachments?.map((att: any) => ({
      filename: att.filename,
      content: att.encoding === "base64" || typeof att.content === "string"
        ? Buffer.from(att.content, "base64")
        : att.content,
      contentType: att.contentType,
      ...(att.cid ? { cid: att.cid } : {}),
    }));
    await sendEmail(to, subject, html, parsedAttachments);
  },
  {
    connection: createWorkerRedisConnection("emailWorker"),
    concurrency: 5,
    limiter: {
      max: 10,
      duration: 1000,
    },
  }
);

emailWorker.on("completed", (job: Job) => {
  logger.info(`Email job ${job.id} has completed successfully!`);
});

emailWorker.on("failed", (job: Job | undefined, err: Error) => {
  logger.error(`Email job ${job?.id} failed with reason: ${err.message}`);
});
