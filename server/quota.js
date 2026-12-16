export const WEEKLY_QUOTA_MINUTES = 300;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_HHMM_RE = /^(\d{1,2}):(\d{2})$/;

export function toMinutes(hhmm) {
  if (typeof hhmm !== 'string') {
    throw new TypeError(`Invalid time value: ${hhmm}`);
  }
  const match = hhmm.trim().match(TIME_HHMM_RE);
  if (!match) {
    throw new Error(`Invalid HH:MM time format: ${hhmm}`);
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 24 || minutes < 0 || minutes > 59 || (hours === 24 && minutes > 0)) {
    throw new Error(`Time out of range: ${hhmm}`);
  }
  return hours * 60 + minutes;
}

export function getWeekRange(isoDate) {
  if (typeof isoDate !== 'string') {
    throw new TypeError(`Invalid ISO date value: ${isoDate}`);
  }
  const match = isoDate.trim().match(ISO_DATE_RE);
  if (!match) {
    throw new Error(`Invalid YYYY-MM-DD date format: ${isoDate}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date: ${isoDate}`);
  }
  const offsetToMonday = (date.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(year, month - 1, day - offsetToMonday));
  const sunday = new Date(Date.UTC(year, month - 1, day - offsetToMonday + 6));
  return {
    start: monday.toISOString().slice(0, 10),
    end: sunday.toISOString().slice(0, 10),
  };
}

export function formatHoursVi(minutes) {
  if (typeof minutes !== 'number' || !Number.isFinite(minutes)) {
    throw new TypeError(`Invalid minutes value: ${minutes}`);
  }
  const roundedHours = Math.round((minutes * 100) / 60) / 100;
  const normalized = roundedHours === 0 ? 0 : roundedHours;
  return String(normalized).replace('.', ',');
}

export function getWeeklyUsedMinutes(db, owner, date) {
  const {start, end} = getWeekRange(date);
  const rows = db
    .prepare(
      `SELECT start_time, end_time
       FROM bookings
       WHERE owner = ?
         AND cancelled_at IS NULL
         AND date >= ?
         AND date <= ?`,
    )
    .all(owner, start, end);

  return rows.reduce((total, row) => {
    const duration = toMinutes(row.end_time) - toMinutes(row.start_time);
    return total + Math.max(0, duration);
  }, 0);
}

export function checkWeeklyQuota(db, {owner, date, newDurationMinutes, oldDurationMinutes = 0}) {
  if (typeof newDurationMinutes !== 'number' || !Number.isFinite(newDurationMinutes) || newDurationMinutes < 0) {
    throw new TypeError(`Invalid newDurationMinutes value: ${newDurationMinutes}`);
  }
  if (typeof oldDurationMinutes !== 'number' || !Number.isFinite(oldDurationMinutes) || oldDurationMinutes < 0) {
    throw new TypeError(`Invalid oldDurationMinutes value: ${oldDurationMinutes}`);
  }

  const week = getWeekRange(date);
  const usedMinutes = getWeeklyUsedMinutes(db, owner, date);
  const remainingMinutes = Math.max(0, WEEKLY_QUOTA_MINUTES - usedMinutes);
  const projectedMinutes = usedMinutes - oldDurationMinutes + newDurationMinutes;
  const isRescheduleWithoutExtend = oldDurationMinutes > 0 && newDurationMinutes <= oldDurationMinutes;
  const allowed = isRescheduleWithoutExtend || projectedMinutes <= WEEKLY_QUOTA_MINUTES;

  const error = allowed
    ? null
    : `Vượt hạn mức ${formatHoursVi(WEEKLY_QUOTA_MINUTES)} giờ/tuần (đã dùng ${formatHoursVi(usedMinutes)} giờ, còn lại ${formatHoursVi(remainingMinutes)} giờ).`;

  return {
    allowed,
    usedMinutes,
    projectedMinutes,
    remainingMinutes,
    quotaMinutes: WEEKLY_QUOTA_MINUTES,
    week,
    error,
  };
}

