import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { ReelVideoModal } from "../ReelVideoModal";
import { IInstagramReel } from "@store4riders/shared-types";

// Mock IntersectionObserver & scrollTo for jsdom
class MockIntersectionObserver {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
}

beforeEach(() => {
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

describe("ReelVideoModal Native Player & Responsive Layering Suite", () => {
  it("renders native <video> player with Instagram-style controls and no iframe", () => {
    render(
      <ReelVideoModal
        isOpen={true}
        onClose={vi.fn()}
        activeReel={uploadReel}
        reels={[uploadReel]}
        onSelectReel={vi.fn()}
      />
    );

    const videoEl = document.body.querySelector("video");
    expect(videoEl).not.toBeNull();
    expect(videoEl?.getAttribute("src")).toBe(uploadReel.videoUrl);
    expect(document.body.querySelector("iframe")).toBeNull();

    // Native Instagram-style controls
    expect(screen.getByText("5K")).toBeInTheDocument();
    expect(screen.getByText("200")).toBeInTheDocument();
    expect(screen.getByText("Direct MP4 Reel")).toBeInTheDocument();
  });

  it("automatically falls back to backend reel-video proxy on first <video> error, and shows Retry Playback only if proxy also fails", () => {
    render(
      <ReelVideoModal
        isOpen={true}
        onClose={vi.fn()}
        activeReel={uploadReel}
        reels={[uploadReel]}
        onSelectReel={vi.fn()}
      />
    );

    const videoEl = document.body.querySelector("video");
    expect(videoEl).not.toBeNull();

    // First error: should switch to backend proxy URL instead of failing immediately
    fireEvent.error(videoEl!);
    expect(videoEl?.getAttribute("src")).toContain("/homepage/reel-video/upload-1");
    expect(screen.queryByText("Video stream unavailable for this reel.")).not.toBeInTheDocument();

    // Second error (proxy also failed): should show fallback message
    fireEvent.error(videoEl!);
    expect(screen.getByText("Video stream unavailable for this reel.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Retry Playback/i })).toBeInTheDocument();
  });

  it("renders via portal into document.body with z-[9999] above Navbar and accessible close buttons for mobile, tablet, and desktop", () => {
    const onClose = vi.fn();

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

  it("opens directly on the clicked reel without flashing or autoplaying the first reel", () => {
    const secondReel: IInstagramReel = {
      ...uploadReel,
      id: "upload-2",
      title: "Second Clicked Reel",
      videoUrl: "https://instagram.fbom19-6.fna.fbcdn.net/o1/v/t2/f2/m86/second.mp4",
      order: 2,
    };

    render(
      <ReelVideoModal
        isOpen={true}
        onClose={vi.fn()}
        activeReel={secondReel}
        reels={[uploadReel, secondReel]}
        onSelectReel={vi.fn()}
      />
    );

    const videos = Array.from(document.body.querySelectorAll("video"));
    expect(videos).toHaveLength(2);
    // First reel must NOT have autoplay active when second reel was clicked
    expect(videos[0].hasAttribute("autoplay")).toBe(false);
    expect(videos[1].hasAttribute("autoplay")).toBe(true);
  });
});
