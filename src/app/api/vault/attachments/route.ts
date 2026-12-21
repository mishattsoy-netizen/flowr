import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { getVault } from '@/lib/vault/service';
import {
  AttachmentError,
  cleanupTempAttachments,
  readAttachmentBytes,
  resolveVaultRel,
  storeAttachment,
} from '@/lib/vault/attachments';
import { MAX_ATTACHMENT_BYTES } from '@/lib/attachments/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function json(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

/** POST /api/vault/attachments — multipart upload (`file`, `temp=1`). */
export async function POST(req: Request): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return json({ error: 'No vault is open.' }, 400);
    const form = await req.formData();
    const file = form.get('file');
    if (!file || typeof file === 'string') return json({ error: 'No file was uploaded.' }, 400);
    const temp = form.get('temp') === '1' || form.get('temp') === 'true';
    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.length > MAX_ATTACHMENT_BYTES) {
      return json({ error: `File is too large — max ${Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024))} MB.` }, 413);
    }
    const attachment = await storeAttachment(svc.vaultDir, { name: file.name || 'file', bytes }, { temp });
    return json({ attachment });
  } catch (err) {
    if (err instanceof AttachmentError) return json({ error: err.message }, err.status);
    return json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
}

/** GET /api/vault/attachments?path=assets/chat/<id>.<ext> — serve a stored attachment inline. */
export async function GET(req: Request): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return json({ error: 'No vault is open.' }, 400);
    const rel = new URL(req.url).searchParams.get('path') || '';
    if (!rel) return json({ error: 'path is required.' }, 400);
    const abs = resolveVaultRel(svc.vaultDir, rel);
    const { bytes, mime } = await readAttachmentBytes(svc.vaultDir, rel);
    const inline = mime.startsWith('image/') || mime === 'application/pdf' || mime.startsWith('video/') || mime.startsWith('audio/') || mime.startsWith('text/') || mime === 'application/json';
    const headers: Record<string, string> = {
      'Content-Type': mime === 'application/octet-stream' ? mime : `${mime}${mime.startsWith('text/') || mime === 'application/json' ? '; charset=utf-8' : ''}`,
      'Content-Length': String(bytes.length),
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${path.basename(rel).replace(/"/g, '')}"`,
    };
    return new Response(new Uint8Array(bytes), { status: 200, headers });
  } catch (err) {
    if (err instanceof AttachmentError) return json({ error: err.message }, err.status);
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') return json({ error: 'Attachment not found.' }, 404);
    return json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
}

/** DELETE /api/vault/attachments/temp — clear temporary chat attachments. */
export async function DELETE(): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return json({ error: 'No vault is open.' }, 400);
    const removed = await cleanupTempAttachments(svc.vaultDir);
    return json({ ok: true, removed });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
}

export async function HEAD(req: Request): Promise<Response> {
  try {
    const svc = await getVault();
    if (!svc) return new Response(null, { status: 400 });
    const rel = new URL(req.url).searchParams.get('path') || '';
    if (!rel) return new Response(null, { status: 400 });
    const abs = resolveVaultRel(svc.vaultDir, rel);
    const st = await fs.stat(abs);
    return new Response(null, {
      status: 200,
      headers: { 'Content-Length': String(st.size), 'Cache-Control': 'private, max-age=3600' },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
