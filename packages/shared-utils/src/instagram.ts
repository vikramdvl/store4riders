/**
 * Shared Instagram URL and media stream helpers.
 */

const INSTAGRAM_SHORTCODE_REGEX = /instagram\.com\/(?:reel|reels|p)\/([^/?#&]+)/i;
const DIRECT_VIDEO_EXT_REGEX = /\.(mp4|webm|mov)(\?.*)?$/i;

/**
 * Extracts the Instagram reel or post shortcode from a permalink URL.
 */
export function extractInstagramShortcode(url?: string | null): string | null {
  if (!url) return null;
  const match = url.match(INSTAGRAM_SHORTCODE_REGEX);
  return match?.[1] ?? null;
}

/**
 * Builds the official Instagram embed URL for a reel or post permalink.
 */
export function getInstagramEmbedUrl(url?: string | null): string | null {
  const shortcode = extractInstagramShortcode(url);
  if (!shortcode) return null;
  return `https://www.instagram.com/reel/${shortcode}/embed/`;
}

/**
 * Returns true if the URL points to a direct playable video stream rather than an HTML page.
 */
export function isDirectVideoUrl(url?: string | null): boolean {
  if (!url) return false;
  return (
    DIRECT_VIDEO_EXT_REGEX.test(url) ||
    url.includes(".mp4") ||
    url.includes("fbcdn.net/o1/v/t2/f2")
  );
}
