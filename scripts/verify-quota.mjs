import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ENTRY = path.resolve(SCRIPT_DIR, '../server/index.js');

const toMinutes = (hhmm) => {
  const [hours, minutes] = hhmm.split(':').map(Number);
  return hours * 60 + minutes;
};

const getFreePort = () =>
  new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close((err) => (err ? reject(err) : resolve(port)));
    });
  });

const activeChildren = new Set();

const startServer = async (dbPath) => {
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [SERVER_ENTRY], {
    env: {
      ...process.env,
      DB_PATH: dbPath,
      PORT: String(port),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  activeChildren.add(child);
  child.once('close', () => activeChildren.delete(child));

  let stdout = '';
  let stderr = '';

  await new Promise((resolve, reject) => {
    let settled = false;
    const finish = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve();
    };

    const timer = setTimeout(() => {
      finish(new Error(`Server không sẵn sàng sau 5 giây (port ${port}). stderr: ${stderr.trim()}`));
    }, 5000);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
      if (stdout.includes(`API: http://localhost:${port}`)) {
        finish();
      }
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    child.once('error', (err) => finish(err));
    child.once('exit', (code, signal) => {
      finish(
        new Error(
          `Server thoát sớm (code=${code}, signal=${signal}). stdout=${stdout.trim()} stderr=${stderr.trim()}`,
        ),
      );
    });
  });

  return {child, baseUrl, port};
};

const stopServer = async (child) => {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((resolve) => {
    const forceTimer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // Ignore if already exited.
      }
    }, 3000);

    child.once('close', () => {
      clearTimeout(forceTimer);
      resolve();
    });

    try {
      child.kill();
    } catch {
      clearTimeout(forceTimer);
      resolve();
    }
  });
};

const apiRequest = async (baseUrl, method, endpoint, payload) => {
  const options = {method, headers: {}};
  if (payload !== undefined) {
    options.headers['content-type'] = 'application/json';
    options.body = JSON.stringify(payload);
  }
  const response = await fetch(`${baseUrl}${endpoint}`, options);
  const text = await response.text();
  let body = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return {status: response.status, body};
};

const withDb = (dbPath, fn) => {
  const db = new DatabaseSync(dbPath);
  try {
    return fn(db);
  } finally {
    db.close();
  }
};

const readAllBookings = (dbPath) =>
  withDb(dbPath, (db) => db.prepare('SELECT * FROM bookings ORDER BY id ASC').all());

const sumActiveMinutes = (rows, owner, startDate, endDate) =>
  rows
    .filter(
      (row) =>
        row.owner === owner &&
        row.cancelled_at === null &&
        row.date >= startDate &&
        row.date <= endDate,
    )
    .reduce((sum, row) => sum + (toMinutes(row.end_time) - toMinutes(row.start_time)), 0);

const assertQuotaError = (res, expectedUsedVi, expectedRemainingVi) => {
  assert.equal(res.status, 400, `Mong đợi HTTP 400, nhận được HTTP ${res.status}`);
  assert.equal(typeof res.body?.error, 'string', 'Phản hồi lỗi thiếu trường error dạng chuỗi');
  const message = res.body.error;
  assert.ok(
    message.includes('5 giờ/tuần'),
    `Lỗi phải nêu hạn mức 5 giờ/tuần, thực tế: "${message}"`,
  );
  assert.ok(
    message.includes(`đã dùng ${expectedUsedVi} giờ`),
    `Lỗi phải nêu "đã dùng ${expectedUsedVi} giờ", thực tế: "${message}"`,
  );
  assert.ok(
    message.includes(`còn lại ${expectedRemainingVi} giờ`),
    `Lỗi phải nêu "còn lại ${expectedRemainingVi} giờ", thực tế: "${message}"`,
  );
};

const runScenario = async (tempDir, dbName, handler) => {
  const dbPath = path.join(tempDir, dbName);
  const server = await startServer(dbPath);
  try {
    await handler({baseUrl: server.baseUrl, dbPath});
  } finally {
    await stopServer(server.child);
  }
};

const results = [];

const runCase = async (id, description, fn) => {
  try {
    await fn();
    results.push({id, description, passed: true, reason: ''});
    console.log(`[Đạt]      ${id}: ${description}`);
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    results.push({id, description, passed: false, reason});
    console.log(`[Chưa đạt] ${id}: ${description} — ${reason}`);
  }
};

const main = async () => {
  const tempDir = mkdtempSync(path.join(os.tmpdir(), 'booking-quota-verify-'));
  const cleanupAll = () => {
    for (const child of activeChildren) {
      try {
        child.kill();
      } catch {
        // Ignore cleanup errors on shutdown.
      }
    }
    rmSync(tempDir, {recursive: true, force: true, maxRetries: 5, retryDelay: 100});
  };
  const handleSignal = (signal) => {
    cleanupAll();
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };
  process.once('SIGINT', handleSignal);
  process.once('SIGTERM', handleSignal);

  console.log('Bắt đầu kiểm chứng 8 tiêu chí nghiệm thu hạn mức tuần (TC1–TC8)...');

  try {
    // Nhóm A: TC1 -> TC2 -> TC3 -> TC4 trên CSDL tạm mới từ dữ liệu mẫu
    await runScenario(tempDir, 'group-a-tc1-4.db', async ({baseUrl, dbPath}) => {
      await runCase('TC1', 'Đặt mới chạm đúng biên 5,0 giờ (Workshop thiết kế 2,5 giờ)', async () => {
        const initialRows = readAllBookings(dbPath);
        assert.equal(sumActiveMinutes(initialRows, 'Nam', '2026-12-14', '2026-12-20'), 150);
        assert.equal(sumActiveMinutes(initialRows, 'Hà', '2026-12-14', '2026-12-20'), 60);

        const res = await apiRequest(baseUrl, 'POST', '/api/bookings', {
          roomId: 1,
          owner: 'Nam',
          title: 'Workshop thiết kế',
          date: '2026-12-16',
          startTime: '09:00',
          endTime: '11:30',
        });
        assert.equal(res.status, 201, `Mong đợi HTTP 201, nhận ${res.status}`);
        assert.equal(res.body?.ok, true);

        const rows = readAllBookings(dbPath);
        const added = rows.find(
          (r) =>
            r.owner === 'Nam' &&
            r.title === 'Workshop thiết kế' &&
            r.room_id === 1 &&
            r.date === '2026-12-16' &&
            r.start_time === '09:00' &&
            r.end_time === '11:30',
        );
        assert.ok(added, 'Không tìm thấy dòng "Workshop thiết kế" trong CSDL');
        assert.equal(added.cancelled_at, null, 'Dòng mới phải có cancelled_at là null');
        assert.equal(sumActiveMinutes(rows, 'Nam', '2026-12-14', '2026-12-20'), 300);

        const listRes = await apiRequest(baseUrl, 'GET', '/api/bookings?owner=Nam');
        assert.equal(listRes.status, 200);
        assert.ok(
          listRes.body.some((b) => b.title === 'Workshop thiết kế' && b.date === '2026-12-16'),
          'GET /api/bookings?owner=Nam phải trả về "Workshop thiết kế"',
        );
      });

      await runCase('TC2', 'Chặn đặt mới khi đã đủ 5,0 giờ (Họp nhanh 0,5 giờ)', async () => {
        const beforeRows = readAllBookings(dbPath);
        const res = await apiRequest(baseUrl, 'POST', '/api/bookings', {
          roomId: 2,
          owner: 'Nam',
          title: 'Họp nhanh',
          date: '2026-12-17',
          startTime: '10:00',
          endTime: '10:30',
        });
        assertQuotaError(res, '5', '0');

        const afterRows = readAllBookings(dbPath);
        assert.equal(afterRows.length, beforeRows.length, 'CSDL không được thêm dòng mới');
        assert.equal(
          afterRows.some((r) => r.title === 'Họp nhanh'),
          false,
          'Không được tồn tại dòng "Họp nhanh" trong CSDL',
        );
      });

      await runCase('TC3', 'Đặt sang Thứ Hai tuần kế tiếp 2026-12-21 thành công (tuần mới)', async () => {
        const res = await apiRequest(baseUrl, 'POST', '/api/bookings', {
          roomId: 1,
          owner: 'Nam',
          title: 'Họp đầu tuần mới',
          date: '2026-12-21',
          startTime: '09:00',
          endTime: '11:00',
        });
        assert.equal(res.status, 201, `Mong đợi HTTP 201, nhận ${res.status}`);
        assert.equal(res.body?.ok, true);

        const rows = readAllBookings(dbPath);
        const added = rows.find(
          (r) =>
            r.owner === 'Nam' &&
            r.title === 'Họp đầu tuần mới' &&
            r.date === '2026-12-21' &&
            r.start_time === '09:00' &&
            r.end_time === '11:00' &&
            r.cancelled_at === null,
        );
        assert.ok(added, 'Không tìm thấy dòng "Họp đầu tuần mới" trong CSDL');
        assert.equal(sumActiveMinutes(rows, 'Nam', '2026-12-14', '2026-12-20'), 300);
        assert.equal(sumActiveMinutes(rows, 'Nam', '2026-12-21', '2026-12-27'), 120);
      });

      await runCase('TC4', 'Hủy lịch 1,0 giờ rồi đặt bù 1,0 giờ trong cùng tuần thành công', async () => {
        const listBefore = await apiRequest(baseUrl, 'GET', '/api/bookings?owner=Nam');
        assert.equal(listBefore.status, 200);
        const weeklyMeeting = listBefore.body.find(
          (b) => b.title === 'Họp nhóm tuần' && b.date === '2026-12-14',
        );
        assert.ok(weeklyMeeting, 'Không tìm thấy lịch "Họp nhóm tuần" để hủy');

        const cancelRes = await apiRequest(
          baseUrl,
          'PATCH',
          `/api/bookings/${weeklyMeeting.id}/cancel`,
        );
        assert.equal(cancelRes.status, 200, `Hủy lịch phải trả 200, nhận ${cancelRes.status}`);
        assert.equal(cancelRes.body?.ok, true);

        const rowsAfterCancel = readAllBookings(dbPath);
        const cancelledRow = rowsAfterCancel.find((r) => r.id === weeklyMeeting.id);
        assert.ok(cancelledRow, 'Dòng bị hủy không được xóa khỏi CSDL');
        assert.notEqual(cancelledRow.cancelled_at, null, 'Dòng bị hủy phải có cancelled_at');
        assert.equal(sumActiveMinutes(rowsAfterCancel, 'Nam', '2026-12-14', '2026-12-20'), 240);

        const bookRes = await apiRequest(baseUrl, 'POST', '/api/bookings', {
          roomId: 2,
          owner: 'Nam',
          title: 'Họp bổ sung',
          date: '2026-12-18',
          startTime: '09:00',
          endTime: '10:00',
        });
        assert.equal(bookRes.status, 201, `Đặt bù phải trả 201, nhận ${bookRes.status}`);
        assert.equal(bookRes.body?.ok, true);

        const rowsAfterBook = readAllBookings(dbPath);
        const added = rowsAfterBook.find(
          (r) =>
            r.owner === 'Nam' &&
            r.title === 'Họp bổ sung' &&
            r.room_id === 2 &&
            r.date === '2026-12-18' &&
            r.start_time === '09:00' &&
            r.end_time === '10:00' &&
            r.cancelled_at === null,
        );
        assert.ok(added, 'Không tìm thấy dòng "Họp bổ sung" trong CSDL');
        assert.equal(sumActiveMinutes(rowsAfterBook, 'Nam', '2026-12-14', '2026-12-20'), 300);
      });
    });

    // Nhóm B: TC5 -> TC6 trên CSDL tạm mới (Nam có 4,5 giờ trong tuần 14/12-20/12)
    await runScenario(tempDir, 'group-b-tc5-6.db', async ({baseUrl, dbPath}) => {
      let weeklyMeetingId = null;

      await runCase('TC5', 'Chặn đổi giờ kéo dài vượt 5,0 giờ (4,5 - 1,0 + 2,0 = 5,5 giờ)', async () => {
        const setupRes = await apiRequest(baseUrl, 'POST', '/api/bookings', {
          roomId: 2,
          owner: 'Nam',
          title: 'Đào tạo nội bộ',
          date: '2026-12-16',
          startTime: '13:00',
          endTime: '15:00',
        });
        assert.equal(setupRes.status, 201, `Khởi tạo dữ liệu TC5 thất bại (HTTP ${setupRes.status})`);

        const listRes = await apiRequest(baseUrl, 'GET', '/api/bookings?owner=Nam');
        assert.equal(listRes.status, 200);
        const weeklyMeeting = listRes.body.find(
          (b) => b.title === 'Họp nhóm tuần' && b.date === '2026-12-14',
        );
        assert.ok(weeklyMeeting, 'Không tìm thấy lịch "Họp nhóm tuần"');
        weeklyMeetingId = weeklyMeeting.id;

        const beforeRows = readAllBookings(dbPath);
        assert.equal(sumActiveMinutes(beforeRows, 'Nam', '2026-12-14', '2026-12-20'), 270);

        const res = await apiRequest(
          baseUrl,
          'PATCH',
          `/api/bookings/${weeklyMeetingId}/reschedule`,
          {startTime: '09:00', endTime: '11:00'},
        );
        assertQuotaError(res, '4,5', '0,5');

        const afterRows = readAllBookings(dbPath);
        assert.equal(afterRows.length, beforeRows.length, 'Đổi giờ bị chặn không được thêm dòng');
        const originalRow = afterRows.find((r) => r.id === weeklyMeetingId);
        assert.equal(originalRow.start_time, '09:00');
        assert.equal(originalRow.end_time, '10:00');
        assert.equal(originalRow.cancelled_at, null, 'Lịch cũ phải giữ nguyên chưa bị hủy');
      });

      await runCase('TC6', 'Cho phép đổi giờ kéo dài vừa tròn 5,0 giờ (09:00–10:30)', async () => {
        assert.ok(weeklyMeetingId, 'Thiếu mã lịch "Họp nhóm tuần" từ trạng thái TC5');
        const res = await apiRequest(
          baseUrl,
          'PATCH',
          `/api/bookings/${weeklyMeetingId}/reschedule`,
          {startTime: '09:00', endTime: '10:30'},
        );
        assert.equal(res.status, 200, `Mong đợi HTTP 200, nhận ${res.status}`);
        assert.equal(res.body?.ok, true);
        assert.equal(res.body?.booking?.startTime, '09:00');
        assert.equal(res.body?.booking?.endTime, '10:30');
        assert.notEqual(res.body?.booking?.id, weeklyMeetingId);

        const rows = readAllBookings(dbPath);
        const oldRow = rows.find((r) => r.id === weeklyMeetingId);
        const newRow = rows.find((r) => r.id === res.body.booking.id);
        assert.ok(oldRow, 'Dòng cũ phải được giữ trong CSDL');
        assert.notEqual(oldRow.cancelled_at, null, 'Dòng cũ phải được ghi cancelled_at');
        assert.equal(oldRow.start_time, '09:00');
        assert.equal(oldRow.end_time, '10:00');

        assert.ok(newRow, 'Phải có dòng mới sau khi đổi lịch');
        assert.equal(newRow.cancelled_at, null);
        assert.equal(newRow.start_time, '09:00');
        assert.equal(newRow.end_time, '10:30');
        assert.equal(sumActiveMinutes(rows, 'Nam', '2026-12-14', '2026-12-20'), 300);

        const listRes = await apiRequest(baseUrl, 'GET', '/api/bookings?owner=Nam');
        const activeWeeklyMeetings = listRes.body.filter((b) => b.title === 'Họp nhóm tuần');
        assert.equal(activeWeeklyMeetings.length, 1);
        assert.equal(activeWeeklyMeetings[0].startTime, '09:00');
        assert.equal(activeWeeklyMeetings[0].endTime, '10:30');
      });
    });

    // Nhóm C: TC7 trên CSDL tạm có sẵn dữ liệu vượt hạn mức (6,0 giờ của Nam trong tuần 14/12-20/12)
    await runScenario(tempDir, 'group-c-tc7.db', async ({baseUrl, dbPath}) => {
      await runCase(
        'TC7',
        'Dữ liệu sẵn 6,0 giờ: giữ nguyên lịch cũ, chặn đặt mới & kéo dài, cho phép rút ngắn',
        async () => {
          const twoHourBookingId = withDb(dbPath, (db) => {
            const insert = db.prepare(
              'INSERT INTO bookings (room_id, owner, title, date, start_time, end_time) VALUES (?, ?, ?, ?, ?, ?)',
            );
            const first = insert.run(
              1,
              'Nam',
              'Thiết kế kiến trúc',
              '2026-12-16',
              '09:00',
              '11:00',
            );
            insert.run(2, 'Nam', 'Rà soát kế hoạch', '2026-12-17', '14:00', '15:30');
            return Number(first.lastInsertRowid);
          });

          const preListRes = await apiRequest(baseUrl, 'GET', '/api/bookings?owner=Nam');
          assert.equal(preListRes.status, 200);
          assert.equal(preListRes.body.length, 4, 'Các lịch sẵn có của Nam phải được giữ nguyên');
          assert.equal(
            sumActiveMinutes(readAllBookings(dbPath), 'Nam', '2026-12-14', '2026-12-20'),
            360,
          );

          // (a) Đặt thêm lịch mới 0,5 giờ trong tuần 14/12 -> bị chặn
          const beforeAddCount = readAllBookings(dbPath).length;
          const addRes = await apiRequest(baseUrl, 'POST', '/api/bookings', {
            roomId: 2,
            owner: 'Nam',
            title: 'Họp phát sinh',
            date: '2026-12-18',
            startTime: '10:00',
            endTime: '10:30',
          });
          assertQuotaError(addRes, '6', '0');
          assert.equal(readAllBookings(dbPath).length, beforeAddCount);

          // (b) Đổi lịch 2,0 giờ thành 2,5 giờ -> bị chặn, giữ nguyên lịch cũ
          const extendRes = await apiRequest(
            baseUrl,
            'PATCH',
            `/api/bookings/${twoHourBookingId}/reschedule`,
            {startTime: '09:00', endTime: '11:30'},
          );
          assertQuotaError(extendRes, '6', '0');
          const rowsAfterExtend = readAllBookings(dbPath);
          assert.equal(rowsAfterExtend.length, beforeAddCount);
          const intactBooking = rowsAfterExtend.find((r) => r.id === twoHourBookingId);
          assert.equal(intactBooking.start_time, '09:00');
          assert.equal(intactBooking.end_time, '11:00');
          assert.equal(intactBooking.cancelled_at, null);

          // (c) Đổi lịch 2,0 giờ rút ngắn thành 1,5 giờ (09:00–10:30) -> thành công
          const shortenRes = await apiRequest(
            baseUrl,
            'PATCH',
            `/api/bookings/${twoHourBookingId}/reschedule`,
            {startTime: '09:00', endTime: '10:30'},
          );
          assert.equal(shortenRes.status, 200, `Rút ngắn lịch phải trả 200, nhận ${shortenRes.status}`);
          assert.equal(shortenRes.body?.ok, true);
          assert.equal(shortenRes.body?.booking?.startTime, '09:00');
          assert.equal(shortenRes.body?.booking?.endTime, '10:30');

          const rowsAfterShorten = readAllBookings(dbPath);
          const oldTwoHourRow = rowsAfterShorten.find((r) => r.id === twoHourBookingId);
          const newShortRow = rowsAfterShorten.find((r) => r.id === shortenRes.body.booking.id);
          assert.notEqual(oldTwoHourRow.cancelled_at, null);
          assert.equal(newShortRow.cancelled_at, null);
          assert.equal(newShortRow.start_time, '09:00');
          assert.equal(newShortRow.end_time, '10:30');
          assert.equal(
            sumActiveMinutes(rowsAfterShorten, 'Nam', '2026-12-14', '2026-12-20'),
            330,
            'Tổng tuần của Nam phải giảm từ 6,0 giờ (360 phút) xuống 5,5 giờ (330 phút)',
          );
        },
      );
    });

    // Nhóm D: TC8 trên CSDL tạm mới (gộp 3 phòng và ranh giới Chủ Nhật 20/12)
    await runScenario(tempDir, 'group-d-tc8.db', async ({baseUrl, dbPath}) => {
      await runCase(
        'TC8',
        'Gộp 3 phòng & Chủ Nhật 20/12 thuộc tuần 14/12–20/12: chặn đặt thêm 3,0 giờ (tổng 5,5 giờ)',
        async () => {
          const beforeRows = readAllBookings(dbPath);
          assert.equal(sumActiveMinutes(beforeRows, 'Nam', '2026-12-14', '2026-12-20'), 150);

          const res = await apiRequest(baseUrl, 'POST', '/api/bookings', {
            roomId: 2,
            owner: 'Nam',
            title: 'Tổng kết',
            date: '2026-12-20',
            startTime: '09:00',
            endTime: '12:00',
          });
          assertQuotaError(res, '2,5', '2,5');

          const afterRows = readAllBookings(dbPath);
          assert.deepEqual(afterRows, beforeRows, 'CSDL phải giữ nguyên khi bị chặn');
        },
      );
    });
  } finally {
    process.off('SIGINT', handleSignal);
    process.off('SIGTERM', handleSignal);
    cleanupAll();
  }

  const passedCount = results.filter((item) => item.passed).length;
  const totalCount = results.length;
  console.log(`\nTổng kết: ${passedCount}/${totalCount} tiêu chí Đạt.`);

  if (passedCount !== 8 || totalCount !== 8) {
    process.exitCode = 1;
  }
};

main().catch((err) => {
  console.error('Lỗi khi chạy kiểm chứng hạn mức tuần:', err);
  process.exitCode = 1;
});
