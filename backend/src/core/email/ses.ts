import { SESClient, SendEmailCommand, SendRawEmailCommand } from "@aws-sdk/client-ses";
import nodemailer from "nodemailer";
import { logger } from "../utils/logger";
import { AppError } from "../errors/AppError";

const REGION = (process.env.SES_REGION || process.env.AWS_REGION || "us-east-1").trim();
const RAW_FROM_EMAIL = (process.env.SES_FROM_EMAIL || "noreply@store4riders.com").trim();
export const FROM_EMAIL = RAW_FROM_EMAIL.includes("<")
  ? RAW_FROM_EMAIL
  : `Store4Riders <${RAW_FROM_EMAIL}>`;
const ACCESS_KEY_ID = (process.env.SES_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID)?.trim();
const SECRET_ACCESS_KEY = (process.env.SES_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY)?.trim();

let sesClient: SESClient | null = null;

if (ACCESS_KEY_ID && SECRET_ACCESS_KEY) {
  sesClient = new SESClient({
    region: REGION,
    credentials: {
      accessKeyId: ACCESS_KEY_ID,
      secretAccessKey: SECRET_ACCESS_KEY,
    },
  });
} else {
  logger.warn("AWS SES credentials missing. Email sending will fail if triggered.");
}

export function isEmailConfigured(): boolean {
  const accessKey = (process.env.SES_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || "").trim();
  const secretKey = (process.env.SES_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY || "").trim();
  return Boolean(accessKey && secretKey);
}

export interface EmailAttachment {
  filename: string;
  content: Buffer | string;
  contentType?: string;
  encoding?: string;
  cid?: string;
}

export const sendEmail = async (
  to: string,
  subject: string,
  body: string,
  attachments?: EmailAttachment[]
) => {
  if (!sesClient) {
    throw new AppError("AWS SES credentials are not configured", 500);
  }

  const isHtml = /<[a-z][\s\S]*>/i.test(body);

  if (attachments && attachments.length > 0) {
    // When attachments are present, use nodemailer to construct RFC 2822 / MIME raw message
    const mailer = nodemailer.createTransport({ streamTransport: true, buffer: true });
    const compiled = await mailer.sendMail({
      from: FROM_EMAIL,
      to,
      subject,
      html: isHtml ? body : undefined,
      text: isHtml ? body.replace(/<[^>]*>?/gm, "") : body,
      attachments: attachments.map((att) => ({
        filename: att.filename,
        content: att.content,
        contentType: att.contentType,
        encoding: att.encoding,
        ...(att.cid ? { cid: att.cid } : {}),
      })),
    });

    const command = new SendRawEmailCommand({
      RawMessage: { Data: compiled.message as Buffer },
    });

    try {
      const response = await sesClient.send(command);
      logger.info(`Email with ${attachments.length} attachment(s) sent to ${to} (MessageId: ${response.MessageId})`);
      return response;
    } catch (error) {
      logger.error(`Failed to send email with attachments to ${to}`, error);
      throw error;
    }
  }

  const command = new SendEmailCommand({
    Source: FROM_EMAIL,
    Destination: { ToAddresses: [to] },
    Message: {
      Subject: { Data: subject, Charset: "UTF-8" },
      Body: isHtml
        ? {
            Html: { Data: body, Charset: "UTF-8" },
            Text: { Data: body.replace(/<[^>]*>?/gm, ""), Charset: "UTF-8" },
          }
        : {
            Text: { Data: body, Charset: "UTF-8" },
          },
    },
  });

  try {
    const response = await sesClient.send(command);
    logger.info(`Email sent to ${to} (MessageId: ${response.MessageId})`);
    return response;
  } catch (error) {
    logger.error(`Failed to send email to ${to}`, error);
    throw error;
  }
};
