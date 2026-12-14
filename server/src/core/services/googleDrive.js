'use strict';

/**
 * Google Drive backup & file copy — free, into the company's own Drive.
 *
 * Setup (once, in Settings → Backup): the owner creates a free OAuth client in
 * Google Cloud Console (Web application, Drive API enabled), pastes its Client
 * ID / Secret, and clicks "Connect Google Drive". We ask only for the
 * `drive.file` scope: reyOne can see and change only the files it creates.
 *
 * What is copied into "reyOne – <Company>" in that Drive:
 *   Backups/    nightly database backups (.sql.gz), the last N kept
 *   Files/      every uploaded photo, bill and attachment (once each)
 *   Documents/  final documents (quotations, invoices, …) as printable HTML
 */
const crypto = require('crypto');
const zlib = require('zlib');
const { spawn } = require('child_process');
const prisma = require('../../config/prisma');

const KEY = 'google_drive';
const SCOPES = ['https://www.googleapis.com/auth/drive.file'];
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';

// ---------- stored state ----------
async function state() {
  const row = await prisma.integration.findUnique({ where: { key: KEY } });
  return row?.data || {};
}
async function save(patch) {
  const data = { ...(await state()), ...patch };
  await prisma.integration.upsert({ where: { key: KEY }, update: { data }, create: { key: KEY, data } });
  return data;
}

// What the browser may see (never secrets or tokens).
async function status() {
  const s = await state();
  const [pendingFiles, syncedFiles] = await Promise.all([
    prisma.storedFile.count({ where: { driveId: null } }),
    prisma.storedFile.count({ where: { driveId: { not: null } } }),
  ]);
  return {
    configured: Boolean(s.clientId && s.clientSecret),
    clientId: s.clientId || '',
    connected: Boolean(s.refreshToken),
    account: s.account || null,
    folderId: s.folderId || null,
    folderUrl: s.folderId ? `https://drive.google.com/drive/folders/${s.folderId}` : null,
    auto: s.auto !== false,
    hour: Number.isInteger(s.hour) ? s.hour : 2,
    keep: s.keep || 30,
    syncFiles: s.syncFiles !== false,
    syncDocuments: s.syncDocuments !== false,
    lastRun: s.lastRun || null,
    running: Boolean(running),
    pendingFiles,
    syncedFiles,
  };
}

// ---------- OAuth ----------
const pendingStates = new Map(); // state -> { userId, at, redirectUri }

function authUrl({ clientId, redirectUri, userId }) {
  const st = crypto.randomBytes(16).toString('hex');
  pendingStates.set(st, { userId, at: Date.now(), redirectUri });
  for (const [k, v] of pendingStates) if (Date.now() - v.at > 15 * 60000) pendingStates.delete(k);
  const q = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state: st,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

async function tokenRequest(params) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error_description || json.error || `Google sign-in failed (${res.status})`);
  return json;
}

async function finishAuth(code, st) {
  const p = pendingStates.get(st);
  if (!p || Date.now() - p.at > 15 * 60000) throw new Error('This sign-in link expired. Try "Connect Google Drive" again.');
  pendingStates.delete(st);
  const s = await state();
  const tok = await tokenRequest({ code, client_id: s.clientId, client_secret: s.clientSecret, redirect_uri: p.redirectUri, grant_type: 'authorization_code' });
  if (!tok.refresh_token) throw new Error('Google did not return a long-lived token. Remove reyOne from your Google account permissions and connect again.');
  cachedAccess = { token: tok.access_token, exp: Date.now() + (tok.expires_in || 3000) * 1000 };
  await save({ refreshToken: tok.refresh_token, connectedAt: new Date().toISOString(), connectedBy: p.userId, folderId: null, subfolders: {} });
  const about = await drive('GET', `${API}/about?fields=user(emailAddress,displayName)`);
  await save({ account: about?.user?.emailAddress || null });
  await rootFolder();
}

let cachedAccess = null;
async function accessToken() {
  if (cachedAccess && cachedAccess.exp > Date.now() + 60000) return cachedAccess.token;
  const s = await state();
  if (!s.refreshToken) throw new Error('Google Drive is not connected');
  const tok = await tokenRequest({ refresh_token: s.refreshToken, client_id: s.clientId, client_secret: s.clientSecret, grant_type: 'refresh_token' });
  cachedAccess = { token: tok.access_token, exp: Date.now() + (tok.expires_in || 3000) * 1000 };
  return cachedAccess.token;
}

async function disconnect() {
  const s = await state();
  if (s.refreshToken) {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(s.refreshToken)}`, { method: 'POST' }).catch(() => {});
  }
  cachedAccess = null;
  await save({ refreshToken: null, account: null, folderId: null, subfolders: {}, documents: {} });
  await prisma.storedFile.updateMany({ where: { driveId: { not: null } }, data: { driveId: null } });
}

// ---------- Drive calls ----------
async function drive(method, url, body, headers = {}) {
  const res = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${await accessToken()}`, ...(body && !headers['content-type'] ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body && typeof body === 'object' && !Buffer.isBuffer(body) ? JSON.stringify(body) : body,
  });
  if (res.status === 204) return null;
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error?.message || `Google Drive error (${res.status})`);
  return json;
}

async function createFolder(name, parent) {
  const f = await drive('POST', `${API}/files?fields=id`, { name, mimeType: FOLDER, ...(parent ? { parents: [parent] } : {}) });
  return f.id;
}

async function folderAlive(id) {
  try {
    const f = await drive('GET', `${API}/files/${id}?fields=id,trashed`);
    return f && !f.trashed;
  } catch {
    return false;
  }
}

async function rootFolder() {
  const s = await state();
  if (s.folderId && (await folderAlive(s.folderId))) return s.folderId;
  const company = await prisma.company.findFirst({ select: { name: true } });
  const id = await createFolder(`reyOne – ${company?.name || 'Company'}`);
  await save({ folderId: id, subfolders: {} });
  return id;
}

async function subfolder(path) {
  const s = await state();
  const known = s.subfolders || {};
  if (known[path] && (await folderAlive(known[path]))) return known[path];
  const parts = path.split('/');
  const parent = parts.length > 1 ? await subfolder(parts.slice(0, -1).join('/')) : await rootFolder();
  const id = await createFolder(parts[parts.length - 1], parent);
  await save({ subfolders: { ...((await state()).subfolders || {}), [path]: id } });
  return id;
}

// Multipart upload (metadata + content). `fileId` updates an existing file.
async function upload({ name, mimeType, buffer, parent, fileId }) {
  const boundary = `rey${crypto.randomBytes(8).toString('hex')}`;
  const meta = fileId ? { name } : { name, parents: [parent] };
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`),
    buffer,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  const url = fileId ? `${UPLOAD}/${fileId}?uploadType=multipart&fields=id` : `${UPLOAD}?uploadType=multipart&fields=id`;
  return drive(fileId ? 'PATCH' : 'POST', url, body, { 'content-type': `multipart/related; boundary=${boundary}` });
}

// ---------- jobs ----------
function dumpDatabase() {
  return new Promise((resolve, reject) => {
    let url;
    try { url = new URL(process.env.DATABASE_URL); } catch { return reject(new Error('DATABASE_URL is not configured')); }
    const child = spawn('mysqldump', ['-h', url.hostname, '-P', url.port || '3306', '-u', decodeURIComponent(url.username), '--single-transaction', '--no-tablespaces', decodeURIComponent(url.pathname.slice(1))], {
      env: { ...process.env, MYSQL_PWD: decodeURIComponent(url.password) },
    });
    const gz = zlib.createGzip();
    const chunks = [];
    let err = '';
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => reject(new Error(`mysqldump unavailable: ${e.message}`)));
    child.stdout.pipe(gz);
    gz.on('data', (c) => chunks.push(c));
    gz.on('end', () => resolve(Buffer.concat(chunks)));
    child.on('close', (code) => { if (code !== 0) reject(new Error(`Database backup failed: ${err.trim().slice(0, 300)}`)); });
  });
}

async function backupDatabase(keep) {
  const parent = await subfolder('Backups');
  const buffer = await dumpDatabase();
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
  await upload({ name: `reyone-backup-${stamp}.sql.gz`, mimeType: 'application/gzip', buffer, parent });
  // Keep the newest `keep` backups.
  const list = await drive('GET', `${API}/files?q=${encodeURIComponent(`'${parent}' in parents and trashed=false`)}&orderBy=createdTime desc&fields=files(id,name)&pageSize=200`);
  for (const f of (list.files || []).slice(keep)) await drive('DELETE', `${API}/files/${f.id}`).catch(() => {});
  return buffer.length;
}

const safe = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 120);

async function syncFiles(limit = 300) {
  const files = await prisma.storedFile.findMany({ where: { driveId: null }, orderBy: { id: 'asc' }, take: limit });
  let done = 0;
  for (const f of files) {
    const m = /^data:([^;]+);base64,(.*)$/s.exec(f.data || '');
    if (!m) { await prisma.storedFile.update({ where: { id: f.id }, data: { driveId: 'skip' } }); continue; }
    const parent = await subfolder(`Files/${safe(f.entityType)}`);
    const r = await upload({ name: `${f.id}-${safe(f.name || f.caption || 'file')}`, mimeType: m[1], buffer: Buffer.from(m[2], 'base64'), parent });
    await prisma.storedFile.update({ where: { id: f.id }, data: { driveId: r.id } });
    done += 1;
  }
  return done;
}

async function syncDocuments() {
  const { getTemplate, renderDocument } = require('../constants/documentTemplates');
  const s = await state();
  const map = s.documents || {}; // docId -> { id, at }
  const docs = await prisma.generatedDocument.findMany({ where: { deletedAt: null, status: 'final' }, select: { id: true, title: true, reference: true, templateKey: true, data: true, updatedAt: true } });
  const [company, brandingRow] = await Promise.all([prisma.company.findFirst(), prisma.setting.findUnique({ where: { group_key: { group: 'documents', key: 'branding' } } })]);
  let done = 0;
  for (const d of docs) {
    const prev = map[d.id];
    if (prev && prev.at === d.updatedAt.toISOString()) continue;
    const tpl = getTemplate(d.templateKey);
    if (!tpl) continue;
    const html = renderDocument(tpl, d.data || {}, company || {}, brandingRow?.value || {});
    const parent = await subfolder(`Documents/${safe(tpl.name)}`);
    const name = `${safe(d.reference || `#${d.id}`)} - ${safe(d.title)}.html`;
    let r;
    try {
      r = await upload({ name, mimeType: 'text/html', buffer: Buffer.from(html), parent, fileId: prev?.id });
    } catch {
      r = await upload({ name, mimeType: 'text/html', buffer: Buffer.from(html), parent }); // old copy deleted in Drive
    }
    map[d.id] = { id: r.id, at: d.updatedAt.toISOString() };
    done += 1;
  }
  await save({ documents: map });
  return done;
}

let running = null;
/** Backup + copies. Returns a summary; never runs twice at once. */
function runNow(reason = 'manual') {
  if (running) return running;
  running = (async () => {
    const s = await state();
    const started = new Date();
    const result = { at: started.toISOString(), reason, ok: true, backupBytes: 0, files: 0, documents: 0, error: null };
    try {
      if (!s.refreshToken) throw new Error('Google Drive is not connected');
      result.backupBytes = await backupDatabase(s.keep || 30);
      if (s.syncFiles !== false) result.files = await syncFiles();
      if (s.syncDocuments !== false) result.documents = await syncDocuments();
    } catch (e) {
      result.ok = false;
      result.error = e.message;
    }
    result.seconds = Math.round((Date.now() - started) / 1000);
    await save({ lastRun: result });
    return result;
  })().finally(() => { running = null; });
  return running;
}

// Nightly run at the chosen hour (server time); checked every 10 minutes.
let timer = null;
function startScheduler() {
  if (timer) return;
  timer = setInterval(async () => {
    try {
      const s = await state();
      if (!s.refreshToken || s.auto === false) return;
      const hour = Number.isInteger(s.hour) ? s.hour : 2;
      const now = new Date();
      const last = s.lastRun?.at ? new Date(s.lastRun.at) : null;
      const dueToday = now.getHours() >= hour && (!last || last.toDateString() !== now.toDateString() || !s.lastRun.ok && now - last > 3 * 3600000);
      if (dueToday) await runNow('scheduled');
    } catch { /* try again next tick */ }
  }, 10 * 60000);
  timer.unref?.();
}

module.exports = { state, save, status, authUrl, finishAuth, disconnect, runNow, startScheduler, SCOPES };
