import 'server-only';
import { env } from '../env';
import { integrations } from '../integrations';
import { ImageConvertError, toWebp } from '../images';

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Identify an image by its magic bytes (never trust the browser's type or file name). */
export function sniffImage(b: Uint8Array): { ext: 'jpg' | 'png' | 'webp'; type: string } | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return { ext: 'png', type: 'image/png' };
  if (b.length > 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return { ext: 'webp', type: 'image/webp' };
  return null;
}

export class UploadError extends Error {}

export const MAX_VIDEO_BYTES = 15 * 1024 * 1024;
export const MAX_AUDIO_BYTES = 5 * 1024 * 1024;
export const MEDIA_TYPES = ['video/mp4', 'video/webm', 'audio/mpeg'];

/** Identify hero media by magic bytes: MP4 (ftyp box), WebM (EBML header) or MP3 (ID3 tag or MPEG frame sync). */
export function sniffMedia(b: Uint8Array): { ext: 'mp4' | 'webm' | 'mp3'; type: string; kind: 'video' | 'audio' } | null {
  if (b.length > 12 && String.fromCharCode(...b.slice(4, 8)) === 'ftyp') return { ext: 'mp4', type: 'video/mp4', kind: 'video' };
  if (b.length > 4 && b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { ext: 'webm', type: 'video/webm', kind: 'video' };
  if (b.length > 3 && b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return { ext: 'mp3', type: 'audio/mpeg', kind: 'audio' };
  if (b.length > 2 && b[0] === 0xff && (b[1]! & 0xe0) === 0xe0) return { ext: 'mp3', type: 'audio/mpeg', kind: 'audio' };
  return null;
}

/** Validate and store a public hero video (mp4/webm, 15 MB) or music track (mp3, 5 MB). Returns its /api/files URL. */
export async function storePublicMedia(file: unknown, prefix: string, kind: 'video' | 'audio'): Promise<string> {
  if (!(file instanceof File) || file.size === 0) throw new UploadError(kind === 'video' ? 'Choose a video file' : 'Choose an audio file');
  const max = kind === 'video' ? MAX_VIDEO_BYTES : MAX_AUDIO_BYTES;
  if (file.size > max) throw new UploadError(kind === 'video' ? 'Videos must be 15 MB or smaller' : 'Music must be 5 MB or smaller');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const m = sniffMedia(bytes);
  if (!m || m.kind !== kind) throw new UploadError(kind === 'video' ? 'Only MP4 or WebM videos are accepted' : 'Only MP3 audio is accepted');
  if (!/^[a-z0-9][a-z0-9/_-]{0,120}$/.test(prefix)) throw new UploadError('Invalid upload target');
  const key = `public/${prefix}-${Date.now().toString(36)}.${m.ext}`;
  await integrations.storage.put(key, bytes, m.type);
  return `/api/files/${key}`;
}

/**
 * Validate and store a public image, converted to WebP. `prefix` is e.g. "products/mruk-uk-g3500q".
 * Returns the public URL served by /api/files.
 */
export async function storePublicImage(file: unknown, prefix: string): Promise<string> {
  if (!(file instanceof File) || file.size === 0) throw new UploadError('Choose an image file');
  if (file.size > MAX_IMAGE_BYTES) throw new UploadError('Images must be 5 MB or smaller');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind) throw new UploadError('Only JPG, PNG or WebP images are accepted');
  if (!/^[a-z0-9][a-z0-9/_-]{0,120}$/.test(prefix)) throw new UploadError('Invalid upload target');
  // Every admin image is stored as WebP (rotated, metadata stripped, max 1600 px). Older JPG/PNG keys keep working.
  let webp: Uint8Array;
  try {
    webp = await toWebp(bytes);
  } catch (e) {
    throw new UploadError(e instanceof ImageConvertError ? e.message : 'This image could not be processed');
  }
  const key = `public/${prefix}-${Date.now().toString(36)}.webp`;
  await integrations.storage.put(key, webp, 'image/webp');
  return `/api/files/${key}`;
}

/** Storage keys: letters, digits, dash, underscore, dot and slash; no traversal. */
export function validKey(key: string): boolean {
  return /^[a-z0-9][a-z0-9/_.-]{0,200}$/i.test(key) && !key.includes('..') && !key.includes('//') && !key.endsWith('.type');
}

export interface AdapterStatus {
  key: string;
  name: string;
  desc: string;
  mode: 'mock' | 'live' | 'local' | 'out of scope' | 'stub';
}

/** Integration adapters as configured by environment (Settings › Integrations). */
export function adapterStatus(): AdapterStatus[] {
  return [
    { key: 'azania', name: 'Azania Bank API', desc: 'Pay Later loans (account, SMS code, limit, 1-3 months), account payments, mini app SSO', mode: env.AZANIA_ADAPTER },
    { key: 'sms', name: 'SMS gateway', desc: 'OTP codes, order and ticket messages, bulk SMS campaigns', mode: env.SMS_ADAPTER === 'mock' ? 'mock' : env.SMS_API_KEY ? 'live' : 'stub' },
    { key: 'whatsapp', name: 'WhatsApp Business', desc: 'Support chat and alerts', mode: env.WHATSAPP_ADAPTER },
    { key: 'storage', name: 'Object storage', desc: 'Product photos, contracts, invoices, ticket photos', mode: env.STORAGE_ADAPTER === 'local' ? 'local' : 'live' },
    { key: 'ai', name: 'AI assistant', desc: 'Compare verdicts and support answers from catalogue data', mode: env.AI_ADAPTER === 'anthropic' && env.ANTHROPIC_API_KEY ? 'live' : 'mock' },
    { key: 'tra', name: 'TRA EFD / VFD', desc: 'Fiscal receipts', mode: 'out of scope' },
  ];
}

export function bankMode(): 'mock' | 'live' {
  return env.AZANIA_ADAPTER;
}
