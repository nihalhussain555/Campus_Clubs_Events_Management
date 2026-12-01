import PDFDocument from 'pdfkit';
import mongoose from 'mongoose';
import Club from '../models/Club.js';
import {
  performanceReport,
  clubDetailReport,
  semesterWindow,
  SCORE_WEIGHTS,
  SEMESTER_KEYS,
  NEEDS_IMPROVEMENT_THRESHOLD
} from '../services/clubPerformanceService.js';

const DAY = 86400000;
const DEFAULT_LOOKBACK_DAYS = 365;

const fail = (res, error, message) => {
  console.error(message, error);
  res.status(500).json({ message, error: error.message });
};

const isIsoDate = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value));

/**
 * Resolves ?from/?to/?semester/?academicYear/?category/?clubIds into a window.
 * Explicit dates win over semester/year presets; the default window is the
 * trailing 12 months.
 */
const parseWindow = (query) => {
  const errors = [];
  const now = new Date();

  let from = null;
  let to = null;

  const semester = SEMESTER_KEYS.includes(query.semester)
    ? query.semester
    : null;
  const academicYear = Number.parseInt(query.academicYear, 10);
  const yearValid =
    Number.isInteger(academicYear) && academicYear >= 2000 && academicYear <= 2100;

  if (query.semester && !semester) {
    errors.push(`semester must be one of ${SEMESTER_KEYS.join(', ')}`);
  }
  if (query.academicYear && !yearValid) {
    errors.push('academicYear must be a 4-digit year');
  }

  if (query.from || query.to) {
    if (query.from && !isIsoDate(query.from)) errors.push('from must be YYYY-MM-DD');
    if (query.to && !isIsoDate(query.to)) errors.push('to must be YYYY-MM-DD');

    if (!errors.length) {
      from = query.from ? new Date(`${query.from}T00:00:00Z`) : new Date(now.getTime() - DEFAULT_LOOKBACK_DAYS * DAY);
      to = query.to ? new Date(`${query.to}T23:59:59Z`) : now;

      if (from >= to) errors.push('from must be before to');
    }
  } else if (semester && yearValid) {
    const win = semesterWindow(semester, academicYear);
    from = win.from;
    to = win.to;
  } else if (yearValid) {
    from = new Date(Date.UTC(academicYear, 0, 1));
    to = new Date(Date.UTC(academicYear, 11, 31, 23, 59, 59));
  } else {
    to = now;
    from = new Date(now.getTime() - DEFAULT_LOOKBACK_DAYS * DAY);
  }

  const category =
    typeof query.category === 'string' && query.category.trim()
      ? query.category.trim()
      : null;

  let clubIds = null;

  if (typeof query.clubIds === 'string' && query.clubIds.trim()) {
    const parts = query.clubIds.split(',').map((s) => s.trim()).filter(Boolean);
    const valid = parts.filter(mongoose.isValidObjectId);

    if (valid.length !== parts.length) {
      errors.push('clubIds contains invalid ids');
    }

    clubIds = valid.slice(0, 20);
  }

  return { errors, window: { from, to, category, clubIds } };
};

// Clubs a club_leader runs. Admins get null (= unrestricted).
const leaderClubIds = async (user) => {
  if (user.effectiveRole === 'admin') return null;

  const clubs = await Club.find({ admin: user.id }).select('_id').lean();
  return clubs.map((c) => String(c._id));
};

// Strips a scored row down to what every signed-in student may see.
const publicRow = (row) => ({
  clubId: row.clubId,
  name: row.name,
  category: row.category,
  score: row.score,
  rank: row.rank,
  delta: row.delta,
  previousScore: row.previousScore,
  excludedPillars: row.excludedPillars,
  pillars: row.pillars.map(({ key, points, measured, weight }) => ({
    key,
    points,
    measured,
    weight
  }))
});

const fullRow = (row) => row;

/**
 * Splits a finished report into what the requester may see.
 * - admin: everything.
 * - club_leader: everything for their own clubs, public rows elsewhere.
 * - student: public rows only (used by the public endpoint).
 */
const scopeReport = (report, user, ownClubIds) => {
  const isPrivileged = user.effectiveRole === 'admin';
  const own = new Set(ownClubIds || []);

  const visibleRanking = report.ranking.map((row) =>
    isPrivileged || own.has(row.clubId) ? fullRow(row) : publicRow(row)
  );

  const privilegedRows = report.ranking.filter(
    (row) => isPrivileged || own.has(row.clubId)
  );

  const overview = isPrivileged
    ? report.overview
    : {
        ...report.overview,
        // A leader's "campus" numbers describe their own clubs only.
        totalClubs: privilegedRows.length,
        totalMemberships: privilegedRows.reduce(
          (sum, r) => sum + r.metrics.totalMembers,
          0
        ),
        uniqueMembers: privilegedRows.reduce(
          (sum, r) => sum + r.metrics.totalMembers,
          0
        ),
        activeMembers: privilegedRows.reduce(
          (sum, r) => sum + r.metrics.activeMembers,
          0
        ),
        eventsConducted: privilegedRows.reduce(
          (sum, r) => sum + r.metrics.eventsCompleted,
          0
        ),
        upcomingEvents: privilegedRows.reduce(
          (sum, r) => sum + r.metrics.eventsUpcoming,
          0
        ),
        totalParticipation: privilegedRows.reduce(
          (sum, r) => sum + r.metrics.attendanceSessions,
          0
        ),
        totalFeedback: privilegedRows.reduce(
          (sum, r) => sum + r.metrics.feedbackCount,
          0
        ),
        overallScore: (() => {
          const scoredRows = privilegedRows.filter((r) => r.score != null);

          return scoredRows.length
            ? Math.round(
                (scoredRows.reduce((s, r) => s + r.score, 0) /
                  scoredRows.length) *
                  10
              ) / 10
            : null;
        })()
      };

  return { ...report, overview, ranking: visibleRanking };
};

// =====================================================
// GET /api/analytics/meta  (any signed-in user)
// =====================================================
export const getAnalyticsMeta = async (req, res) => {
  try {
    const [clubs, categoryDocs] = await Promise.all([
      Club.find({}).select('clubName category admin').lean(),
      Club.distinct('category')
    ]);

    const own = await leaderClubIds(req.user);
    const currentYear = new Date().getUTCFullYear();
    const years = [];

    for (let y = currentYear; y >= currentYear - 5; y -= 1) years.push(y);

    res.status(200).json({
      categories: categoryDocs.filter(Boolean).sort(),
      semesters: SEMESTER_KEYS,
      years,
      defaultLookbackDays: DEFAULT_LOOKBACK_DAYS,
      weights: SCORE_WEIGHTS,
      needsImprovementThreshold: NEEDS_IMPROVEMENT_THRESHOLD,
      clubs: clubs.map((c) => ({
        id: String(c._id),
        name: c.clubName,
        category: c.category || 'General',
        // The id of the leader itself tells a leader which clubs are theirs.
        mine: own ? own.includes(String(c._id)) : true
      }))
    });
  } catch (error) {
    fail(res, error, 'Failed to load analytics metadata');
  }
};

// =====================================================
// GET /api/analytics/rankings  (admin + club leader)
// =====================================================
export const getRankings = async (req, res) => {
  try {
    const { errors, window } = parseWindow(req.query);

    if (errors.length) {
      return res.status(400).json({ message: errors.join('; ') });
    }

    const own = await leaderClubIds(req.user);
    const report = await performanceReport(window);

    res.status(200).json(scopeReport(report, req.user, own));
  } catch (error) {
    fail(res, error, 'Failed to build the club performance report');
  }
};

// =====================================================
// GET /api/analytics/public  (students: rankings only, no internal data)
// =====================================================
export const getPublicRankings = async (req, res) => {
  try {
    const { errors, window } = parseWindow(req.query);

    if (errors.length) {
      return res.status(400).json({ message: errors.join('; ') });
    }

    const report = await performanceReport(window);

    res.status(200).json({
      generatedAt: report.generatedAt,
      window: report.window,
      weights: SCORE_WEIGHTS,
      overview: {
        totalClubs: report.overview.totalClubs,
        upcomingEvents: report.overview.upcomingEvents,
        eventsConducted: report.overview.eventsConducted,
        totalFeedback: report.overview.totalFeedback
      },
      ranking: report.ranking.map(publicRow)
    });
  } catch (error) {
    fail(res, error, 'Failed to build public rankings');
  }
};

// =====================================================
// GET /api/analytics/clubs/:id  (admin + that club's leader)
// =====================================================
export const getClubDetail = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid club id' });
    }

    const club = await Club.findById(id)
      .select('clubName description category department logo admin members createdAt')
      .populate('admin', 'name')
      .lean();

    if (!club) return res.status(404).json({ message: 'Club not found' });

    const isPrivileged = req.user.effectiveRole === 'admin';
    const isOwner = String(club.admin?._id || club.admin) === req.user.id;

    if (!isPrivileged && !isOwner) {
      return res
        .status(403)
        .json({ message: 'Only the club leader or an admin can view club analytics' });
    }

    const { errors, window } = parseWindow(req.query);

    if (errors.length) {
      return res.status(400).json({ message: errors.join('; ') });
    }

    const detail = await clubDetailReport(id, {
      from: window.from,
      to: window.to,
      category: null
    });

    if (!detail) return res.status(404).json({ message: 'Club not found' });

    res.status(200).json({
      ...detail,
      isOwner,
      club: {
        ...detail.club,
        description: club.description,
        logo: club.logo || null,
        leaderName: club.admin?.name || null
      }
    });
  } catch (error) {
    fail(res, error, 'Failed to build club detail analytics');
  }
};

// =====================================================
// GET /api/analytics/compare?clubIds=a,b,c  (2-6 clubs)
// =====================================================
export const compareClubs = async (req, res) => {
  try {
    const ids = String(req.query.clubIds || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (ids.length < 2 || ids.length > 6) {
      return res
        .status(400)
        .json({ message: 'Provide between 2 and 6 club ids to compare' });
    }

    if (!ids.every(mongoose.isValidObjectId)) {
      return res.status(400).json({ message: 'clubIds contains invalid ids' });
    }

    const { errors, window } = parseWindow(req.query);

    if (errors.length) {
      return res.status(400).json({ message: errors.join('; ') });
    }

    const own = await leaderClubIds(req.user);
    const report = await performanceReport({ ...window, clubIds: ids });
    const scoped = scopeReport(report, req.user, own);

    res.status(200).json({
      window: scoped.window,
      weights: SCORE_WEIGHTS,
      clubs: scoped.ranking
    });
  } catch (error) {
    fail(res, error, 'Failed to compare clubs');
  }
};

// =====================================================
// CSV export
// =====================================================
const csvCell = (value) => {
  if (value === null || value === undefined) return '';

  const text = String(value);

  if (/^[=+\-@\t\r]/.test(text)) return `"'${text.replace(/"/g, '""')}"`;

  return `"${text.replace(/"/g, '""')}"`;
};

export const exportRankingsCsv = async (req, res) => {
  try {
    const { errors, window } = parseWindow(req.query);

    if (errors.length) {
      return res.status(400).json({ message: errors.join('; ') });
    }

    const own = await leaderClubIds(req.user);
    const report = await performanceReport(window);
    const isPrivileged = req.user.effectiveRole === 'admin';
    const ownSet = new Set(own || []);

    const header = [
      'rank',
      'club',
      'category',
      'score',
      'previous_score',
      'delta',
      'members',
      'active_members',
      'events_total',
      'events_completed',
      'events_cancelled',
      'attendance_sessions',
      'feedback_count',
      'avg_rating',
      'total_xp',
      'weakest_pillar',
      'excluded_pillars'
    ];

    const lines = [header.join(',')];

    for (const row of report.ranking) {
      const full = isPrivileged || ownSet.has(row.clubId);
      const m = full ? row.metrics : {};

      lines.push(
        [
          row.rank,
          row.name,
          row.category,
          row.score,
          full ? row.previousScore : null,
          row.delta,
          full ? m.totalMembers : null,
          full ? m.activeMembers : null,
          full ? m.eventsTotal : null,
          full ? m.eventsCompleted : null,
          full ? m.eventsCancelled : null,
          full ? m.attendanceSessions : null,
          full ? m.feedbackCount : null,
          full && m.avgRating != null ? m.avgRating.toFixed(2) : null,
          full ? m.totalXp : null,
          full ? row.weakestPillar : null,
          row.excludedPillars.join('|')
        ]
          .map(csvCell)
          .join(',')
      );
    }

    const filename = `club-performance-${window.from.toISOString().slice(0, 10)}_` +
      `${window.to.toISOString().slice(0, 10)}.csv`;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    return res.status(200).send(lines.join('\r\n'));
  } catch (error) {
    fail(res, error, 'Failed to export analytics CSV');
  }
};

// =====================================================
// PDF reports
// =====================================================
const BRAND = '#145f82';
const INK = '#050505';
const MUTED = '#64748b';

const pdfHeader = (doc, title, subtitle) => {
  doc.fontSize(20).fillColor(BRAND).text('Campus Clubs - Performance Report', {
    align: 'left'
  });
  doc.fontSize(13).fillColor(INK).text(title);
  doc.fontSize(9).fillColor(MUTED).text(subtitle);
  doc.moveDown(0.6);
  doc
    .strokeColor('#bcddeb')
    .lineWidth(1)
    .moveTo(doc.page.margins.left, doc.y)
    .lineTo(doc.page.width - doc.page.margins.right, doc.y)
    .stroke();
  doc.moveDown(0.8);
};

const pdfTable = (doc, header, rows) => {
  const usable = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const colWidth = usable / header.length;

  const drawRow = (cells, isHead) => {
    if (doc.y > doc.page.height - doc.page.margins.bottom - 24) {
      doc.addPage();
    }

    const startY = doc.y;

    doc.fontSize(8).fillColor(isHead ? BRAND : INK);

    cells.forEach((cell, i) => {
      doc.text(String(cell ?? ''), doc.page.margins.left + i * colWidth, startY, {
        width: colWidth - 6,
        ellipsis: true,
        lineBreak: false
      });
    });

    doc.moveTo(doc.page.margins.left, startY + 14)
      .lineTo(doc.page.width - doc.page.margins.right, startY + 14)
      .strokeColor('#e2e8f0')
      .lineWidth(0.5)
      .stroke();

    doc.y = startY + 18;
  };

  drawRow(header, true);
  for (const row of rows) drawRow(row, false);
};

const pdfScoreBlock = (doc, clubRow) => {
  doc.fontSize(11).fillColor(BRAND).text(`Score breakdown - ${clubRow.name}`);
  doc.moveDown(0.2);

  const rows = clubRow.pillars.map((p) => [
    p.label || SCORE_WEIGHTS.find((w) => w.key === p.key)?.label,
    p.measured ? `${p.points ?? 0} / ${p.weight}` : 'excluded (no data)',
    p.explanation
  ]);

  pdfTable(doc, ['Pillar', 'Points', 'Why'], rows);
};

const pdfMethodology = (doc) => {
  doc.fontSize(11).fillColor(BRAND).text('How the performance score works');
  doc.moveDown(0.2);
  doc.fontSize(8).fillColor(MUTED);

  for (const w of SCORE_WEIGHTS) {
    doc.text(`${w.label}: ${w.weight} points. ${w.description}`);
    doc.moveDown(0.15);
  }

  doc.text(
    'Pillars with no data in the period are excluded and their weight is redistributed, ' +
      'so clubs are never penalised for data the system has not collected yet. ' +
      'All figures come from real events, attendance, XP and feedback records.'
  );
};

const sendPdf = (res, doc, filename) => {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  doc.pipe(res);
};

export const exportReportPdf = async (req, res) => {
  try {
    const type = ['club', 'semester', 'annual'].includes(req.query.type)
      ? req.query.type
      : 'semester';

    const query = { ...req.query };

    if (type === 'semester') {
      if (!query.semester || !query.academicYear) {
        return res
          .status(400)
          .json({ message: 'semester reports need semester and academicYear' });
      }
    }

    if (type === 'annual' && !query.academicYear) {
      return res.status(400).json({ message: 'annual reports need academicYear' });
    }

    const { errors, window } = parseWindow(query);

    if (errors.length) {
      return res.status(400).json({ message: errors.join('; ') });
    }

    const own = await leaderClubIds(req.user);
    const isPrivileged = req.user.effectiveRole === 'admin';
    const doc = new PDFDocument({ size: 'A4', margin: 44 });

    if (type === 'club') {
      const { clubId } = query;

      if (!mongoose.isValidObjectId(clubId)) {
        return res.status(400).json({ message: 'clubId is required for club reports' });
      }

      if (!isPrivileged && !(own || []).includes(String(clubId))) {
        return res
          .status(403)
          .json({ message: 'You can only export reports for your own club' });
      }

      const detail = await clubDetailReport(clubId, {
        from: window.from,
        to: window.to
      });

      if (!detail) {
        return res.status(404).json({ message: 'Club not found' });
      }

      const clubRow = detail.subject;

      sendPdf(res, doc, `club-report-${clubRow.name.replace(/[^a-z0-9]+/gi, '-')}.pdf`);

      pdfHeader(
        doc,
        clubRow.name,
        `Period: ${detail.window.from.slice(0, 10)} to ${detail.window.to.slice(0, 10)} - generated ${detail.generatedAt.slice(0, 10)}`
      );

      doc.fontSize(28).fillColor(BRAND).text(clubRow.score != null ? `${clubRow.score}` : 'n/a', {
        continued: true
      });
      doc.fontSize(11).fillColor(MUTED).text(' / 100 performance score');

      doc
        .fontSize(9)
        .fillColor(INK)
        .text(
          `Rank ${clubRow.rank ?? '-'} in this selection` +
            (detail.standing?.rank
              ? `, rank ${detail.standing.rank} of ${detail.standing.totalRanked} (${detail.standing.scope})`
              : '') +
            `. Members: ${clubRow.metrics.totalMembers} (${clubRow.metrics.activeMembers} active). ` +
            `Events: ${clubRow.metrics.eventsCompleted} completed, ${clubRow.metrics.eventsUpcoming} upcoming, ` +
            `${clubRow.metrics.eventsCancelled} cancelled. Attendance: ${clubRow.metrics.attendanceSessions}. ` +
            `Feedback: ${clubRow.metrics.feedbackCount} rating(s)` +
            (clubRow.metrics.avgRating != null
              ? `, avg ${clubRow.metrics.avgRating.toFixed(2)}/5`
              : ' - none yet') +
            '. Previous-period score: ' +
            (clubRow.previousScore != null ? clubRow.previousScore : 'no data') +
            '.'
        );

      doc.moveDown(0.8);
      pdfScoreBlock(doc, clubRow);

      doc.moveDown(0.6);
      doc.fontSize(11).fillColor(BRAND).text('Monthly activity');
      pdfTable(
        doc,
        ['Month', 'Events', 'Completed', 'Attendance', 'Active', 'Feedback', 'Avg rating'],
        clubRow.months.map((m) => [
          m.month,
          m.eventsPlanned,
          m.eventsCompleted,
          m.attended,
          m.activeMembers,
          m.feedbackCount,
          m.avgRating != null ? m.avgRating.toFixed(1) : '-'
        ])
      );

      doc.moveDown(1);
      pdfMethodology(doc);
    } else {
      const report = await performanceReport(window);
      const scoped = scopeReport(report, req.user, own);

      sendPdf(
        res,
        doc,
        `${type}-club-performance-report.pdf`
      );

      pdfHeader(
        doc,
        type === 'semester'
          ? `Semester report: ${query.semester} ${query.academicYear}`
          : `Annual report: ${query.academicYear}`,
        `Period: ${window.from.toISOString().slice(0, 10)} to ${window.to.toISOString().slice(0, 10)} - generated ${report.generatedAt.slice(0, 10)}`
      );

      const o = scoped.overview;

      doc.fontSize(9).fillColor(INK).text(
        `Clubs: ${o.totalClubs}. Memberships: ${o.totalMemberships}. ` +
          `Active members: ${o.activeMembers}. Events conducted: ${o.eventsConducted}. ` +
          `Upcoming events: ${o.upcomingEvents}. Total participation: ${o.totalParticipation}. ` +
          `Overall performance score: ${o.overallScore ?? 'no data'}.`
      );

      doc.moveDown(0.8);
      doc.fontSize(11).fillColor(BRAND).text('Club rankings');

      pdfTable(
        doc,
        ['#', 'Club', 'Category', 'Score', 'Prev', 'Delta', 'Events', 'Attendance', 'Feedback'],
        scoped.ranking.map((r) => [
          r.rank ?? '-',
          r.name,
          r.category,
          r.score ?? 'no data',
          r.previousScore ?? '-',
          r.delta ?? '-',
          r.metrics?.eventsCompleted ?? '-',
          r.metrics?.attendanceSessions ?? '-',
          r.metrics?.feedbackCount ?? '-'
        ])
      );

      if (o.clubsNeedingImprovement.length) {
        doc.moveDown(0.8);
        doc.fontSize(11).fillColor('#c2703d').text('Clubs needing attention (score < 50)');
        pdfTable(
          doc,
          ['Club', 'Score', 'Weakest pillar', 'Delta'],
          o.clubsNeedingImprovement.map((c) => [
            c.name,
            c.score,
            c.weakestPillar,
            c.delta ?? '-'
          ])
        );
      }

      doc.moveDown(1);
      pdfMethodology(doc);
    }

    doc.end();
    return undefined;
  } catch (error) {
    if (!res.headersSent) {
      fail(res, error, 'Failed to export PDF report');
    } else {
      res.end();
    }
  }
};
