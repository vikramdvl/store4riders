import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { ReelVideoModal } from "../ReelVideoModal";
import { IInstagramReel } from "@store4riders/shared-types";

// Mock IntersectionObserver & scrollTo for jsdom
let observerInstances: MockIntersectionObserver[] = [];

class MockIntersectionObserver {
  callback: IntersectionObserverCallback;
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    observerInstances.push(this);
  }
}

beforeEach(() => {
  observerInstances = [];
  vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
  Element.prototype.scrollTo = vi.fn() as any;
  HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
  HTMLMediaElement.prototype.pause = vi.fn();
  HTMLMediaElement.prototype.load = vi.fn();
});

const uploadReel: IInstagramReel = {
  id: "upload-1",
  title: "Direct MP4 Reel",
  thumbnailUrl: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/reel-1.webp",
  videoType: "upload",
  videoUrl: "https://instagram.fbom19-6.fna.fbcdn.net/o1/v/t2/f2/m86/sample.mp4",
  instagramUrl: "https://www.instagram.com/reel/DgVB8UTzZWh/",
  views: "5K",
  likes: "200",
  order: 1,
  isActive: true,
};

async function renderModal(props: React.ComponentProps<typeof ReelVideoModal>) {
  let result!: ReturnType<typeof render>;
  await act(async () => {
    result = render(<ReelVideoModal {...props} />);
  });
  return result;
}

describe("ReelVideoModal Native Player & Responsive Layering Suite", () => {
  it("renders native <video> player with Instagram-style controls and no iframe", async () => {
    await renderModal({
      isOpen: true,
      onClose: vi.fn(),
      activeReel: uploadReel,
      reels: [uploadReel],
      onSelectReel: vi.fn(),
    });

    const videoEl = document.body.querySelector("video");
    expect(videoEl).not.toBeNull();
    expect(videoEl?.getAttribute("src")).toBe(uploadReel.videoUrl);
    expect(document.body.querySelector("iframe")).toBeNull();

    // Native Instagram-style controls
    expect(screen.getByText("5K")).toBeInTheDocument();
    expect(screen.getByText("200")).toBeInTheDocument();
    expect(screen.getByText("Direct MP4 Reel")).toBeInTheDocument();
  });

  it("sets mobile-safe DOM attributes (defaultMuted, muted, playsinline, webkit-playsinline) on mount", async () => {
    await renderModal({
      isOpen: true,
      onClose: vi.fn(),
      activeReel: uploadReel,
      reels: [uploadReel],
      onSelectReel: vi.fn(),
    });

    const videoEl = document.body.querySelector("video") as HTMLVideoElement;
    expect(videoEl).not.toBeNull();
    expect(videoEl.muted).toBe(true);
    expect(videoEl.defaultMuted).toBe(true);
    expect(videoEl.getAttribute("playsinline")).toBe("true");
    expect(videoEl.getAttribute("webkit-playsinline")).toBe("true");
  });

  it("automatically falls back to backend reel-video proxy, calls load() and play(), and shows Retry + Instagram link only if proxy also fails", async () => {
    await renderModal({
      isOpen: true,
      onClose: vi.fn(),
      activeReel: uploadReel,
      reels: [uploadReel],
      onSelectReel: vi.fn(),
    });

    const videoEl = document.body.querySelector("video") as HTMLVideoElement;
    expect(videoEl).not.toBeNull();
    vi.mocked(HTMLMediaElement.prototype.load).mockClear();
    vi.mocked(HTMLMediaElement.prototype.play).mockClear();

    // First error: should switch to backend proxy URL, reload and retry playback
    await act(async () => {
      fireEvent.error(videoEl);
    });
    expect(videoEl.getAttribute("src")).toContain("/homepage/reel-video/upload-1");
    expect(HTMLMediaElement.prototype.load).toHaveBeenCalledTimes(1);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
    expect(screen.queryByText("Video stream unavailable for this reel.")).not.toBeInTheDocument();

    // Second error (proxy also failed): should show fallback message, Retry button, and Instagram link
    await act(async () => {
      fireEvent.error(videoEl);
    });
    expect(screen.getByText("Video stream unavailable for this reel.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Retry Playback/i })).toBeInTheDocument();
    const igLink = screen.getByRole("link", { name: /Watch on Instagram/i });
    expect(igLink).toHaveAttribute("href", uploadReel.instagramUrl);
  });

  it("does not reset currentTime or reload video when toggling mute/unmute", async () => {
    await renderModal({
      isOpen: true,
      onClose: vi.fn(),
      activeReel: uploadReel,
      reels: [uploadReel],
      onSelectReel: vi.fn(),
    });

    const videoEl = document.body.querySelector("video") as HTMLVideoElement;
    Object.defineProperty(videoEl, "readyState", { value: 4, configurable: true });
    videoEl.currentTime = 5.5;
    await act(async () => {
      fireEvent.playing(videoEl);
    });

    vi.mocked(HTMLMediaElement.prototype.load).mockClear();
    const muteButton = screen.getByTitle("Unmute audio");
    await act(async () => {
      fireEvent.click(muteButton);
    });

    expect(videoEl.muted).toBe(false);
    expect(videoEl.currentTime).toBe(5.5);
    expect(HTMLMediaElement.prototype.load).not.toHaveBeenCalled();
  });

  it("does not force-mute the user's sound preference on transient AbortError, only on NotAllowedError", async () => {
    await renderModal({
      isOpen: true,
      onClose: vi.fn(),
      activeReel: uploadReel,
      reels: [uploadReel],
      onSelectReel: vi.fn(),
    });

    const videoEl = document.body.querySelector("video") as HTMLVideoElement;
    // Unmute first
    await act(async () => {
      fireEvent.click(screen.getByTitle("Unmute audio"));
    });
    expect(videoEl.muted).toBe(false);

    // Pause then tap play with AbortError -> must stay unmuted
    Object.defineProperty(videoEl, "paused", { value: true, configurable: true });
    const abortErr = Object.assign(new Error("interrupted"), { name: "AbortError" });
    vi.mocked(HTMLMediaElement.prototype.play).mockRejectedValueOnce(abortErr);

    await act(async () => {
      fireEvent.click(videoEl.parentElement!);
    });
    expect(videoEl.muted).toBe(false);

    // Tap play with NotAllowedError -> must force mute and retry play
    const notAllowedErr = Object.assign(new Error("autoplay blocked"), { name: "NotAllowedError" });
    vi.mocked(HTMLMediaElement.prototype.play)
      .mockRejectedValueOnce(notAllowedErr)
      .mockResolvedValueOnce(undefined);

    await act(async () => {
      fireEvent.click(videoEl.parentElement!);
    });
    expect(videoEl.muted).toBe(true);
    expect(screen.getByTitle("Unmute audio")).toBeInTheDocument();
  });

  it("tapping play on an errored direct video switches to backend proxy fallback first", async () => {
    await renderModal({
      isOpen: true,
      onClose: vi.fn(),
      activeReel: uploadReel,
      reels: [uploadReel],
      onSelectReel: vi.fn(),
    });

    const videoEl = document.body.querySelector("video") as HTMLVideoElement;
    Object.defineProperty(videoEl, "paused", { value: true, configurable: true });
    Object.defineProperty(videoEl, "error", { value: { code: 2 }, configurable: true });
    vi.mocked(HTMLMediaElement.prototype.load).mockClear();
    vi.mocked(HTMLMediaElement.prototype.play).mockClear();

    await act(async () => {
      fireEvent.click(videoEl.parentElement!);
    });

    expect(videoEl.getAttribute("src")).toContain("/homepage/reel-video/upload-1");
    expect(HTMLMediaElement.prototype.load).toHaveBeenCalledTimes(1);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });

  it("shows Watch on Instagram without a misleading Retry Playback button for embed-only reels", async () => {
    const embedOnlyReel: IInstagramReel = {
      id: "embed-1",
      title: "Collab Embed Reel",
      thumbnailUrl: "https://d2zuvpvc0pfkya.cloudfront.net/uploads/reel-embed.webp",
      videoType: "embed",
      videoUrl: "https://www.instagram.com/reel/DgW4PCkNsFN/",
      instagramUrl: "https://www.instagram.com/reel/DgW4PCkNsFN/",
      order: 1,
      isActive: true,
    };

    await renderModal({
      isOpen: true,
      onClose: vi.fn(),
      activeReel: embedOnlyReel,
      reels: [embedOnlyReel],
      onSelectReel: vi.fn(),
    });

    expect(document.body.querySelector("video")).toBeNull();
    expect(screen.getByText("This reel is available to watch on Instagram.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Retry Playback/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Watch on Instagram/i })).toHaveAttribute(
      "href",
      embedOnlyReel.instagramUrl
    );
  });

  it("renders via portal into document.body with z-[9999] above Navbar and accessible close buttons for mobile, tablet, and desktop", async () => {
    const onClose = vi.fn();

    await act(async () => {
      render(
        <div className="overflow-hidden relative z-10">
          <ReelVideoModal
            isOpen={true}
            onClose={onClose}
            activeReel={uploadReel}
            reels={[uploadReel]}
            onSelectReel={vi.fn()}
          />
        </div>
      );
    });

    const dialog = screen.getByRole("dialog");
    expect(dialog.parentElement).toBe(document.body);
    expect(dialog.className).toContain("z-[9999]");

    const inFrameClose = screen.getByLabelText("Close Reels Modal");
    const overlayClose = screen.getByLabelText("Close Reels Modal (Overlay)");

    expect(inFrameClose).toBeInTheDocument();
    expect(overlayClose).toBeInTheDocument();

    fireEvent.click(inFrameClose);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("opens directly on the clicked reel without flashing or autoplaying the first reel and keeps one IntersectionObserver instance across swipes", async () => {
    const secondReel: IInstagramReel = {
      ...uploadReel,
      id: "upload-2",
      title: "Second Clicked Reel",
      videoUrl: "https://instagram.fbom19-6.fna.fbcdn.net/o1/v/t2/f2/m86/second.mp4",
      order: 2,
    };

    await renderModal({
      isOpen: true,
      onClose: vi.fn(),
      activeReel: secondReel,
      reels: [uploadReel, secondReel],
      onSelectReel: vi.fn(),
    });

    const videos = Array.from(document.body.querySelectorAll("video"));
    expect(videos).toHaveLength(2);
    // First reel must NOT have autoplay active when second reel was clicked
    expect(videos[0].hasAttribute("autoplay")).toBe(false);
    expect(videos[1].hasAttribute("autoplay")).toBe(true);

    const initialObserverCount = observerInstances.length;
    const prevBtn = screen.getAllByRole("button", { name: "Previous Reel" })[0];
    await act(async () => {
      fireEvent.click(prevBtn);
    });
    // IntersectionObserver should NOT be torn down and recreated on swipe
    expect(observerInstances.length).toBe(initialObserverCount);
  });
});
