'use strict';

const prisma = require('../../config/prisma');
const AppError = require('../../core/errors/AppError');
const activity = require('../../core/services/activityLog');
const { listPeople, resolvePeople, keyOf, projectNames } = require('../../core/services/people');
const { assertProjectAccess, accessibleProjectIds } = require('../../core/services/access');

// Who a person may see / mark. null = everyone (company-wide roles). Others:
// labour posted to their sites (or not posted yet), team members of their
// projects, and themselves.
async function peopleScope(actor) {
  const ids = await accessibleProjectIds(actor);
  if (ids === null) return null;
  const [team, wf] = await Promise.all([
    ids.length ? prisma.projectAssignee.findMany({ where: { projectId: { in: ids } }, select: { userId: true } }) : [],
    prisma.workforce.findMany({ where: { deletedAt: null, OR: [{ siteProjectId: null }, ...(ids.length ? [{ siteProjectId: { in: ids } }] : [])] }, select: { id: true } }),
  ]);
  return { projects: new Set(ids), users: new Set([actor.id, ...team.map((t) => t.userId)]), workforce: new Set(wf.map((w) => w.id)) };
}
const inScope = (scope, personType, personId, projectId) => !scope
  || (projectId != null && scope.projects.has(projectId))
  || (personType === 'USER' ? scope.users.has(personId) : scope.workforce.has(personId));

const STATUSES = ['present', 'absent', 'half_day', 'leave'];
const { setting } = require('../../core/services/policy');
const holidays = require('../../core/services/holidays');
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// Attendance rules from Settings → Attendance.
async function rules() {
  const [start, grace, weeklyOff, selfCheckin, requireGps, requireSelfie, geofence, radius] = await Promise.all([
    setting('attendance', 'work_start', '09:30'),
    setting('attendance', 'grace_minutes', 15),
    setting('attendance', 'weekly_off', ['Sunday']),
    setting('attendance', 'self_checkin', false),
    setting('attendance', 'require_gps', false),
    setting('attendance', 'require_selfie', false),
    setting('attendance', 'geofence', 'warn'), // off | warn | block
    setting('attendance', 'site_radius', 200),
  ]);
  return {
    workStart: start || '09:30',
    graceMinutes: Number(grace) || 0,
    weeklyOff: Array.isArray(weeklyOff) ? weeklyOff : [],
    selfCheckin: !!selfCheckin,
    requireGps: !!requireGps,
    requireSelfie: !!requireSelfie,
    geofence: ['off', 'warn', 'block'].includes(geofence) ? geofence : 'warn',
    siteRadius: Number(radius) > 0 ? Number(radius) : 200,
  };
}

// Great-circle distance in metres.
function distanceM(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

// Nearest site (project with a saved location) to a position; the chosen
// project when given.
async function nearestSite(lat, lng, projectId) {
  const where = { deletedAt: null, siteLat: { not: null }, siteLng: { not: null }, ...(projectId ? { id: projectId } : { status: { not: 'completed' } }) };
  const sites = await prisma.project.findMany({ where, select: { id: true, name: true, siteLat: true, siteLng: true, siteRadius: true } });
  let best = null;
  for (const p of sites) {
    const d = distanceM(lat, lng, p.siteLat, p.siteLng);
    if (!best || d < best.distance) best = { ...p, distance: d };
  }
  return best;
}

// Validate an offline-recorded time: today, not in the future, HH:MM.
function punchTime(at) {
  if (!at) return nowHHMM();
  const d = new Date(at);
  if (Number.isNaN(d.getTime()) || d > new Date(Date.now() + 60000)) return nowHHMM();
  const local = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (local !== todayStr()) throw AppError.badRequest('This check-in was recorded on another day and can no longer be saved');
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// Store a selfie (data URL from the phone) and return its file id.
async function saveSelfie(photo, recordId, actor, label) {
  if (!photo) return null;
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(photo);
  if (!m) throw AppError.badRequest('Selfie must be a JPEG, PNG or WebP image');
  const size = Math.floor((m[2].length * 3) / 4);
  if (size > 3 * 1024 * 1024) throw AppError.badRequest('Selfie is too large (max 3 MB)');
  const f = await prisma.storedFile.create({ data: { entityType: 'attendance', entityId: recordId, name: `${label}-selfie.jpg`, mimeType: m[1], size, data: photo, caption: label, uploadedById: actor.id } });
  return f.id;
}
const mins = (hhmm) => { const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const isLate = (checkIn, r) => { const a = mins(checkIn); const b = mins(r.workStart); return a !== null && b !== null && a > b + r.graceMinutes; };
const nowHHMM = () => { const d = new Date(); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

// "YYYY-MM-DD" -> Date at UTC midnight (matches @db.Date storage).
function toDay(str) {
  const d = new Date(`${str}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) throw AppError.badRequest('Invalid date');
  return d;
}
function monthRange(month) {
  const [y, m] = month.split('-').map(Number);
  return { gte: new Date(Date.UTC(y, m - 1, 1)), lt: new Date(Date.UTC(y, m, 1)) };
}
// Worked-day weight per status (used by payroll for daily wages too).
const WEIGHT = { present: 1, half_day: 0.5, absent: 0, leave: 0 };

const attendanceService = {
  STATUSES,
  WEIGHT,
  monthRange,

  // Everyone with their status for the day (blank when not marked yet).
  async day(query, actor) {
    const date = toDay(query.date);
    const scope = await peopleScope(actor);
    const r = await rules();
    const [people, records] = await Promise.all([
      listPeople({ type: query.type, forAttendance: true }),
      prisma.attendanceRecord.findMany({ where: { date } }),
    ]);
    const byKey = new Map(records.map((r) => [keyOf(r.personType, r.personId), r]));
    const projects = await projectNames(records.map((r) => r.projectId));
    const rl = r;
    let rows = people.filter((p) => inScope(scope, p.personType, p.personId, byKey.get(p.key)?.projectId)).map((p) => {
      const r = byKey.get(p.key);
      return {
        ...p,
        status: r?.status || '',
        checkIn: r?.checkIn || '',
        checkOut: r?.checkOut || '',
        notes: r?.notes || '',
        late: !!(r?.checkIn && isLate(r.checkIn, rl)),
        geo: r && (r.checkInLat != null || r.checkInPhotoId) ? {
          lat: r.checkInLat, lng: r.checkInLng, accuracy: r.checkInAcc, distance: r.checkInDist, offsite: r.offsite, photoId: r.checkInPhotoId,
          outLat: r.checkOutLat, outLng: r.checkOutLng, outDistance: r.checkOutDist, outPhotoId: r.checkOutPhotoId,
        } : null,
        projectId: r?.projectId || null,
        projectName: r?.projectId ? projects.get(r.projectId)?.name || null : null,
      };
    });
    // Site view: people marked at this site, plus unmarked employees and the
    // labour posted to this site (or not posted anywhere yet).
    if (query.projectId) {
      const pid = Number(query.projectId);
      rows = rows.filter((x) => (x.status ? x.projectId === pid : x.personType === 'USER' || !x.siteProjectId || x.siteProjectId === pid));
    }
    const counts = STATUSES.reduce((acc, s) => ({ ...acc, [s]: rows.filter((r) => r.status === s).length }), {});
    counts.unmarked = rows.filter((x) => !x.status).length;
    counts.late = rows.filter((x) => x.late).length;
    const weekday = DAY_NAMES[new Date(`${query.date}T12:00:00Z`).getUTCDay()];
    const closed = holidays.closedOn(await holidays.calendar(), query.date);
    return { date: query.date, rows, counts, rules: r, weeklyOff: r.weeklyOff.includes(weekday), closed };
  },

  // Bulk upsert a day's sheet. An empty status clears the record.
  async saveDay(payload, actor, req) {
    const date = toDay(payload.date);
    if (payload.projectId) await assertProjectAccess(actor, payload.projectId);
    if (payload.date > todayStr()) throw AppError.badRequest('Attendance cannot be marked for a future date');
    const scope = await peopleScope(actor);
    if (scope) {
      const outside = payload.entries.find((e) => !inScope(scope, e.personType, e.personId, e.projectId ?? payload.projectId));
      if (outside) throw AppError.forbidden('You can only mark attendance for people at your own sites');
    }
    let saved = 0;
    let cleared = 0;
    // Labour without an explicit site is booked to their assigned site.
    const wfIds = payload.entries.filter((e) => e.personType === 'WORKFORCE').map((e) => e.personId);
    const wfSites = new Map(
      wfIds.length ? (await prisma.workforce.findMany({ where: { id: { in: wfIds } }, select: { id: true, siteProjectId: true } })).map((w) => [w.id, w.siteProjectId]) : [],
    );
    await prisma.$transaction(async (tx) => {
      for (const e of payload.entries) {
        const where = { personType_personId_date: { personType: e.personType, personId: e.personId, date } };
        if (!e.status) {
          const del = await tx.attendanceRecord.deleteMany({ where: { personType: e.personType, personId: e.personId, date } });
          cleared += del.count;
          continue;
        }
        const data = {
          status: e.status,
          projectId: e.projectId ?? payload.projectId ?? (e.personType === 'WORKFORCE' ? wfSites.get(e.personId) : null) ?? null,
          checkIn: e.checkIn || null,
          checkOut: e.checkOut || null,
          notes: e.notes || null,
          markedById: actor.id,
        };
        await tx.attendanceRecord.upsert({
          where,
          update: data,
          create: { personType: e.personType, personId: e.personId, date, ...data },
        });
        saved += 1;
      }
    });
    activity.record({ userId: actor.id, action: 'attendance.marked', entityType: 'attendance', entityId: payload.date, req });
    return { saved, cleared };
  },

  // Per-person monthly counts.
  async summary(query, actor) {
    const range = monthRange(query.month);
    const scope = await peopleScope(actor);
    const rl = await rules();
    const records = await prisma.attendanceRecord.findMany({
      where: { date: range },
      select: { personType: true, personId: true, status: true, checkIn: true },
    });
    const people = await listPeople({ type: query.type, forAttendance: true });
    const agg = new Map();
    for (const r of records) {
      const k = keyOf(r.personType, r.personId);
      const a = agg.get(k) || { present: 0, absent: 0, half_day: 0, leave: 0, late: 0 };
      a[r.status] = (a[r.status] || 0) + 1;
      if (r.checkIn && isLate(r.checkIn, rl)) a.late += 1;
      agg.set(k, a);
    }
    // Include people who are inactive now but have records this month.
    const known = new Set(people.map((p) => p.key));
    const extraRefs = [...agg.keys()].filter((k) => !known.has(k)).map((k) => {
      const [personType, id] = k.split(':');
      return { personType, personId: Number(id) };
    });
    const extra = await resolvePeople(extraRefs);
    const all = [
      ...people,
      ...extraRefs.map((r) => ({ ...r, key: keyOf(r.personType, r.personId), ...(extra.get(keyOf(r.personType, r.personId)) || { name: 'Unknown' }) })),
    ];
    const rows = all.filter((p) => inScope(scope, p.personType, p.personId)).map((p) => {
      const a = agg.get(p.key) || { present: 0, absent: 0, half_day: 0, leave: 0, late: 0 };
      return { ...p, ...a, daysWorked: a.present + a.half_day * 0.5 };
    });
    // Working days in the month (up to today) excluding weekly offs.
    const [y, m] = query.month.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const t = new Date();
    const upto = y === t.getFullYear() && m === t.getMonth() + 1 ? t.getDate() : last;
    // Working days skip weekly offs and holidays / closures.
    const cal = await holidays.calendar();
    let workingDays = 0;
    for (let d = 1; d <= upto; d += 1) if (!holidays.closedOn(cal, `${query.month}-${String(d).padStart(2, '0')}`)) workingDays += 1;
    return { month: query.month, rows, workingDays, rules: rl, holidays: holidays.holidaysIn(cal, query.month) };
  },

  // Self check-in / check-out (web or mobile) when enabled in Settings.
  async mine(actor) {
    const r = await rules();
    const user = await prisma.user.findUnique({ where: { id: actor.id }, select: { staffType: true } });
    const rec = await prisma.attendanceRecord.findUnique({ where: { personType_personId_date: { personType: 'USER', personId: actor.id, date: toDay(todayStr()) } } });
    return { enabled: r.selfCheckin && user?.staffType === 'EMPLOYEE', date: todayStr(), record: rec ? { ...rec, late: !!(rec.checkIn && isLate(rec.checkIn, r)) } : null, rules: r };
  },

  async punch(action, payload, actor, req) {
    const me = await this.mine(actor);
    if (!me.enabled) throw AppError.forbidden('Self check-in is not enabled for you');
    const date = toDay(me.date);
    const r = me.rules;
    const where = { personType_personId_date: { personType: 'USER', personId: actor.id, date } };
    const time = punchTime(payload.at);
    const hasGps = Number.isFinite(payload.lat) && Number.isFinite(payload.lng);
    if (r.requireGps && !hasGps) throw AppError.badRequest('Turn on location (GPS) to check in');
    if (r.requireSelfie && !payload.photo) throw AppError.badRequest('A selfie is required to check in');

    // Where is the person compared to the site?
    let site = null;
    if (hasGps) site = await nearestSite(payload.lat, payload.lng, payload.projectId);
    const radius = site?.siteRadius || r.siteRadius;
    const offsite = !!(site && site.distance > radius);
    if (offsite && r.geofence === 'block') throw AppError.badRequest(`You are ${site.distance} m from ${site.name} (allowed ${radius} m). Move to the site to ${action === 'in' ? 'check in' : 'check out'}.`);
    const projectId = payload.projectId ?? (site && !offsite ? site.id : null);

    if (action === 'in') {
      if (me.record?.checkIn) throw AppError.badRequest(`Already checked in at ${me.record.checkIn}`);
      const geo = hasGps ? { checkInLat: payload.lat, checkInLng: payload.lng, checkInAcc: payload.accuracy ?? null, checkInDist: site ? site.distance : null, offsite } : {};
      const rec = await prisma.attendanceRecord.upsert({
        where,
        update: { checkIn: time, status: me.record?.status || 'present', projectId: projectId ?? me.record?.projectId ?? null, markedById: actor.id, ...geo },
        create: { personType: 'USER', personId: actor.id, date, status: 'present', checkIn: time, projectId: projectId ?? null, notes: payload.notes || null, markedById: actor.id, ...geo },
      });
      const photoId = await saveSelfie(payload.photo, rec.id, actor, 'check-in');
      if (photoId) await prisma.attendanceRecord.update({ where: { id: rec.id }, data: { checkInPhotoId: photoId } });
    } else {
      if (!me.record?.checkIn) throw AppError.badRequest('Check in first');
      if (me.record.checkOut) throw AppError.badRequest(`Already checked out at ${me.record.checkOut}`);
      const photoId = await saveSelfie(payload.photo, me.record.id, actor, 'check-out');
      await prisma.attendanceRecord.update({
        where,
        data: {
          checkOut: time,
          ...(payload.notes ? { notes: payload.notes } : {}),
          ...(hasGps ? { checkOutLat: payload.lat, checkOutLng: payload.lng, checkOutDist: site ? site.distance : null } : {}),
          ...(photoId ? { checkOutPhotoId: photoId } : {}),
        },
      });
    }
    activity.record({ userId: actor.id, action: `attendance.check_${action}`, entityType: 'attendance', entityId: me.date, req });
    return this.mine(actor);
  },

  // A check-in / check-out selfie as a data URL.
  async photo(id, actor) {
    const f = await prisma.storedFile.findUnique({ where: { id } });
    if (!f || f.entityType !== 'attendance') throw AppError.notFound('Photo not found');
    const perms = actor.permissions || [];
    if (!perms.includes('*') && !perms.includes('attendance.read')) {
      const rec = await prisma.attendanceRecord.findUnique({ where: { id: f.entityId } });
      if (!rec || rec.personType !== 'USER' || rec.personId !== actor.id) throw AppError.forbidden('You cannot view this photo');
    }
    return { id: f.id, data: f.data, caption: f.caption, createdAt: f.createdAt };
  },

};

attendanceService.distanceM = distanceM;
module.exports = attendanceService;
