import { SESClient, SendEmailCommand, SendRawEmailCommand } from "@aws-sdk/client-ses";
import nodemailer from "nodemailer";
import { logger } from "../utils/logger";
import { AppError } from "../errors/AppError";

const REGION = (process.env.SES_REGION || process.env.AWS_REGION || "us-east-1").trim();
const RAW_FROM_EMAIL = (process.env.SES_FROM_EMAIL || "noreply@store4riders.com").trim();
export const FROM_EMAIL = RAW_FROM_EMAIL.includes("<")
  ? RAW_FROM_EMAIL
  : `Store4Riders <${RAW_FROM_EMAIL}>`;
const REPLY_TO_EMAIL = (process.env.SES_REPLY_TO || "").trim();
const RETURN_PATH_EMAIL = (process.env.SES_RETURN_PATH || "").trim();
const CONFIGURATION_SET_NAME = (process.env.SES_CONFIGURATION_SET || "").trim();
const ACCESS_KEY_ID = (process.env.SES_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID)?.trim();
const SECRET_ACCESS_KEY = (process.env.SES_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY)?.trim();

export function extractEmailAddress(formatted: string): string {
  const match = formatted.match(/<([^>]+)>/);
  return (match ? match[1] : formatted).trim().toLowerCase();
}

export function extractDomain(emailOrUrl: string): string {
  const raw = (emailOrUrl || "").trim().toLowerCase();
  if (!raw) return "";
  if (raw.includes("://")) {
    try {
      return new URL(raw).hostname.toLowerCase();
    } catch {
      return "";
    }
  }
  const addr = extractEmailAddress(raw);
  const atIdx = addr.lastIndexOf("@");
  return atIdx >= 0 ? addr.slice(atIdx + 1) : "";
}

export function getOrganizationalDomain(hostname: string): string {
  const parts = hostname.toLowerCase().trim().split(".").filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  return parts.slice(-2).join(".");
}

export function getEmailAuthConfig() {
  const fromAddress = extractEmailAddress(FROM_EMAIL);
  const fromDomain = extractDomain(fromAddress);
  const replyTo = (process.env.SES_REPLY_TO || REPLY_TO_EMAIL || "").trim();
  const returnPath = (process.env.SES_RETURN_PATH || RETURN_PATH_EMAIL || "").trim();
  const configurationSetName = (
    process.env.SES_CONFIGURATION_SET ||
    CONFIGURATION_SET_NAME ||
    ""
  ).trim();
  const unsubscribeMailto = (process.env.SES_UNSUBSCRIBE_MAILTO || "").trim();
  return {
    fromEmail: FROM_EMAIL,
    fromAddress,
    fromDomain,
    replyTo: replyTo || undefined,
    returnPath: returnPath || undefined,
    configurationSetName: configurationSetName || undefined,
    unsubscribeMailto: unsubscribeMailto || undefined,
  };
}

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

export interface SendEmailOptions {
  headers?: Record<string, string>;
  replyTo?: string;
  returnPath?: string;
  configurationSetName?: string;
}

export const sendEmail = async (
  to: string,
  subject: string,
  body: string,
  attachments?: EmailAttachment[],
  options?: SendEmailOptions
) => {
  if (!sesClient) {
    throw new AppError("AWS SES credentials are not configured", 500);
  }

  const isHtml = /<[a-z][\s\S]*>/i.test(body);
  const hasAttachments = Boolean(attachments && attachments.length > 0);
  const hasHeaders = Boolean(options?.headers && Object.keys(options.headers).length > 0);
  const effectiveReplyTo = (options?.replyTo || REPLY_TO_EMAIL || "").trim() || undefined;
  const effectiveReturnPath = (options?.returnPath || RETURN_PATH_EMAIL || "").trim() || undefined;
  const effectiveConfigSet =
    (options?.configurationSetName || CONFIGURATION_SET_NAME || "").trim() || undefined;

  if (hasAttachments || hasHeaders) {
    // When attachments or custom headers (e.g., RFC 8058 List-Unsubscribe) are present,
    // use nodemailer to construct an RFC 2822 / MIME raw message
    const mailer = nodemailer.createTransport({ streamTransport: true, buffer: true });
    const compiled = await mailer.sendMail({
      from: FROM_EMAIL,
      to,
      subject,
      html: isHtml ? body : undefined,
      text: isHtml ? body.replace(/<[^>]*>?/gm, "") : body,
      ...(effectiveReplyTo ? { replyTo: effectiveReplyTo } : {}),
      ...(hasHeaders ? { headers: options!.headers } : {}),
      ...(hasAttachments
        ? {
            attachments: attachments!.map((att) => ({
              filename: att.filename,
              content: att.content,
              contentType: att.contentType,
              encoding: att.encoding,
              ...(att.cid ? { cid: att.cid } : {}),
            })),
          }
        : {}),
    });

    const command = new SendRawEmailCommand({
      Source: FROM_EMAIL,
      Destinations: [to],
      RawMessage: { Data: compiled.message as Buffer },
      ...(effectiveConfigSet ? { ConfigurationSetName: effectiveConfigSet } : {}),
    });

    try {
      const response = await sesClient.send(command);
      logger.info(`Email${hasAttachments ? ` with ${attachments!.length} attachment(s)` : ""} sent to ${to} (MessageId: ${response.MessageId})`);
      return response;
    } catch (error) {
      logger.error(`Failed to send raw email to ${to}`, error);
      throw error;
    }
  }

  const command = new SendEmailCommand({
    Source: FROM_EMAIL,
    Destination: { ToAddresses: [to] },
    ...(effectiveReplyTo ? { ReplyToAddresses: [effectiveReplyTo] } : {}),
    ...(effectiveReturnPath ? { ReturnPath: effectiveReturnPath } : {}),
    ...(effectiveConfigSet ? { ConfigurationSetName: effectiveConfigSet } : {}),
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
