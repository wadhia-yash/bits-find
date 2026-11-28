/**
 * Item photos in the same bucket and path layout firebase/repo.ts uses, so
 * storage.rules keep applying to anything read through the Firebase SDK.
 */

import type { Env } from './env';
import { google } from './google';

export type ImageType = 'image/jpeg' | 'image/png' | 'image/webp';

/** Trust the bytes, not the client's content type. */
export function sniffImage(b: Uint8Array): ImageType | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  const ascii = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/**
 * Uploads with a Firebase download token and returns the same kind of URL
 * getDownloadURL() hands the app today.
 */
export async function uploadObject(
  env: Env,
  path: string,
  bytes: Uint8Array,
  contentType: ImageType,
): Promise<string> {
  const bucket = env.FIREBASE_STORAGE_BUCKET;
  const token = crypto.randomUUID();
  const metadata = { name: path, contentType, metadata: { firebaseStorageDownloadTokens: token } };

  // multipart/related: JSON metadata first, then the bytes.
  const boundary = `bts-${crypto.randomUUID()}`;
  const enc = new TextEncoder();
  const head = enc.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`,
  );
  const tail = enc.encode(`\r\n--${boundary}--`);
  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head, 0);
  body.set(bytes, head.length);
  body.set(tail, head.length + bytes.length);

  const res = await google(
    env,
    `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=multipart`,
    { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body },
  );
  if (!res.ok) throw new Error(`Storage upload failed (${res.status}): ${await res.text()}`);

  return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=${token}`;
}
