import mongoose from 'mongoose';
import Club from '../models/Club.js';
import Event from '../models/Event.js';
import Attendance from '../models/Attendance.js';
import XPTransaction from '../models/XPTransaction.js';
import Feedback from '../models/Feedback.js';
import MembershipLog from '../models/MembershipLog.js';
import { CLUB_SCORED_TYPES } from '../config/xpRules.js';

const oid = (value) => new mongoose.Types.ObjectId(String(value));

export const NEEDS_IMPROVEMENT_THRESHOLD = 50;

// Pillar weights must sum to 100. Exported so the UI explains the score with
// the exact same numbers the backend used.
export const SCORE_WEIGHTS = [
  {
    key: 'execution',
    label: 'Event execution & completion',
    weight: 25,
    description:
      'Share of planned events that actually ran to completion, and how many events the club conducted versus the strongest club in the same selection.'
  },
  {
    key: 'participation',
    label: 'Student participation',
    weight: 25,
    description:
      "Verified attendance at the club's events: turnout against registrations, and total attendance compared with the most-attended club."
  },
  {
    key: 'engagement',
    label: 'Member engagement',
    weight: 20,
    description:
      'Share of current members who were actually active in the period (attended an event, earned club XP, or joined), blended with activity volume.'
  },
  {
    key: 'satisfaction',
    label: 'Student satisfaction',
    weight: 15,
    description:
      "Average student rating of the club's events (1-5), smoothed towards neutral when only a few ratings exist. Excluded until real feedback is collected."
  },
  {
    key: 'consistency',
    label: 'Activity consistency',
    weight: 15,
    description:
      'How many months in the period contained at least one conducted event. A club with one big month and eight silent months scores lower than a steadily active club.'
  }
];

export const SEMESTER_KEYS = ['spring', 'summer', 'fall'];

// Mirrors the calendar-month semester definitions in config/xpRules.js so the
// analytics filter and the gamification periods agree.
export const semesterWindow = (semester, year) => {
  const ranges = { spring: [1, 5], summer: [6, 8], fall: [9, 12] };
  const [startMonth, endMonth] = ranges[semester];

  return {
    from: new Date(Date.UTC(year, startMonth - 1, 1)),
    to: new Date(Date.UTC(year, endMonth, 1))
  };
};

const clamp01 = (v) => Math.max(0, Math.min(1, v));

const monthKeysBetween = (from, to) => {
  const months = [];
  const cursor = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), 1));
  const last = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth(), 1));

  while (cursor <= last) {
    months.push(cursor.toISOString().slice(0, 7));
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }

  return months;
};

// v / max(peak) normalisation: a club gets the fraction of the strongest club
// in the same selection. Stable with tiny peer sets, impossible to fake.
const relativeTo = (value, peak) => (peak > 0 ? clamp01(value / peak) : 0);

const monthOf = (date) =>
  date ? new Date(date).toISOString().slice(0, 7) : null;

const buildWindow = async ({ from, to, category, clubIds }) => {
  const clubFilter = {};

  if (category) clubFilter.category = category;
  if (clubIds?.length) clubFilter._id = { $in: clubIds.map(oid) };

  const clubs = await Club.find(clubFilter)
    .select('clubName category department members admin createdAt')
    .lean();

  const ids = clubs.map((c) => c._id);
  const windowMatch = { $gte: from, $lte: to };

  const [
    eventDocs,
    xpByClub,
    xpByClubMonth,
    feedbackAgg,
    joinUsersByClub,
    logsByClubMonth,
    logsTotals
  ] = await Promise.all([
    // Events are fetched whole (fields only) because completion must be derived
    // from endDate vs now - the stored status enum is only reliable for
    // 'cancelled', matching getCurrentStatus() in utils/eventStatus.js.
    Event.find({ club: { $in: ids }, date: windowMatch })
      .select(
        'club date endDate status capacity registeredStudents participants'
      )
      .lean(),
    XPTransaction.aggregate([
      {
        $match: {
          club: { $in: ids },
          createdAt: windowMatch,
          amount: { $gt: 0 },
          type: { $in: CLUB_SCORED_TYPES }
        }
      },
      {
        $group: {
          _id: '$club',
          totalXp: { $sum: '$amount' },
          users: { $addToSet: '$user' },
          awards: { $sum: 1 }
        }
      }
    ]),
    XPTransaction.aggregate([
      {
        $match: {
          club: { $in: ids },
          createdAt: windowMatch,
          amount: { $gt: 0 },
          type: { $in: CLUB_SCORED_TYPES }
        }
      },
      {
        $group: {
          _id: {
            club: '$club',
            ym: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }
          },
          users: { $addToSet: '$user' },
          xp: { $sum: '$amount' }
        }
      }
    ]),
    Feedback.aggregate([
      { $match: { club: { $in: ids }, createdAt: windowMatch } },
      {
        $group: {
          _id: {
            club: '$club',
            ym: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }
          },
          count: { $sum: 1 },
          sum: { $sum: '$rating' }
        }
      }
    ]),
    MembershipLog.aggregate([
      {
        $match: {
          club: { $in: ids },
          action: 'joined',
          at: windowMatch
        }
      },
      { $group: { _id: '$club', users: { $addToSet: '$user' } } }
    ]),
    MembershipLog.aggregate([
      { $match: { club: { $in: ids } } },
      {
        $group: {
          _id: { club: '$club', ym: { $dateToString: { format: '%Y-%m', date: '$at' } } },
          joined: { $sum: { $cond: [{ $eq: ['$action', 'joined'] }, 1, 0] } },
          left: { $sum: { $cond: [{ $eq: ['$action', 'left'] }, 1, 0] } }
        }
      },
      { $sort: { '_id.ym': 1 } }
    ]),
    MembershipLog.aggregate([
      { $match: { club: { $in: ids } } },
      {
        $group: {
          _id: '$club',
          joinedAll: { $sum: { $cond: [{ $eq: ['$action', 'joined'] }, 1, 0] } },
          leftAll: { $sum: { $cond: [{ $eq: ['$action', 'left'] }, 1, 0] } },
          firstLog: { $min: '$at' }
        }
      }
    ])
  ]);

  // Attendance has no club field, so rows are mapped to clubs through the
  // windowed event list rather than a second $lookup.
  const eventClub = new Map();

  for (const event of eventDocs) {
    eventClub.set(String(event._id), String(event.club));
  }

  const attendance = await Attendance.aggregate([
    {
      $match: {
        event: { $in: eventDocs.map((e) => e._id) },
        checkedInAt: windowMatch
      }
    },
    {
      $group: {
        _id: { event: '$event', ym: { $dateToString: { format: '%Y-%m', date: '$checkedInAt' } } },
        users: { $addToSet: '$user' },
        sessions: { $sum: 1 }
      }
    }
  ]);

  const add = (map, key, factory) => {
    if (!map.has(key)) map.set(key, factory());
    return map.get(key);
  };

  const attByClub = new Map();
  const attByClubMonth = new Map();

  for (const row of attendance) {
    const clubId = eventClub.get(String(row._id.event));
    if (!clubId) continue;

    const clubEntry = add(attByClub, clubId, () => ({
      users: new Set(),
      sessions: 0
    }));
    clubEntry.sessions += row.sessions;
    for (const u of row.users) clubEntry.users.add(String(u));

    const monthEntry = add(
      attByClubMonth,
      `${clubId}|${row._id.ym}`,
      () => ({ users: new Set(), sessions: 0 })
    );
    monthEntry.sessions += row.sessions;
    for (const u of row.users) monthEntry.users.add(String(u));
  }

  const fbByClub = new Map();
  const fbByClubMonth = new Map();

  for (const row of feedbackAgg) {
    const clubId = String(row._id.club);
    const clubEntry = add(fbByClub, clubId, () => ({ count: 0, sum: 0 }));
    clubEntry.count += row.count;
    clubEntry.sum += row.sum;

    if (!fbByClubMonth.has(clubId)) fbByClubMonth.set(clubId, new Map());
    fbByClubMonth.get(clubId).set(row._id.ym, { count: row.count, sum: row.sum });
  }

  return {
    clubs,
    eventDocs,
    xpByClub: new Map(xpByClub.map((r) => [String(r._id), r])),
    xpByClubMonth: new Map(
      xpByClubMonth.map((r) => [`${r._id.club}|${r._id.ym}`, r])
    ),
    fbByClub,
    fbByClubMonth,
    joinUsersByClub: new Map(
      joinUsersByClub.map((r) => [String(r._id), r.users.map(String)])
    ),
    attByClub,
    attByClubMonth,
    logsByClubMonth: logsByClubMonth,
    logsTotals: new Map(logsTotals.map((r) => [String(r._id), r]))
  };
};

// One club's raw metrics + pillar scores inside a window, given prebuilt data.
const scoreClub = (club, data, now, months, peerPeaks) => {
  const clubId = String(club._id);
  const events = data.eventDocs.filter((e) => String(e.club) === clubId);

  const cancelled = events.filter((e) => e.status === 'cancelled');
  const live = events.filter((e) => e.status !== 'cancelled');
  const completed = live.filter((e) => new Date(e.endDate) <= now);
  const upcoming = live.filter((e) => new Date(e.endDate) > now);

  const registeredCompleted = completed.reduce(
    (sum, e) => sum + (e.registeredStudents?.length || 0),
    0
  );
  const registeredAll = live.reduce(
    (sum, e) => sum + (e.registeredStudents?.length || 0),
    0
  );

  const attended = data.attByClub.get(clubId)?.sessions || 0;

  const members = (club.members || []).map(String);
  const totalMembers = members.length;
  const memberSet = new Set(members);

  const activeSet = new Set();
  for (const u of data.attByClub.get(clubId)?.users || []) activeSet.add(u);
  for (const u of data.xpByClub.get(clubId)?.users || []) {
    activeSet.add(String(u));
  }
  for (const u of data.joinUsersByClub.get(clubId) || []) activeSet.add(u);
  const activeMembers = [...activeSet].filter((u) => memberSet.has(u)).length;

  const totalXp = data.xpByClub.get(clubId)?.totalXp || 0;
  const fb = data.fbByClub.get(clubId);
  const feedbackCount = fb?.count || 0;
  const avgRating = feedbackCount ? fb.sum / feedbackCount : null;

  const conductedMonths = new Set(
    completed.map((e) => monthOf(e.date)).filter((m) => months.includes(m))
  );

  // Months elapsed so far inside the window; a window ending in the future
  // still counts only months that have started.
  const elapsedMonths = Math.max(
    1,
    months.filter((m) => new Date(`${m}-01T00:00:00Z`) <= now).length
  );

  const pillars = [];

  // --- 1. Event execution & completion (25) ---
  const schedulable = completed.length + cancelled.length;
  const executionRate = schedulable > 0 ? completed.length / schedulable : null;
  pillars.push({
    key: 'execution',
    measured: schedulable > 0,
    score:
      schedulable > 0
        ? 0.6 * clamp01(executionRate) +
          0.4 * relativeTo(completed.length, peerPeaks.completed)
        : 0,
    metrics: {
      eventsTotal: events.length,
      eventsCompleted: completed.length,
      eventsUpcoming: upcoming.length,
      eventsCancelled: cancelled.length,
      completionRate: executionRate
    },
    explanation:
      schedulable > 0
        ? `${completed.length} of ${schedulable} finished-or-cancelled events completed ` +
          `(${Math.round(executionRate * 100)}%), and ${completed.length} conducted ` +
          `against a peer best of ${peerPeaks.completed}.`
        : 'No event has reached its end date yet in this period, so execution cannot be judged.'
  });

  // --- 2. Student participation (25) ---
  const turnout =
    registeredCompleted > 0 ? clamp01(attended / registeredCompleted) : null;
  const participationMeasurable = completed.length > 0;
  pillars.push({
    key: 'participation',
    measured: participationMeasurable,
    score: participationMeasurable
      ? 0.55 * relativeTo(attended, peerPeaks.attended) +
        0.45 * (turnout ?? relativeTo(attended, peerPeaks.attended))
      : 0,
    metrics: {
      attendanceSessions: attended,
      registeredForCompleted: registeredCompleted,
      registeredTotal: registeredAll,
      turnout
    },
    explanation: participationMeasurable
      ? `${attended} verified attendances across completed events` +
        (turnout != null
          ? `, ${Math.round(turnout * 100)}% of registrations showed up`
          : ' (no registration data, judged on attendance volume only)') +
        `, against a peer best of ${peerPeaks.attended}.`
      : 'No completed events in this period, so there is no participation to measure.'
  });

  // --- 3. Member engagement (20) ---
  const engagementMeasurable = totalMembers > 0;
  pillars.push({
    key: 'engagement',
    measured: engagementMeasurable,
    score: engagementMeasurable
      ? 0.7 * (activeMembers / totalMembers) +
        0.3 * relativeTo(totalXp, peerPeaks.xp)
      : 0,
    metrics: {
      totalMembers,
      activeMembers,
      inactiveMembers: totalMembers - activeMembers,
      totalXp
    },
    explanation: engagementMeasurable
      ? `${activeMembers} of ${totalMembers} members were active ` +
        `(attended, earned club XP, or joined) in this period; the club earned ${totalXp} XP.`
      : 'The club currently has no members.'
  });

  // --- 4. Student satisfaction (15) ---
  // Bayesian smoothing with 3 neutral-equivalent prior ratings so a single
  // 5-star cannot outrank a club with 40 steady 4-stars.
  const PRIOR_COUNT = 3;
  const PRIOR_MEAN = 3;
  const satisfactionMeasurable = feedbackCount > 0;
  const smoothed = satisfactionMeasurable
    ? (fb.sum + PRIOR_COUNT * PRIOR_MEAN) / (feedbackCount + PRIOR_COUNT)
    : null;
  pillars.push({
    key: 'satisfaction',
    measured: satisfactionMeasurable,
    score: satisfactionMeasurable ? clamp01((smoothed - 1) / 4) : 0,
    metrics: {
      feedbackCount,
      avgRating,
      smoothedRating: smoothed
    },
    explanation: satisfactionMeasurable
      ? `Average rating ${avgRating.toFixed(2)}/5 from ${feedbackCount} rating(s); ` +
        `smoothed to ${smoothed.toFixed(2)}/5 because the sample is small.`
      : 'No student feedback collected yet for this period, so this pillar is excluded ' +
        'and its weight is redistributed over the measured pillars.'
  });

  // --- 5. Activity consistency (15) ---
  const consistencyMeasurable = completed.length > 0;
  pillars.push({
    key: 'consistency',
    measured: consistencyMeasurable,
    score: consistencyMeasurable
      ? clamp01(conductedMonths.size / elapsedMonths)
      : 0,
    metrics: {
      monthsActive: conductedMonths.size,
      monthsElapsed: elapsedMonths,
      activeMonthKeys: [...conductedMonths].sort()
    },
    explanation: consistencyMeasurable
      ? `Events ran in ${conductedMonths.size} of ${elapsedMonths} elapsed month(s) of this period.`
      : 'No conducted events to measure activity against.'
  });

  const measured = pillars.filter((p) => p.measured);
  const applicableWeight = measured.reduce(
    (sum, p) => sum + SCORE_WEIGHTS.find((w) => w.key === p.key).weight,
    0
  );
  const earned = measured.reduce(
    (sum, p) => sum + p.score * SCORE_WEIGHTS.find((w) => w.key === p.key).weight,
    0
  );

  const weakest = [...measured].sort((a, b) => a.score - b.score)[0];

  return {
    clubId,
    name: club.clubName,
    category: club.category || 'General',
    department: club.department || null,
    leader: club.admin ? String(club.admin) : null,
    createdAt: club.createdAt,
    score: applicableWeight > 0 ? Math.round((earned / applicableWeight) * 1000) / 10 : null,
    applicableWeight,
    excludedPillars: SCORE_WEIGHTS.filter(
      (w) => !measured.some((p) => p.key === w.key)
    ).map((w) => w.key),
    weakestPillar: weakest ? weakest.key : null,
    pillars: pillars.map((p) => ({
      ...p,
      weight: SCORE_WEIGHTS.find((w) => w.key === p.key).weight,
      points: p.measured
        ? Math.round(p.score * SCORE_WEIGHTS.find((w) => w.key === p.key).weight * 10) / 10
        : null
    })),
    metrics: {
      totalMembers,
      activeMembers,
      eventsTotal: events.length,
      eventsCompleted: completed.length,
      eventsUpcoming: upcoming.length,
      eventsCancelled: cancelled.length,
      attendanceSessions: attended,
      registeredTotal: registeredAll,
      feedbackCount,
      avgRating,
      totalXp
    },
    months: months.map((m) => {
      const xpMonth = data.xpByClubMonth.get(`${clubId}|${m}`);
      const attMonth = data.attByClubMonth.get(`${clubId}|${m}`);
      const fbMonth = data.fbByClubMonth.get(clubId)?.get(m);

      return {
        month: m,
        eventsPlanned: events.filter((e) => monthOf(e.date) === m).length,
        eventsCompleted: completed.filter((e) => monthOf(e.date) === m).length,
        eventsCancelled: cancelled.filter((e) => monthOf(e.date) === m).length,
        attended: attMonth?.sessions || 0,
        registered: events
          .filter((e) => monthOf(e.date) === m && e.status !== 'cancelled')
          .reduce((sum, e) => sum + (e.registeredStudents?.length || 0), 0),
        activeMembers:
          new Set([
            ...(attMonth?.users || []),
            ...(xpMonth?.users || []).map(String)
          ]).size || 0,
        xp: xpMonth?.xp || 0,
        feedbackCount: fbMonth?.count || 0,
        avgRating: fbMonth && fbMonth.count ? fbMonth.sum / fbMonth.count : null
      };
    })
  };
};

const peerPeaksFor = (clubResults) => ({
  completed: Math.max(1, ...clubResults.map((r) => r.metrics.eventsCompleted)),
  attended: Math.max(1, ...clubResults.map((r) => r.metrics.attendanceSessions)),
  xp: Math.max(1, ...clubResults.map((r) => r.metrics.totalXp))
});

// Builds a member-count series per month from the MembershipLog.
// count(month) = currentMembers - (logged joins after month) + (logged leaves after month),
// so every point is derived from real logged changes; months before the first
// log entry are flagged as baseline (constant, estimated=true).
const memberGrowthSeries = (club, data, months) => {
  const clubId = String(club._id);
  const current = club.members?.length || 0;
  const totals = data.logsTotals.get(clubId);

  if (!totals) {
    // No logs at all for this club: one honest flat line, flagged.
    return months.map((m) => ({
      month: m,
      members: current,
      joined: null,
      left: null,
      estimated: true
    }));
  }

  const perMonth = data.logsByClubMonth.filter(
    (r) => String(r._id.club) === clubId
  );
  const firstLogMonth = monthOf(totals.firstLog);

  const rows = [];
  // Walk backwards from "now": undo each later month's logged change.
  let count = current;

  for (let i = months.length - 1; i >= 0; i -= 1) {
    const m = months[i];
    const change = perMonth.find((r) => r._id.ym === m);
    rows[i] = {
      month: m,
      members: count,
      joined: change?.joined ?? 0,
      left: change?.left ?? 0,
      estimated: m < firstLogMonth
    };
    if (change) count -= change.joined - change.left;
  }

  return rows;
};

const buildCharts = (clubResults, months, data) => {
  const zero = () =>
    months.map((m) => ({
      month: m,
      attended: 0,
      registered: 0,
      eventsPlanned: 0,
      eventsCompleted: 0,
      eventsCancelled: 0,
      activeMembers: 0,
      feedbackCount: 0,
      feedbackSum: 0
    }));

  const series = zero();

  for (const club of clubResults) {
    club.months.forEach((row, i) => {
      const target = series[i];
      target.attended += row.attended;
      target.registered += row.registered;
      target.eventsPlanned += row.eventsPlanned;
      target.eventsCompleted += row.eventsCompleted;
      target.eventsCancelled += row.eventsCancelled;
      target.activeMembers += row.activeMembers;
      target.feedbackCount += row.feedbackCount;
      target.feedbackSum += (row.avgRating ?? 0) * row.feedbackCount;
    });
  }

  const monthlyParticipation = series.map((s) => ({
    month: s.month,
    attended: s.attended,
    eventsCompleted: s.eventsCompleted
  }));

  const growthByMonth = months.map((m, i) => ({
    month: m,
    joined: 0,
    left: 0,
    members: 0,
    estimated: false
  }));

  for (const club of data.clubs) {
    const rows = memberGrowthSeries(club, data, months);
    rows.forEach((r, i) => {
      growthByMonth[i].joined += r.joined ?? 0;
      growthByMonth[i].left += r.left ?? 0;
      growthByMonth[i].members += r.members;
      growthByMonth[i].estimated =
        growthByMonth[i].estimated || r.estimated;
    });
  }

  const registrationVsAttendance = series.map((s) => ({
    month: s.month,
    registered: s.registered,
    attended: s.attended
  }));

  const eventCompletion = clubResults.reduce(
    (acc, c) => {
      acc.completed += c.metrics.eventsCompleted;
      acc.cancelled += c.metrics.eventsCancelled;
      acc.upcoming += c.metrics.eventsUpcoming;
      return acc;
    },
    { completed: 0, cancelled: 0, upcoming: 0 }
  );

  const engagementTrend = series.map((s) => ({
    month: s.month,
    activeMembers: s.activeMembers
  }));

  const satisfactionTrend = series.map((s) => ({
    month: s.month,
    count: s.feedbackCount,
    avgRating: s.feedbackCount
      ? Math.round((s.feedbackSum / s.feedbackCount) * 100) / 100
      : null
  }));

  const activityTrend = series.map((s) => ({
    month: s.month,
    events: s.eventsPlanned,
    cancelled: s.eventsCancelled
  }));

  return {
    monthlyParticipation,
    memberGrowth: growthByMonth,
    registrationVsAttendance,
    eventCompletion,
    engagementTrend,
    satisfactionTrend,
    activityTrend
  };
};

/**
 * Scores every club matching the filter over [from, to], plus the previous
 * window of equal length for trend deltas.
 */
export const performanceReport = async ({
  from,
  to,
  category = null,
  clubIds = null,
  now = new Date()
}) => {
  const data = await buildWindow({ from, to, category, clubIds });
  const months = monthKeysBetween(from, to);

  const peaks = peerPeaksFor(
    data.clubs.map((club) => ({
      metrics: quickMetrics(club, data, now)
    }))
  );

  const scored = data.clubs.map((club) =>
    scoreClub(club, data, now, months, peaks)
  );

  scored.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  scored.forEach((row, i) => {
    row.rank = row.score != null ? i + 1 : null;
  });

  // ---- previous window (equal length, immediately before) ----
  const spanMs = Math.max(to.getTime() - from.getTime(), 86400000);
  const prevFrom = new Date(from.getTime() - spanMs);
  const prevTo = new Date(from.getTime() - 1);
  const prevMonths = monthKeysBetween(prevFrom, prevTo);

  const prevData = await buildWindow({
    from: prevFrom,
    to: prevTo,
    category,
    clubIds
  });
  const prevPeaks = peerPeaksFor(
    prevData.clubs.map((club) => ({
      metrics: quickMetrics(club, prevData, prevTo)
    }))
  );
  const prevScored = new Map(
    prevData.clubs
      .map((club) => scoreClub(club, prevData, prevTo, prevMonths, prevPeaks))
      .map((r) => [r.clubId, r])
  );

  for (const row of scored) {
    const prev = prevScored.get(row.clubId);
    row.previousScore = prev?.score ?? null;
    row.delta =
      row.score != null && prev?.score != null
        ? Math.round((row.score - prev.score) * 10) / 10
        : null;
  }

  const measured = scored.filter((r) => r.score != null);

  // Distinct active members campus-wide: a student active in three clubs is
  // counted once, unlike the per-club sums which count memberships.
  const rosterUnion = new Set(
    data.clubs.flatMap((c) => (c.members || []).map(String))
  );
  const activeUnion = new Set();

  for (const entry of data.attByClub.values()) {
    for (const u of entry.users) activeUnion.add(u);
  }
  for (const entry of data.xpByClub.values()) {
    for (const u of entry.users || []) activeUnion.add(String(u));
  }
  for (const users of data.joinUsersByClub.values()) {
    for (const u of users) activeUnion.add(u);
  }
  let distinctActive = 0;
  for (const u of activeUnion) if (rosterUnion.has(u)) distinctActive += 1;
  const overallScore =
    measured.length
      ? Math.round(
          (measured.reduce((sum, r) => sum + r.score, 0) / measured.length) * 10
        ) / 10
      : null;

  const overview = {
    totalClubs: data.clubs.length,
    totalMemberships: data.clubs.reduce(
      (sum, c) => sum + (c.members?.length || 0),
      0
    ),
    uniqueMembers: new Set(
      data.clubs.flatMap((c) => (c.members || []).map(String))
    ).size,
    activeMembers: distinctActive,
    eventsConducted: scored.reduce(
      (sum, r) => sum + r.metrics.eventsCompleted,
      0
    ),
    upcomingEvents: scored.reduce(
      (sum, r) => sum + r.metrics.eventsUpcoming,
      0
    ),
    totalParticipation: scored.reduce(
      (sum, r) => sum + r.metrics.attendanceSessions,
      0
    ),
    totalFeedback: scored.reduce((sum, r) => sum + r.metrics.feedbackCount, 0),
    overallScore,
    clubsNeedingImprovement: measured
      .filter((r) => r.score < NEEDS_IMPROVEMENT_THRESHOLD)
      .sort((a, b) => a.score - b.score)
      .slice(0, 10)
      .map((r) => ({
        clubId: r.clubId,
        name: r.name,
        score: r.score,
        weakestPillar: r.weakestPillar,
        delta: r.delta
      })),
    insufficientDataClubs: scored
      .filter((r) => r.score == null)
      .map((r) => ({ clubId: r.clubId, name: r.name }))
  };

  return {
    generatedAt: now.toISOString(),
    window: {
      from: from.toISOString(),
      to: to.toISOString(),
      previousFrom: prevFrom.toISOString(),
      previousTo: prevTo.toISOString(),
      months
    },
    weights: SCORE_WEIGHTS,
    overview,
    ranking: scored,
    charts: buildCharts(scored, months, data)
  };
};

// Cheap totals used to size peer peaks before full scoring.
const quickMetrics = (club, data, now) => {
  const clubId = String(club._id);
  const events = data.eventDocs.filter((e) => String(e.club) === clubId);

  return {
    eventsCompleted: events.filter(
      (e) => e.status !== 'cancelled' && new Date(e.endDate) <= now
    ).length,
    attendanceSessions: data.attByClub.get(clubId)?.sessions || 0,
    totalXp: data.xpByClub.get(clubId)?.totalXp || 0
  };
};

/**
 * Everything one club's detail analytics page needs. The scored row comes from
 * the same peer-normalised campus report the rankings use, so a club's number
 * never changes between the ranking table and its own detail page.
 */
export const clubDetailReport = async (clubId, opts) => {
  const { category = null } = opts || {};
  const report = await performanceReport({ ...opts, category });
  const row = report.ranking.find((r) => r.clubId === String(clubId)) || null;

  if (!row) return null;

  const data = await buildWindow({
    from: new Date(report.window.from),
    to: new Date(report.window.to),
    category: null,
    clubIds: [clubId]
  });

  const club = data.clubs[0];
  const growth = memberGrowthSeries(club, data, report.window.months);

  const memberIds = (club.members || []).map(String);
  const activeSet = new Set(
    [...(data.attByClub.get(String(clubId))?.users || [])]
      .concat((data.xpByClub.get(String(clubId))?.users || []).map(String))
      .concat(data.joinUsersByClub.get(String(clubId)) || [])
  );

  const feedback = await Feedback.find({
    club: oid(clubId),
    createdAt: { $gte: new Date(report.window.from), $lte: new Date(report.window.to) }
  })
    .populate('event', 'title date endDate')
    .populate('user', 'name')
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  // Club-scoped charts derived from the scored row's own monthly series.
  const charts = {
    monthlyParticipation: row.months.map((m) => ({
      month: m.month,
      attended: m.attended,
      eventsCompleted: m.eventsCompleted
    })),
    memberGrowth: growth,
    registrationVsAttendance: row.months.map((m) => ({
      month: m.month,
      registered: m.registered,
      attended: m.attended
    })),
    eventCompletion: {
      completed: row.metrics.eventsCompleted,
      cancelled: row.metrics.eventsCancelled,
      upcoming: row.metrics.eventsUpcoming
    },
    engagementTrend: row.months.map((m) => ({
      month: m.month,
      activeMembers: m.activeMembers
    })),
    satisfactionTrend: row.months.map((m) => ({
      month: m.month,
      count: m.feedbackCount,
      avgRating: m.avgRating
    })),
    activityTrend: row.months.map((m) => ({
      month: m.month,
      events: m.eventsPlanned,
      cancelled: m.eventsCancelled
    }))
  };

  return {
    ...report,
    subject: row,
    charts,
    club: {
      id: String(club._id),
      name: club.clubName,
      category: club.category || 'General',
      department: club.department || null,
      createdAt: club.createdAt,
      memberIds
    },
    growth,
    activeMemberIds: [...activeSet].filter((u) => memberIds.includes(u)),
    inactiveMemberIds: memberIds.filter((u) => !activeSet.has(u)),
    feedback: feedback.map((f) => ({
      id: String(f._id),
      rating: f.rating,
      comment: f.comment,
      studentName: f.user?.name || 'Anonymous',
      eventTitle: f.event?.title || null,
      eventDate: f.event?.date || null,
      createdAt: f.createdAt
    })),
    standing: {
      rank: row.rank,
      totalRanked: report.ranking.filter((r) => r.score != null).length,
      score: row.score,
      scope: category ? `category: ${category}` : 'campus-wide'
    }
  };
};

export const validObjectId = (value) => mongoose.isValidObjectId(value);
