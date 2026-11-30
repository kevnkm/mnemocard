import { getFirebaseApp, isStorageConfigured } from './firebase';

export type MediaKind = 'image' | 'audio';

export type MediaErrorCode =
  | 'invalid_type'
  | 'too_large'
  | 'not_signed_in'
  | 'quota_exceeded'
  | 'upload_failed';

export class MediaUploadError extends Error {
  readonly code: MediaErrorCode;

  constructor(code: MediaErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'MediaUploadError';
    this.code = code;
  }
}

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 3 * 1024 * 1024;
export const MAX_MEDIA_SLOTS = 30;
const LOCAL_FALLBACK_MAX_BYTES = 1.5 * 1024 * 1024;
const MAX_IMAGE_DIMENSION = 1280;
const IMAGE_QUALITY = 0.85;

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  webm: 'audio/webm',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
};

function resolveMimeType(file: Blob, kind: MediaKind): string {
  const base = file.type.split(';')[0]?.trim().toLowerCase() ?? '';
  if (base.startsWith(`${kind}/`)) return base;
  if (file instanceof File) {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const inferred = MIME_BY_EXT[ext];
    if (inferred?.startsWith(`${kind}/`)) return inferred;
  }
  return '';
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image'));
    img.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

/**
 * Resizes large raster images and compresses them to WebP/JPEG before upload.
 * Animated GIFs and SVGs are kept untouched.
 */
async function prepareImage(file: Blob, mime: string): Promise<{ blob: Blob; mime: string }> {
  if (mime === 'image/gif' || mime === 'image/svg+xml') {
    return { blob: file, mime };
  }
  if (typeof document === 'undefined' || typeof URL === 'undefined') {
    return { blob: file, mime };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const { naturalWidth: w, naturalHeight: h } = img;
    if (!w || !h) return { blob: file, mime };

    const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(w, h));
    const targetW = Math.max(1, Math.round(w * scale));
    const targetH = Math.max(1, Math.round(h * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { blob: file, mime };

    ctx.drawImage(img, 0, 0, targetW, targetH);

    const webp = await canvasToBlob(canvas, 'image/webp', IMAGE_QUALITY);
    if (webp && webp.type === 'image/webp' && (scale < 1 || webp.size < file.size)) {
      return { blob: webp, mime: 'image/webp' };
    }

    const jpeg = await canvasToBlob(canvas, 'image/jpeg', IMAGE_QUALITY);
    if (jpeg && (scale < 1 || jpeg.size < file.size)) {
      return { blob: jpeg, mime: 'image/jpeg' };
    }

    return { blob: file, mime };
  } catch {
    return { blob: file, mime };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new MediaUploadError('upload_failed'));
    reader.readAsDataURL(blob);
  });
}

/** Whether a string looks like a usable image/audio URL or data URI. */
export function isValidMediaUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (/^https?:\/\/\S+$/i.test(trimmed)) return true;
  if (/^data:(image|audio)\/[^;]+;base64,/i.test(trimmed)) return true;
  if (/^\/\S+$/.test(trimmed)) return true;
  return false;
}

/**
 * Uploads an image or audio file to Firebase Storage under `users/{uid}/media/...`
 * and returns its public download URL. When Firebase Storage isn't configured
 * (local demo mode), falls back to an inline data URL.
 */
export async function uploadDeckMedia(
  file: Blob,
  kind: MediaKind,
  uid: string | null,
  onProgress?: (percent: number) => void
): Promise<string> {
  const mime = resolveMimeType(file, kind);
  if (!mime) {
    throw new MediaUploadError('invalid_type');
  }

  let payload: Blob = file;
  let finalMime = mime;

  if (kind === 'image') {
    const prepared = await prepareImage(file, mime);
    payload = prepared.blob;
    finalMime = prepared.mime;
  }

  const maxBytes = kind === 'image' ? MAX_IMAGE_BYTES : MAX_AUDIO_BYTES;
  if (payload.size > maxBytes) {
    throw new MediaUploadError('too_large');
  }

  if (!isStorageConfigured) {
    if (payload.size > LOCAL_FALLBACK_MAX_BYTES) {
      throw new MediaUploadError('too_large');
    }
    onProgress?.(100);
    return blobToDataUrl(payload);
  }

  if (!uid) {
    throw new MediaUploadError('not_signed_in');
  }

  const { getStorage, ref, listAll, uploadBytesResumable, getDownloadURL } = await import(
    'firebase/storage'
  );
  const storage = getStorage(getFirebaseApp());
  const folderRef = ref(storage, `users/${uid}/media`);

  try {
    const existing = await listAll(folderRef);
    const usedNames = new Set(existing.items.map((item) => item.name));
    let freeSlot: string | null = null;
    for (let i = 0; i < MAX_MEDIA_SLOTS; i++) {
      const candidate = `slot-${i}`;
      if (!usedNames.has(candidate)) {
        freeSlot = candidate;
        break;
      }
    }
    if (!freeSlot) {
      throw new MediaUploadError('quota_exceeded');
    }

    const storageRef = ref(storage, `users/${uid}/media/${freeSlot}`);
    const task = uploadBytesResumable(storageRef, payload, {
      contentType: finalMime,
      cacheControl: 'public, max-age=31536000, immutable',
    });

    await new Promise<void>((resolve, reject) => {
      task.on(
        'state_changed',
        (snapshot) => {
          if (snapshot.totalBytes > 0) {
            onProgress?.(Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100));
          }
        },
        (error) => reject(error),
        () => resolve()
      );
    });

    return await getDownloadURL(task.snapshot.ref);
  } catch (err) {
    if (err instanceof MediaUploadError) throw err;
    throw new MediaUploadError('upload_failed', err instanceof Error ? err.message : undefined);
  }
}

/**
 * Best-effort deletes a Firebase Storage file previously uploaded by this user
 * (e.g. when they replace or clear a media cell in the editor). External URLs
 * and files owned by other users are left untouched.
 */
export async function deleteDeckMediaIfOwned(url: string, uid: string | null): Promise<void> {
  if (!isStorageConfigured || !uid || !url) return;
  // Only attempt to delete URLs that belong to this user's Firebase Storage media prefix.
  const encodedPrefix = encodeURIComponent(`users/${uid}/media/`);
  if (!url.includes('firebasestorage.googleapis.com') || !url.includes(encodedPrefix)) {
    return;
  }
  try {
    const { getStorage, ref, deleteObject } = await import('firebase/storage');
    const storage = getStorage(getFirebaseApp());
    await deleteObject(ref(storage, url));
  } catch {
    // Ignore missing object or permission errors; never block editor actions.
  }
}
