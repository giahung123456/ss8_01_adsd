import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db } from './db.js';
import { checkWeeklyQuota, getWeekRange, toMinutes } from './quota.js';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HHMM_RE = /^\d{2}:\d{2}$/;
const DIST_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
const INDEX_FILE = path.join(DIST_DIR, 'index.html');
const HOST = '0.0.0.0';
const PORT = Number(process.env.PORT) || 5191;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

const MISSING_BUILD_HTML = `<!doctype html>
<html lang="vi">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Đặt phòng họp — Chưa build giao diện</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; margin: 0; padding: 32px 16px; background: #f6f8fa; color: #1f2328; }
      main { max-width: 560px; margin: 0 auto; background: #fff; border: 1px solid #e2e4e9; border-radius: 12px; padding: 24px; }
      h1 { margin: 0 0 12px; font-size: 1.25rem; color: #b3121b; }
      p { margin: 0 0 10px; line-height: 1.5; }
      code { background: #f0f2f5; padding: 2px 6px; border-radius: 4px; }
    </style>
  </head>
  <body>
    <main>
      <h1>Giao diện chưa được build</h1>
      <p>Không tìm thấy thư mục <code>dist/</code> đã build của ứng dụng.</p>
      <p>Vui lòng chạy lệnh <code>npm run build</code> rồi khởi động lại máy chủ bằng <code>npm start</code>.</p>
    </main>
  </body>
</html>`;

const parseIsoDate = (value) => {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) return null;
  try {
    getWeekRange(value);
    return value;
  } catch {
    return null;
  }
};

const parseTimeMinutes = (value) => {
  if (typeof value !== 'string' || !TIME_HHMM_RE.test(value)) return null;
  try {
    return toMinutes(value);
  } catch {
    return null;
  }
};

const send = (response, status, body) => {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
};

const readJson = async (request) => {
  let raw = '';
  for await (const chunk of request) raw += chunk;
  return JSON.parse(raw);
};

const BOOKING_SELECT = `
  SELECT b.id, b.room_id AS roomId, r.name AS roomName, b.owner, b.title,
         b.date, b.start_time AS startTime, b.end_time AS endTime
  FROM bookings b
  JOIN rooms r ON r.id = b.room_id
`;

const hasTraversalSegment = (rawPath) => {
  if (rawPath.includes('\0') || rawPath.includes('\\')) return true;
  return rawPath.split('/').some((segment) => {
    if (segment === '..') return true;
    try {
      const decoded = decodeURIComponent(segment);
      return (
        decoded === '..' ||
        decoded.includes('/') ||
        decoded.includes('\\') ||
        decoded.includes('\0')
      );
    } catch {
      return true;
    }
  });
};

const isInsideDist = (targetPath) => {
  const relative = path.relative(DIST_DIR, targetPath);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
};

const sendStaticFile = async (response, filePath, isHead) => {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const content = await readFile(filePath);
  const headers = {
    'content-type': contentType,
    'content-length': content.byteLength,
  };
  if (ext === '.html') {
    headers['cache-control'] = 'no-cache';
  }
  response.writeHead(200, headers);
  response.end(isHead ? undefined : content);
};

const serveFrontend = async (request, response, url) => {
  const isHead = request.method === 'HEAD';
  const rawPathname = (request.url || '/').split(/[?#]/, 1)[0];
  if (hasTraversalSegment(rawPathname)) {
    response.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
    return response.end(isHead ? undefined : 'Đường dẫn không hợp lệ');
  }

  let decodedPathname;
  try {
    decodedPathname = decodeURIComponent(url.pathname);
  } catch {
    response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
    return response.end(isHead ? undefined : 'Đường dẫn không hợp lệ');
  }

  if (hasTraversalSegment(decodedPathname)) {
    response.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
    return response.end(isHead ? undefined : 'Đường dẫn không hợp lệ');
  }

  if (!existsSync(DIST_DIR) || !existsSync(INDEX_FILE)) {
    const body = Buffer.from(MISSING_BUILD_HTML, 'utf8');
    response.writeHead(503, {
      'content-type': 'text/html; charset=utf-8',
      'content-length': body.byteLength,
    });
    return response.end(isHead ? undefined : body);
  }

  const relativePath = decodedPathname.replace(/^\/+/, '');
  if (relativePath) {
    const candidatePath = path.resolve(DIST_DIR, relativePath);
    if (!isInsideDist(candidatePath)) {
      response.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
      return response.end(isHead ? undefined : 'Đường dẫn không hợp lệ');
    }
    try {
      const fileStat = await stat(candidatePath);
      if (fileStat.isFile()) {
        return await sendStaticFile(response, candidatePath, isHead);
      }
    } catch (err) {
      if (err?.code !== 'ENOENT' && err?.code !== 'ENOTDIR') {
        throw err;
      }
    }

    const ext = path.extname(relativePath).toLowerCase();
    if (ext && Object.hasOwn(MIME_TYPES, ext) && ext !== '.html') {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      return response.end(isHead ? undefined : 'Không tìm thấy tệp');
    }
  }

  return await sendStaticFile(response, INDEX_FILE, isHead);
};

createServer(async (request, response) => {
  try {
    let url;
    try {
      url = new URL(request.url || '/', 'http://localhost');
    } catch {
      return send(response, 400, { error: 'Đường dẫn không hợp lệ' });
    }
    if (request.method === 'GET' && url.pathname === '/api/rooms') {
      return send(response, 200, db.prepare('SELECT * FROM rooms').all());
    }
    if (request.method === 'GET' && url.pathname === '/api/bookings') {
      const owner = url.searchParams.get('owner');
      const baseQuery = `${BOOKING_SELECT} WHERE b.cancelled_at IS NULL`;
      const rows = owner
        ? db.prepare(`${baseQuery} AND b.owner = ? ORDER BY b.date ASC, b.start_time ASC`).all(owner)
        : db.prepare(`${baseQuery} ORDER BY b.date ASC, b.start_time ASC`).all();
      return send(response, 200, rows);
    }
    if (request.method === 'POST' && url.pathname === '/api/bookings') {
      let body;
      try {
        body = await readJson(request);
      } catch {
        return send(response, 400, { error: 'Thông tin chưa hợp lệ' });
      }
      const { roomId, owner, title, date, startTime, endTime } = body || {};
      const validDate = parseIsoDate(date);
      const startMinutes = parseTimeMinutes(startTime);
      const endMinutes = parseTimeMinutes(endTime);
      if (
        !roomId ||
        typeof owner !== 'string' ||
        !owner.trim() ||
        typeof title !== 'string' ||
        !title.trim() ||
        !validDate ||
        startMinutes === null ||
        endMinutes === null ||
        endMinutes <= startMinutes
      ) {
        return send(response, 400, { error: 'Thông tin chưa hợp lệ' });
      }
      const normalizedOwner = owner.trim();
      const normalizedTitle = title.trim();
      const clash = db
        .prepare('SELECT id FROM bookings WHERE room_id = ? AND date = ? AND cancelled_at IS NULL AND start_time < ? AND end_time > ?')
        .get(roomId, validDate, endTime, startTime);
      if (clash) return send(response, 409, { error: 'Phòng đã có người đặt trong giờ này' });
      const quota = checkWeeklyQuota(db, {
        owner: normalizedOwner,
        date: validDate,
        newDurationMinutes: endMinutes - startMinutes,
      });
      if (!quota.allowed) {
        return send(response, 400, { error: quota.error });
      }
      db.prepare('INSERT INTO bookings (room_id, owner, title, date, start_time, end_time) VALUES (?, ?, ?, ?, ?, ?)').run(
        roomId, normalizedOwner, normalizedTitle, validDate, startTime, endTime,
      );
      return send(response, 201, { ok: true });
    }
    const cancelMatch = url.pathname.match(/^\/api\/bookings\/(\d+)\/cancel$/);
    if (request.method === 'PATCH' && cancelMatch) {
      const id = Number(cancelMatch[1]);
      const result = db
        .prepare('UPDATE bookings SET cancelled_at = ? WHERE id = ? AND cancelled_at IS NULL')
        .run(new Date().toISOString(), id);
      if (result.changes === 0) {
        return send(response, 404, { error: 'Không tìm thấy' });
      }
      return send(response, 200, { ok: true });
    }
    const rescheduleMatch = url.pathname.match(/^\/api\/bookings\/(\d+)\/reschedule$/);
    if (request.method === 'PATCH' && rescheduleMatch) {
      const id = Number(rescheduleMatch[1]);
      let body;
      try {
        body = await readJson(request);
      } catch {
        return send(response, 400, { error: 'Thông tin chưa hợp lệ' });
      }
      const { startTime, endTime } = body || {};
      const startMinutes = parseTimeMinutes(startTime);
      const endMinutes = parseTimeMinutes(endTime);
      if (startMinutes === null || endMinutes === null || endMinutes <= startMinutes) {
        return send(response, 400, { error: 'Thông tin chưa hợp lệ' });
      }
      const existing = db
        .prepare('SELECT id, room_id, owner, title, date, start_time, end_time FROM bookings WHERE id = ? AND cancelled_at IS NULL')
        .get(id);
      if (!existing) {
        return send(response, 404, { error: 'Không tìm thấy' });
      }
      const clash = db
        .prepare('SELECT id FROM bookings WHERE room_id = ? AND date = ? AND cancelled_at IS NULL AND id != ? AND start_time < ? AND end_time > ?')
        .get(existing.room_id, existing.date, id, endTime, startTime);
      if (clash) {
        return send(response, 409, { error: 'Phòng đã có người đặt trong giờ này' });
      }
      const oldDurationMinutes = Math.max(0, toMinutes(existing.end_time) - toMinutes(existing.start_time));
      const quota = checkWeeklyQuota(db, {
        owner: existing.owner,
        date: existing.date,
        newDurationMinutes: endMinutes - startMinutes,
        oldDurationMinutes,
      });
      if (!quota.allowed) {
        return send(response, 400, { error: quota.error });
      }
      let newId;
      db.exec('BEGIN');
      try {
        const updated = db
          .prepare('UPDATE bookings SET cancelled_at = ? WHERE id = ? AND cancelled_at IS NULL')
          .run(new Date().toISOString(), id);
        if (updated.changes === 0) {
          db.exec('ROLLBACK');
          return send(response, 404, { error: 'Không tìm thấy' });
        }
        const inserted = db
          .prepare('INSERT INTO bookings (room_id, owner, title, date, start_time, end_time) VALUES (?, ?, ?, ?, ?, ?)')
          .run(existing.room_id, existing.owner, existing.title, existing.date, startTime, endTime);
        newId = Number(inserted.lastInsertRowid);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      const booking = db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(newId);
      return send(response, 200, { ok: true, booking });
    }
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return send(response, 404, { error: 'Không tìm thấy' });
    }
    if (request.method === 'GET' || request.method === 'HEAD') {
      return await serveFrontend(request, response, url);
    }
    return send(response, 404, { error: 'Không tìm thấy' });
  } catch (err) {
    console.error(err);
    if (!response.headersSent) {
      return send(response, 500, { error: 'Lỗi máy chủ nội bộ' });
    }
    if (!response.writableEnded) {
      response.end();
    }
  }
}).listen(PORT, HOST, () => console.log(`API: http://localhost:${PORT} (lắng nghe trên ${HOST}:${PORT})`));
