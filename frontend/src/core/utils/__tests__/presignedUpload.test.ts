import { describe, it, expect, vi, beforeEach } from "vitest";

const postMock = vi.fn();
const putMock = vi.fn();

vi.mock("axios", () => ({
  default: {
    put: (...args: any[]) => putMock(...args),
  },
}));

vi.mock("../../api/client", () => ({
  apiClient: {
    post: (...args: any[]) => postMock(...args),
  },
}));

import { uploadImageToS3 } from "../imageCompressor";
import { uploadVideoToS3 } from "../videoUploader";

describe("presigned upload helpers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    putMock.mockResolvedValue({ status: 200 });
  });

  it("uploadImageToS3 uploads to signed S3 URL and returns backend CloudFront publicUrl", async () => {
    const signedUrl =
      "https://store4riders.s3.ap-south-2.amazonaws.com/uploads/1797764297470-helmet.webp?X-Amz-Signature=sig1";
    const cdnUrl = "https://cdn.example.com/uploads/1797764297470-helmet.webp";
    postMock.mockResolvedValueOnce({ data: { data: { url: signedUrl, publicUrl: cdnUrl } } });

    const file = new File(["img"], "helmet.webp", { type: "image/webp" });
    const result = await uploadImageToS3(file);

    expect(putMock).toHaveBeenCalledWith(signedUrl, file, {
      headers: { "Content-Type": "image/webp" },
    });
    expect(result).toBe(cdnUrl);
  });

  it("uploadImageToS3 falls back to CloudFront rewrite if older backend omits publicUrl", async () => {
    const signedUrl =
      "https://store4riders.s3.ap-south-2.amazonaws.com/uploads/1797764297470-helmet.webp?X-Amz-Signature=sig2";
    postMock.mockResolvedValueOnce({ data: { data: { url: signedUrl } } });

    const file = new File(["img"], "helmet.webp", { type: "image/webp" });
    const result = await uploadImageToS3(file);

    expect(result).toBe("https://d2zuvpvc0pfkya.cloudfront.net/uploads/1797764297470-helmet.webp");
  });

  it("uploadVideoToS3 returns publicUrl when present and CloudFront fallback otherwise", async () => {
    const signedUrl =
      "https://store4riders.s3.ap-south-2.amazonaws.com/uploads/1797764297470-reel.mp4?X-Amz-Signature=sig3";
    postMock.mockResolvedValueOnce({
      data: {
        data: {
          url: signedUrl,
          publicUrl: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1797764297470-reel.mp4",
        },
      },
    });

    const videoFile = new File(["vid"], "reel.mp4", { type: "video/mp4" });
    expect(await uploadVideoToS3(videoFile)).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1797764297470-reel.mp4"
    );

    postMock.mockResolvedValueOnce({ data: { data: { url: signedUrl } } });
    expect(await uploadVideoToS3(videoFile)).toBe(
      "https://d2zuvpvc0pfkya.cloudfront.net/uploads/1797764297470-reel.mp4"
    );
  });
});
