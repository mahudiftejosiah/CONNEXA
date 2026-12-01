"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { X, Download, ZoomIn, ZoomOut, RotateCcw } from "lucide-react";
import { downloadMedia } from "@/lib/media-upload";

export type ViewerMedia = {
  url: string;
  kind: "image" | "video";
  name?: string | null;
};

interface MediaViewerProps {
  media: ViewerMedia | null;
  onClose: () => void;
}

/**
 * The one place a picture or a video is opened full screen.
 *
 * It is used by the feed, the chat and the reels, so they all behave the
 * same way: the picture stays inside CONNEXA, it can be zoomed, the video
 * has the normal playback controls, and there is always a download button
 * for the reader who wants the file.
 */
export function MediaViewer({ media, onClose }: MediaViewerProps) {
  const [zoom, setZoom] = useState(1);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragging = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  const close = useCallback(() => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setFailed(false);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!media) return;

    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") close();
      if (e.key === "+" || e.key === "=") setZoom((z) => Math.min(4, z + 0.5));
      if (e.key === "-") setZoom((z) => Math.max(1, z - 0.5));
      if (e.key === "0") {
        setZoom(1);
        setOffset({ x: 0, y: 0 });
      }
    }

    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";

    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [media, close]);

  if (!media) return null;

  async function handleDownload() {
    if (!media) return;
    setSaving(true);
    await downloadMedia(media.url, media.name ?? undefined);
    setSaving(false);
  }

  function onPointerDown(e: React.PointerEvent) {
    if (zoom <= 1) return;
    dragging.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  }

  function onPointerMove(e: React.PointerEvent) {
    const start = dragging.current;
    if (!start) return;
    setOffset({
      x: start.ox + (e.clientX - start.x),
      y: start.oy + (e.clientY - start.y),
    });
  }

  function onPointerUp() {
    dragging.current = null;
  }

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/92 flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label={media.kind === "image" ? "Picture" : "Video"}
      onClick={(e) => {
        // A click on the empty space closes it; a click on the file does not.
        if (e.target === e.currentTarget) close();
      }}
    >
      {/* The bar along the top */}
      <div className="flex items-center gap-2 px-4 py-3 text-white">
        <p className="text-sm font-medium truncate flex-1 min-w-0">
          {media.name || (media.kind === "image" ? "Picture" : "Video")}
        </p>

        {media.kind === "image" && (
          <>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(1, z - 0.5))}
              disabled={zoom <= 1}
              className="p-2 rounded-xl hover:bg-white/10 disabled:opacity-30"
              aria-label="Zoom out"
            >
              <ZoomOut className="w-5 h-5" />
            </button>
            <span className="text-xs tabular-nums w-10 text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(4, z + 0.5))}
              className="p-2 rounded-xl hover:bg-white/10"
              aria-label="Zoom in"
            >
              <ZoomIn className="w-5 h-5" />
            </button>
            {zoom > 1 && (
              <button
                type="button"
                onClick={() => {
                  setZoom(1);
                  setOffset({ x: 0, y: 0 });
                }}
                className="p-2 rounded-xl hover:bg-white/10"
                aria-label="Reset the zoom"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </>
        )}

        <button
          type="button"
          onClick={() => void handleDownload()}
          disabled={saving}
          className="p-2 rounded-xl hover:bg-white/10 disabled:opacity-40"
          aria-label="Save this file"
          title="Save to this device"
        >
          <Download className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={close}
          className="p-2 rounded-xl hover:bg-white/10"
          aria-label="Close"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* The file itself */}
      <div
        className="flex-1 min-h-0 flex items-center justify-center overflow-hidden p-4"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {failed ? (
          <p className="text-white/80 text-sm">That file could not be opened.</p>
        ) : media.kind === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={media.url}
            alt={media.name || "Picture"}
            className="max-w-full max-h-full object-contain select-none"
            style={{
              transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})`,
              transition: dragging.current ? "none" : "transform 150ms ease-out",
              cursor: zoom > 1 ? "grab" : "default",
            }}
            onLoadStart={() => setLoading(true)}
            onLoad={() => setLoading(false)}
            onError={() => {
              setLoading(false);
              setFailed(true);
            }}
          />
        ) : (
          <video
            src={media.url}
            controls
            playsInline
            autoPlay
            className="max-w-full max-h-full bg-black"
            onLoadStart={() => setLoading(true)}
            onLoadedData={() => setLoading(false)}
            onError={() => {
              setLoading(false);
              setFailed(true);
            }}
          />
        )}

        {loading && !failed && (
          <div className="absolute pointer-events-none">
            <div className="w-10 h-10 rounded-full border-4 border-white/25 border-t-white animate-spin" />
          </div>
        )}
      </div>
    </div>
  );
}
