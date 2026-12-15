import { createHash } from 'node:crypto';
import type { ArtifactReceipt } from '../contract/evidence';

export function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
    .join(',')}}`;
}

export function sha256(value: string | Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

export function stableId(prefix: string, parts: unknown[]): string {
  const safePrefix = prefix.replace(/[^a-z0-9-]/gi, '-').toLowerCase();
  return `${safePrefix}-${sha256(stableJson(parts)).slice(0, 32)}`;
}

function safeFlatKvsKey(prefix: string, digest: string, extension: string): string {
  const safePrefix =
    prefix
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'artifact';
  const safeDigest = digest
    .toLowerCase()
    .replace(/[^a-f0-9]/g, '')
    .slice(0, 64);
  const safeExtension = extension
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 8);
  if (safeDigest.length < 16 || !safeExtension)
    throw new TypeError('Artifact digest or extension is invalid.');
  const key = `${safePrefix}-${safeDigest}.${safeExtension}`;
  if (key.length > 100) throw new TypeError('Artifact KVS key exceeds 100 characters.');
  return key;
}

function safeBundlePath(category: string, fileName: string): string {
  const safeCategory = category
    .split('/')
    .map((part) =>
      part
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 32),
    )
    .join('/');
  const safeName = fileName
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '-')
    .replace(/\.\.+/g, '.')
    .replace(/^[-.]+/, '')
    .slice(0, 100);
  if (
    !safeCategory ||
    safeCategory.split('/').some((part) => !part || part === '.' || part === '..') ||
    !safeName ||
    safeName.includes('..')
  )
    throw new TypeError('Bundle path is invalid.');
  return `${safeCategory}/${safeName}`;
}

export function createArtifactReceipt(input: {
  prefix: string;
  category: string;
  extension: string;
  mimeType: string;
  bytes: Uint8Array;
  visibility?: ArtifactReceipt['visibility'];
}): ArtifactReceipt {
  const digest = sha256(input.bytes);
  const fileName = `${input.prefix}-${digest}.${input.extension}`;
  const artifactId = stableId('artifact', [input.category, digest]);
  return {
    artifactId,
    kvsKey: safeFlatKvsKey(input.prefix, digest, input.extension),
    bundlePath: safeBundlePath(input.category, fileName),
    mimeType: input.mimeType,
    sha256: digest,
    byteLength: input.bytes.byteLength,
    visibility: input.visibility ?? 'private-analysis',
  };
}
