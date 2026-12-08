import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  detectImageMagicBytes,
  MAX_OFFICIAL_IMAGE_BYTES,
  MAX_OFFICIAL_IMAGES_PER_POST,
} from '../src/utils/nexusLogic.ts';

export const OFFICIAL_STORAGE_BUCKET =
  process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'nexusfit-community-posts';

const LOCAL_BUCKET_ROOT = process.env.VERCEL
  ? path.join(os.tmpdir(), 'nexusfit-storage', OFFICIAL_STORAGE_BUCKET)
  : path.resolve(process.cwd(), 'storage', OFFICIAL_STORAGE_BUCKET);

export interface UploadedOfficialMedia {
  imageUrl: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  driver: 'supabase' | 'local_bucket';
}

export interface StorageDiagnostics {
  bucket: string;
  driver: 'supabase' | 'local_bucket';
  supabaseConfigured: boolean;
  isolatedFromMetaMuse: true;
  maxFileSizeMb: number;
  maxImagesPerPost: number;
}

export function getSupabaseApiConfig(): {
  url: string;
  serviceRoleKey: string;
  bucket: string;
} | null {
  return getSupabaseStorageConfig();
}

function getSupabaseStorageConfig(): {
  url: string;
  serviceRoleKey: string;
  bucket: string;
} | null {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, '');
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return {
      url,
      serviceRoleKey,
      bucket: OFFICIAL_STORAGE_BUCKET,
    };
  } catch {
    return null;
  }
}

export function getStorageDiagnostics(): StorageDiagnostics {
  const sb = getSupabaseStorageConfig();
  return {
    bucket: OFFICIAL_STORAGE_BUCKET,
    driver: sb ? 'supabase' : 'local_bucket',
    supabaseConfigured: Boolean(sb),
    isolatedFromMetaMuse: true,
    maxFileSizeMb: Math.round(MAX_OFFICIAL_IMAGE_BYTES / (1024 * 1024)),
    maxImagesPerPost: MAX_OFFICIAL_IMAGES_PER_POST,
  };
}

let supabaseBucketVerified = false;

async function ensureSupabaseBucketExists(cfg: {
  url: string;
  serviceRoleKey: string;
  bucket: string;
}): Promise<void> {
  if (supabaseBucketVerified) return;

  const checkResp = await fetch(
    `${cfg.url}/storage/v1/bucket/${encodeURIComponent(cfg.bucket)}`,
    {
      headers: {
        Authorization: `Bearer ${cfg.serviceRoleKey}`,
        apikey: cfg.serviceRoleKey,
      },
    }
  );

  if (checkResp.ok) {
    supabaseBucketVerified = true;
    return;
  }

  const createResp = await fetch(`${cfg.url}/storage/v1/bucket`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.serviceRoleKey}`,
      apikey: cfg.serviceRoleKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      id: cfg.bucket,
      name: cfg.bucket,
      public: true,
      file_size_limit: MAX_OFFICIAL_IMAGE_BYTES,
      allowed_mime_types: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'],
    }),
  });

  if (!createResp.ok && createResp.status !== 409) {
    const errText = await createResp.text().catch(() => '');
    throw new Error(
      `Falha ao preparar bucket Supabase "${cfg.bucket}" (${createResp.status}): ${errText.slice(0, 180)}`
    );
  }
  supabaseBucketVerified = true;
}

function sanitizePostId(rawPostId: string): string {
  const cleaned = rawPostId.trim();
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(cleaned)) {
    throw new Error('Identificador de publicação inválido para armazenamento.');
  }
  return cleaned;
}

function decodeBase64Payload(raw: string): Buffer {
  const stripped = raw.replace(/^data:[^;]+;base64,/i, '').trim();
  if (!stripped) {
    throw new Error('Arquivo de imagem vazio.');
  }
  return Buffer.from(stripped, 'base64');
}

export async function uploadOfficialPostImages(
  postId: string,
  files: Array<{ fileName: string; base64Data: string }>
): Promise<UploadedOfficialMedia[]> {
  const safePostId = sanitizePostId(postId);

  if (!Array.isArray(files) || files.length === 0) {
    throw new Error('Selecione ao menos uma fotografia para enviar.');
  }
  if (files.length > MAX_OFFICIAL_IMAGES_PER_POST) {
    throw new Error(
      `Máximo de ${MAX_OFFICIAL_IMAGES_PER_POST} fotografias por publicação oficial.`
    );
  }

  const supabaseCfg = getSupabaseStorageConfig();
  if (supabaseCfg) {
    await ensureSupabaseBucketExists(supabaseCfg);
  } else {
    await fs.mkdir(LOCAL_BUCKET_ROOT, { recursive: true });
  }

  const uploaded: UploadedOfficialMedia[] = [];

  for (let idx = 0; idx < files.length; idx++) {
    const item = files[idx];
    const buffer = decodeBase64Payload(item.base64Data);

    if (buffer.byteLength === 0 || buffer.byteLength > MAX_OFFICIAL_IMAGE_BYTES) {
      throw new Error(
        `A imagem "${item.fileName}" excede o limite de 5 MB ou está corrompida.`
      );
    }

    const magic = detectImageMagicBytes(new Uint8Array(buffer));
    if (!magic.valid || !magic.ext || !magic.mime) {
      throw new Error(
        `Formato não permitido para "${item.fileName}". Envie apenas JPEG, PNG, WebP ou GIF válidos.`
      );
    }

    const randomHex = crypto.randomBytes(6).toString('hex');
    const safeFileName = `img_${Date.now()}_${idx}_${randomHex}.${magic.ext}`;
    const storagePath = `${safePostId}/${safeFileName}`;

    if (supabaseCfg) {
      const uploadResp = await fetch(
        `${supabaseCfg.url}/storage/v1/object/${encodeURIComponent(
          supabaseCfg.bucket
        )}/${storagePath}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${supabaseCfg.serviceRoleKey}`,
            apikey: supabaseCfg.serviceRoleKey,
            'Content-Type': magic.mime,
            'x-upsert': 'true',
          },
          body: new Uint8Array(buffer),
        }
      );

      if (!uploadResp.ok) {
        const errBody = await uploadResp.text().catch(() => '');
        throw new Error(
          `Erro ao enviar imagem para Supabase Storage (${uploadResp.status}): ${errBody.slice(0, 180)}`
        );
      }

      const publicUrl = `${supabaseCfg.url}/storage/v1/object/public/${encodeURIComponent(
        supabaseCfg.bucket
      )}/${storagePath}`;

      uploaded.push({
        imageUrl: publicUrl,
        storagePath,
        mimeType: magic.mime,
        sizeBytes: buffer.byteLength,
        driver: 'supabase',
      });
    } else {
      const postDir = path.resolve(LOCAL_BUCKET_ROOT, safePostId);
      if (!postDir.startsWith(LOCAL_BUCKET_ROOT + path.sep)) {
        throw new Error('Caminho de armazenamento inválido.');
      }
      await fs.mkdir(postDir, { recursive: true });
      const targetFile = path.resolve(postDir, safeFileName);
      if (!targetFile.startsWith(postDir + path.sep)) {
        throw new Error('Nome de arquivo inválido.');
      }
      await fs.writeFile(targetFile, buffer);

      uploaded.push({
        imageUrl: `/api/community-media/${encodeURIComponent(safePostId)}/${encodeURIComponent(
          safeFileName
        )}`,
        storagePath,
        mimeType: magic.mime,
        sizeBytes: buffer.byteLength,
        driver: 'local_bucket',
      });
    }
  }

  return uploaded;
}

export async function deleteOfficialPostMedia(
  storagePaths: string[]
): Promise<{ deletedCount: number }> {
  if (!Array.isArray(storagePaths) || storagePaths.length === 0) {
    return { deletedCount: 0 };
  }

  const safePaths = storagePaths
    .map((p) => String(p || '').trim())
    .filter((p) => /^[a-zA-Z0-9_-]{3,80}\/[a-zA-Z0-9._-]{4,120}$/.test(p));

  if (safePaths.length === 0) return { deletedCount: 0 };

  const supabaseCfg = getSupabaseStorageConfig();
  if (supabaseCfg) {
    const resp = await fetch(
      `${supabaseCfg.url}/storage/v1/object/${encodeURIComponent(supabaseCfg.bucket)}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${supabaseCfg.serviceRoleKey}`,
          apikey: supabaseCfg.serviceRoleKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ prefixes: safePaths }),
      }
    );
    if (!resp.ok) {
      return { deletedCount: 0 };
    }
    return { deletedCount: safePaths.length };
  }

  let deletedCount = 0;
  for (const relPath of safePaths) {
    const absPath = path.resolve(LOCAL_BUCKET_ROOT, relPath);
    if (!absPath.startsWith(LOCAL_BUCKET_ROOT + path.sep)) {
      continue;
    }
    try {
      await fs.unlink(absPath);
      deletedCount++;
    } catch {
      // Ignore already-deleted files
    }
  }
  return { deletedCount };
}

export async function readLocalCommunityMedia(
  rawPostId: string,
  rawFileName: string
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  if (
    !/^[a-zA-Z0-9_-]{3,80}$/.test(rawPostId) ||
    !/^[a-zA-Z0-9._-]{4,120}$/.test(rawFileName)
  ) {
    return null;
  }

  const resolvedPath = path.resolve(LOCAL_BUCKET_ROOT, rawPostId, rawFileName);
  if (!resolvedPath.startsWith(LOCAL_BUCKET_ROOT + path.sep)) {
    return null;
  }

  try {
    const buffer = await fs.readFile(resolvedPath);
    const magic = detectImageMagicBytes(new Uint8Array(buffer));
    if (!magic.valid || !magic.mime) {
      return null;
    }
    return { buffer, mimeType: magic.mime };
  } catch {
    return null;
  }
}

function sanitizeStudentUid(rawUid: string): string {
  const cleaned = rawUid.trim();
  if (!/^[a-zA-Z0-9_-]{3,128}$/.test(cleaned)) {
    throw new Error('Identificador de aluno inválido para armazenamento.');
  }
  return cleaned;
}

export async function uploadEvolutionPhoto(
  studentUid: string,
  file: { fileName: string; base64Data: string }
): Promise<{
  photoUrl: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  driver: 'supabase' | 'local_bucket';
}> {
  const safeUid = sanitizeStudentUid(studentUid);
  const buffer = decodeBase64Payload(file.base64Data);

  if (buffer.byteLength === 0 || buffer.byteLength > MAX_OFFICIAL_IMAGE_BYTES) {
    throw new Error(
      `A fotografia "${file.fileName}" excede o limite de 5 MB ou está corrompida.`
    );
  }

  const magic = detectImageMagicBytes(new Uint8Array(buffer));
  if (!magic.valid || !magic.ext || !magic.mime) {
    throw new Error(
      `Formato não permitido para "${file.fileName}". Envie apenas JPEG, PNG, WebP ou GIF válidos.`
    );
  }

  const randomHex = crypto.randomBytes(6).toString('hex');
  const safeFileName = `evo_${Date.now()}_${randomHex}.${magic.ext}`;
  const storagePath = `evolution/${safeUid}/${safeFileName}`;
  const protectedRouteUrl = `/api/central/photos/${encodeURIComponent(safeUid)}/${encodeURIComponent(
    safeFileName
  )}`;

  const supabaseCfg = getSupabaseStorageConfig();
  if (supabaseCfg) {
    await ensureSupabaseBucketExists(supabaseCfg);
    const uploadResp = await fetch(
      `${supabaseCfg.url}/storage/v1/object/${encodeURIComponent(
        supabaseCfg.bucket
      )}/${storagePath}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${supabaseCfg.serviceRoleKey}`,
          apikey: supabaseCfg.serviceRoleKey,
          'Content-Type': magic.mime,
          'x-upsert': 'true',
        },
        body: new Uint8Array(buffer),
      }
    );

    if (!uploadResp.ok) {
      const errBody = await uploadResp.text().catch(() => '');
      throw new Error(
        `Erro ao enviar foto de evolução (${uploadResp.status}): ${errBody.slice(0, 180)}`
      );
    }

    return {
      photoUrl: protectedRouteUrl,
      storagePath,
      mimeType: magic.mime,
      sizeBytes: buffer.byteLength,
      driver: 'supabase',
    };
  }

  const studentDir = path.resolve(LOCAL_BUCKET_ROOT, 'evolution', safeUid);
  if (!studentDir.startsWith(path.resolve(LOCAL_BUCKET_ROOT, 'evolution') + path.sep)) {
    throw new Error('Caminho de armazenamento inválido.');
  }
  await fs.mkdir(studentDir, { recursive: true });
  const targetFile = path.resolve(studentDir, safeFileName);
  if (!targetFile.startsWith(studentDir + path.sep)) {
    throw new Error('Nome de arquivo inválido.');
  }
  await fs.writeFile(targetFile, buffer);

  return {
    photoUrl: protectedRouteUrl,
    storagePath,
    mimeType: magic.mime,
    sizeBytes: buffer.byteLength,
    driver: 'local_bucket',
  };
}

export async function readEvolutionPhoto(
  rawStudentUid: string,
  rawFileName: string
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  if (
    !/^[a-zA-Z0-9_-]{3,128}$/.test(rawStudentUid) ||
    !/^[a-zA-Z0-9._-]{4,120}$/.test(rawFileName)
  ) {
    return null;
  }

  const supabaseCfg = getSupabaseStorageConfig();
  if (supabaseCfg) {
    const storagePath = `evolution/${rawStudentUid}/${rawFileName}`;
    try {
      const resp = await fetch(
        `${supabaseCfg.url}/storage/v1/object/${encodeURIComponent(
          supabaseCfg.bucket
        )}/${storagePath}`,
        {
          headers: {
            Authorization: `Bearer ${supabaseCfg.serviceRoleKey}`,
            apikey: supabaseCfg.serviceRoleKey,
          },
        }
      );
      if (!resp.ok) return null;
      const arr = new Uint8Array(await resp.arrayBuffer());
      const magic = detectImageMagicBytes(arr);
      if (!magic.valid || !magic.mime) return null;
      return { buffer: Buffer.from(arr), mimeType: magic.mime };
    } catch {
      return null;
    }
  }

  const baseDir = path.resolve(LOCAL_BUCKET_ROOT, 'evolution');
  const resolvedPath = path.resolve(baseDir, rawStudentUid, rawFileName);
  if (!resolvedPath.startsWith(baseDir + path.sep)) {
    return null;
  }

  try {
    const buffer = await fs.readFile(resolvedPath);
    const magic = detectImageMagicBytes(new Uint8Array(buffer));
    if (!magic.valid || !magic.mime) {
      return null;
    }
    return { buffer, mimeType: magic.mime };
  } catch {
    return null;
  }
}

export async function deleteEvolutionPhoto(storagePath: string): Promise<boolean> {
  const clean = String(storagePath || '').trim();
  if (!/^evolution\/[a-zA-Z0-9_-]{3,128}\/[a-zA-Z0-9._-]{4,120}$/.test(clean)) {
    return false;
  }

  const supabaseCfg = getSupabaseStorageConfig();
  if (supabaseCfg) {
    const resp = await fetch(
      `${supabaseCfg.url}/storage/v1/object/${encodeURIComponent(supabaseCfg.bucket)}`,
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${supabaseCfg.serviceRoleKey}`,
          apikey: supabaseCfg.serviceRoleKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ prefixes: [clean] }),
      }
    );
    return resp.ok;
  }

  const absPath = path.resolve(LOCAL_BUCKET_ROOT, clean);
  if (!absPath.startsWith(path.resolve(LOCAL_BUCKET_ROOT, 'evolution') + path.sep)) {
    return false;
  }
  try {
    await fs.unlink(absPath);
    return true;
  } catch {
    return false;
  }
}

export async function uploadProfileAvatar(
  userUid: string,
  file: { fileName: string; base64Data: string }
): Promise<{
  photoUrl: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  driver: 'supabase' | 'local_bucket';
}> {
  const safeUid = sanitizeStudentUid(userUid);
  const buffer = decodeBase64Payload(file.base64Data);

  if (buffer.byteLength === 0 || buffer.byteLength > MAX_OFFICIAL_IMAGE_BYTES) {
    throw new Error(
      `A imagem "${file.fileName}" excede o limite de 5 MB ou está corrompida.`
    );
  }

  const magic = detectImageMagicBytes(new Uint8Array(buffer));
  if (!magic.valid || !magic.ext || !magic.mime) {
    throw new Error(
      `Formato não permitido para "${file.fileName}". Envie apenas JPEG, PNG, WebP ou GIF válidos.`
    );
  }

  const randomHex = crypto.randomBytes(6).toString('hex');
  const safeFileName = `avatar_${Date.now()}_${randomHex}.${magic.ext}`;
  const storagePath = `avatars/${safeUid}/${safeFileName}`;

  const supabaseCfg = getSupabaseStorageConfig();
  if (supabaseCfg) {
    await ensureSupabaseBucketExists(supabaseCfg);
    const uploadResp = await fetch(
      `${supabaseCfg.url}/storage/v1/object/${encodeURIComponent(
        supabaseCfg.bucket
      )}/${storagePath}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${supabaseCfg.serviceRoleKey}`,
          apikey: supabaseCfg.serviceRoleKey,
          'Content-Type': magic.mime,
          'x-upsert': 'true',
        },
        body: new Uint8Array(buffer),
      }
    );

    if (!uploadResp.ok) {
      const errBody = await uploadResp.text().catch(() => '');
      throw new Error(
        `Erro ao enviar foto de perfil (${uploadResp.status}): ${errBody.slice(0, 180)}`
      );
    }

    const publicUrl = `${supabaseCfg.url}/storage/v1/object/public/${encodeURIComponent(
      supabaseCfg.bucket
    )}/${storagePath}`;

    return {
      photoUrl: publicUrl,
      storagePath,
      mimeType: magic.mime,
      sizeBytes: buffer.byteLength,
      driver: 'supabase',
    };
  }

  const avatarDir = path.resolve(LOCAL_BUCKET_ROOT, 'avatars', safeUid);
  if (!avatarDir.startsWith(path.resolve(LOCAL_BUCKET_ROOT, 'avatars') + path.sep)) {
    throw new Error('Caminho de armazenamento inválido.');
  }
  await fs.mkdir(avatarDir, { recursive: true });
  const targetFile = path.resolve(avatarDir, safeFileName);
  if (!targetFile.startsWith(avatarDir + path.sep)) {
    throw new Error('Nome de arquivo inválido.');
  }
  await fs.writeFile(targetFile, buffer);

  return {
    photoUrl: `/api/profile-avatars/${encodeURIComponent(safeUid)}/${encodeURIComponent(
      safeFileName
    )}`,
    storagePath,
    mimeType: magic.mime,
    sizeBytes: buffer.byteLength,
    driver: 'local_bucket',
  };
}

export async function readLocalProfileAvatar(
  rawUid: string,
  rawFileName: string
): Promise<{ buffer: Buffer; mimeType: string } | null> {
  if (
    !/^[a-zA-Z0-9_-]{3,128}$/.test(rawUid) ||
    !/^[a-zA-Z0-9._-]{4,120}$/.test(rawFileName)
  ) {
    return null;
  }

  const baseDir = path.resolve(LOCAL_BUCKET_ROOT, 'avatars');
  const resolvedPath = path.resolve(baseDir, rawUid, rawFileName);
  if (!resolvedPath.startsWith(baseDir + path.sep)) {
    return null;
  }

  try {
    const buffer = await fs.readFile(resolvedPath);
    const magic = detectImageMagicBytes(new Uint8Array(buffer));
    if (!magic.valid || !magic.mime) {
      return null;
    }
    return { buffer, mimeType: magic.mime };
  } catch {
    return null;
  }
}


