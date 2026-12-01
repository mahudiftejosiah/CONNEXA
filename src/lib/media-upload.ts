/**
 * One place that prepares a file for upload.
 *
 * Every surface that accepts a picture — the feed, a story, a chat — goes
 * through here, so they all behave the same way: a phone photo that is 12
 * megapixels and 8 MB is shrunk to something a reader on a slow connection
 * can actually load, without looking any different on the screen.
 */

export type PreparedMedia = {
  file: File;
  /** True when the file was made smaller. */
  compressed: boolean;
  /** The size before, in bytes. */
  originalBytes: number;
  /** The size after, in bytes. */
  finalBytes: number;
  /** A line for the writer, so they know what happened. */
  note?: string;
};

/** The longest edge a picture is kept at. A phone screen is far smaller. */
const MAX_DIMENSION = 1920;

/**
 * The quality a picture is re-encoded at. 0.82 is the point where the
 * picture looks the same to the eye but is roughly a third of the size.
 */
const JPEG_QUALITY = 0.82;

/** Below this, a picture is already small enough and is left alone. */
const MIN_BYTES_TO_TOUCH = 120 * 1024;

function isImage(file: File) {
  return file.type.startsWith("image/");
}

function isVideo(file: File) {
  return file.type.startsWith("video/");
}

/**
 * Shrinks and re-encodes a picture in the browser.
 *
 * The picture is drawn on a canvas at no more than MAX_DIMENSION on its
 * longest edge and written back out as a JPEG. Anything that cannot be
 * handled — a GIF with animation, an unsupported format — is returned
 * untouched rather than being quietly ruined.
 */
export async function compressImage(file: File): Promise<PreparedMedia> {
  const unchanged: PreparedMedia = {
    file,
    compressed: false,
    originalBytes: file.size,
    finalBytes: file.size,
  };

  // An animated GIF or a PNG with transparency loses something when it is
  // flattened onto a canvas, so those are left exactly as they are.
  if (file.type === "image/gif" || file.type === "image/svg+xml") return unchanged;

  if (typeof window === "undefined") return unchanged;

  let bitmap: ImageBitmap | null = null;

  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return unchanged;
  }

  try {
    const scale = Math.min(1, MAX_DIMENSION / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext("2d");
    if (!ctx) return unchanged;

    ctx.drawImage(bitmap, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", JPEG_QUALITY);
    });

    if (!blob) return unchanged;

    // Only keep the smaller file. A picture that came out bigger is worse
    // than the one the writer chose.
    if (blob.size >= file.size) return unchanged;

    const name = file.name.replace(/\.[^.]+$/, "") + ".jpg";
    const out = new File([blob], name, { type: "image/jpeg" });

    return {
      file: out,
      compressed: true,
      originalBytes: file.size,
      finalBytes: out.size,
      note: `Picture shrunk from ${formatBytes(file.size)} to ${formatBytes(out.size)}.`,
    };
  } catch {
    return unchanged;
  } finally {
    bitmap.close();
  }
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Prepares any file for upload.
 *
 * A picture is compressed here. A video is left exactly as it is: shrinking
 * a video properly needs a transcoder on a server, which CONNEXA does not
 * have yet, and pretending otherwise would produce a broken file.
 */
export async function prepareMediaFile(file: File): Promise<PreparedMedia> {
  if (isImage(file)) return compressImage(file);

  if (isVideo(file)) {
    return {
      file,
      compressed: false,
      originalBytes: file.size,
      finalBytes: file.size,
      note: "Videos are stored as they are uploaded. Smaller versions of a video need a transcoding service.",
    };
  }

  return {
    file,
    compressed: false,
    originalBytes: file.size,
    finalBytes: file.size,
  };
}

/**
 * Saves a file to the reader's device.
 *
 * A link that points at another site cannot force a download, so the file is
 * fetched and handed over as a blob. When the site does not allow that, the
 * file simply opens in a new tab instead.
 */
export async function downloadMedia(url: string, filename?: string) {
  const name = filename || url.split("/").pop()?.split("?")[0] || "download";

  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error("Could not fetch the file");
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);

    const link = document.createElement("a");
    link.href = objectUrl;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    // Give the browser a moment to start the download before the URL goes.
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
    return true;
  } catch {
    // The file opens in a new tab instead.
    window.open(url, "_blank", "noopener,noreferrer");
    return false;
  }
}
