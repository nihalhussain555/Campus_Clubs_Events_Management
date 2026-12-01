import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  CalendarCheck,
  CalendarClock,
  FileText,
  LineChart,
  Medal,
  MessagesSquare,
  PieChart,
  Users,
  UsersRound,
  Zap
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart as RePieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import Navbar from '../components/Navbar';
import LoadingScreen from '../components/LoadingScreen';
import Toast from '../components/Toast';
import { analyticsAPI } from '../services/api';
import {
  CHART_COLORS,
  ChartCard,
  DeltaBadge,
  MethodologyCard,
  PILLAR_LABELS,
  PillarBars,
  ScorePill,
  STATUS_COLORS,
  downloadBlob,
  formatMonth,
  useChartTheme
} from '../components/AnalyticsKit';

const StatCard = ({ icon: Icon, label, value, sub }) => (
  <div className="metric-card">
    <div className="flex items-center justify-between">
      <p className="text-[11px] font-black uppercase tracking-wider text-slate-500">
        {label}
      </p>
      <div className="icon-tile h-9 w-9 shrink-0">
        <Icon size={16} />
      </div>
    </div>
    <p className="mt-2 text-2xl font-black text-[#073c57] dark:text-slate-100">
      {value}
    </p>
    {sub && <p className="mt-1 text-[11px] text-slate-500">{sub}</p>}
  </div>
);

const Stars = ({ rating }) => (
  <span className="text-sm font-black text-[#c2703d]" aria-label={`${rating} of 5`}>
    {'★'.repeat(rating)}
    <span className="text-slate-300 dark:text-slate-600">{'★'.repeat(5 - rating)}</span>
  </span>
);

const ClubDetailAnalytics = () => {
  const { id } = useParams();

  const chart = useChartTheme();

  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [showMethodology, setShowMethodology] = useState(false);

  const [filters, setFilters] = useState({
    from: '',
    to: '',
    semester: '',
    academicYear: ''
  });

  const params = useMemo(() => {
    const p = {};
    if (filters.from) p.from = filters.from;
    if (filters.to) p.to = filters.to;
    if (filters.semester) p.semester = filters.semester;
    if (filters.academicYear) p.academicYear = filters.academicYear;
    return p;
  }, [filters]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const { data } = await analyticsAPI.getClubDetail(id, params);
      setDetail(data);
    } catch (err) {
      const status = err.response?.status;
      setError(
        err.response?.data?.message ||
          (status === 403
            ? 'Only the club leader or an admin can view these analytics.'
            : status === 404
              ? 'Club not found.'
              : 'Failed to load club analytics.')
      );
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, params]);

  useEffect(() => {
    load();
  }, [load]);

  const exportClubPdf = async () => {
    setExporting(true);
    try {
      const res = await analyticsAPI.exportPdf({ ...params, type: 'club', clubId: id });
      downloadBlob(res.data, `club-report-${detail?.club?.name || id}.pdf`);
    } catch {
      setToast({ message: 'PDF export failed', type: 'error' });
    } finally {
      setExporting(false);
    }
  };

  if (loading) return <LoadingScreen message="Loading club analytics..." />;

  const subject = detail?.subject;
  const charts = detail?.charts;
  const metrics = subject?.metrics;

  const completionSum =
    charts && charts.eventCompletion.completed + charts.eventCompletion.cancelled;
  const completionRate = completionSum
    ? Math.round((charts.eventCompletion.completed / completionSum) * 100)
    : null;

  return (
    <div className="app-page">
      <Navbar />

      <main className="page-section pt-8">
        <div className="page-container">
          <Link
            to="/analytics"
            className="inline-flex items-center gap-1.5 text-sm font-bold text-[#145f82] hover:underline"
          >
            <ArrowLeft size={15} /> Back to all clubs
          </Link>

          {error && (
            <div className="app-card mt-4 border-red-200">
              <p className="text-sm font-black text-red-700">
                Cannot open this dashboard
              </p>
              <p className="mt-1 text-sm text-slate-600">{error}</p>
              <button type="button" onClick={load} className="btn-secondary mt-3">
                Retry
              </button>
            </div>
          )}

          {!error && detail && subject && (
            <>
              <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="icon-tile h-14 w-14 overflow-hidden">
                    {detail.club.logo ? (
                      <img
                        src={detail.club.logo}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <UsersRound size={24} />
                    )}
                  </div>
                  <div>
                    <p className="eyebrow">Club analytics</p>
                    <h1 className="display-title mt-0.5">{detail.club.name}</h1>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="chip">{detail.club.category}</span>
                      {detail.club.department && (
                        <span className="chip">{detail.club.department}</span>
                      )}
                      {detail.club.leaderName && (
                        <span>Leader: {detail.club.leaderName}</span>
                      )}
                    </p>
                    {detail.club.description && (
                      <p className="mt-2 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
                        {detail.club.description}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-col items-end gap-2">
                  <button
                    type="button"
                    onClick={exportClubPdf}
                    disabled={exporting}
                    className="btn-secondary flex items-center gap-2"
                  >
                    <FileText size={14} />
                    {exporting ? 'Preparing...' : 'Export club PDF'}
                  </button>
                </div>
              </div>

              {/* ------------------------------------------------ period + score */}
              <div className="app-card mt-6 flex flex-wrap items-center gap-6">
                <div className="flex items-center gap-4">
                  <ScorePill score={subject.score} size="lg" />
                  <div>
                    <p className="text-xs font-black uppercase tracking-wider text-slate-500">
                      Performance score
                    </p>
                    <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
                      {detail.standing
                        ? `Rank #${detail.standing.rank ?? '-'} of ${detail.standing.totalRanked} (${detail.standing.scope})`
                        : null}
                    </p>
                    <p className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                      vs previous period:{' '}
                      {subject.previousScore != null ? subject.previousScore : 'no data'}{' '}
                      <DeltaBadge delta={subject.delta} />
                    </p>
                  </div>
                </div>

                <div className="ml-auto flex flex-wrap items-end gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="field-label">From</span>
                    <input
                      type="date"
                      className="field"
                      value={filters.from}
                      onChange={(e) =>
                        setFilters((f) => ({
                          ...f,
                          from: e.target.value,
                          semester: '',
                          academicYear: ''
                        }))
                      }
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="field-label">To</span>
                    <input
                      type="date"
                      className="field"
                      value={filters.to}
                      onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))}
                    />
                  </label>
                  <div className="flex gap-2">
                    <button type="button" onClick={load} className="btn-primary">
                      Apply
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setFilters({ from: '', to: '', semester: '', academicYear: '' })
                      }
                      className="btn-soft"
                    >
                      Reset
                    </button>
                  </div>
                </div>
              </div>

              <p className="mt-2 text-xs text-slate-500">
                Period{' '}
                {detail.window?.from?.slice(0, 10)} to {detail.window?.to?.slice(0, 10)}{' '}
                - every figure below comes from live attendance, event, XP and
                feedback records.
              </p>

              {subject.score == null && (
                <div className="app-card mt-4 flex items-start gap-3 border-amber-200">
                  <AlertTriangle size={18} className="mt-0.5 shrink-0 text-[#c2703d]" />
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    No pillar has enough real activity in this period to produce a
                    score. Nothing is invented here - widen the date range or check
                    back once the club has run events.
                  </p>
                </div>
              )}

              {/* ------------------------------------------------ KPIs */}
              <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
                <StatCard
                  icon={Users}
                  label="Members"
                  value={metrics.totalMembers}
                  sub={`${detail.activeMemberIds.length} active in period`}
                />
                <StatCard
                  icon={UsersRound}
                  label="Inactive members"
                  value={detail.inactiveMemberIds.length}
                  sub="no attendance, XP or join in period"
                />
                <StatCard
                  icon={CalendarCheck}
                  label="Events completed"
                  value={metrics.eventsCompleted}
                  sub={`${metrics.eventsUpcoming} upcoming, ${metrics.eventsCancelled} cancelled`}
                />
                <StatCard
                  icon={CalendarClock}
                  label="Total registrations"
                  value={metrics.registeredTotal}
                  sub="across events in period"
                />
                <StatCard
                  icon={BarChart3}
                  label="Attendances"
                  value={metrics.attendanceSessions}
                  sub="verified check-ins"
                />
                <StatCard
                  icon={MessagesSquare}
                  label="Avg rating"
                  value={metrics.avgRating != null ? `${metrics.avgRating.toFixed(2)}/5` : 'No data'}
                  sub={`${metrics.feedbackCount} feedback rating(s)`}
                />
                <StatCard
                  icon={Zap}
                  label="XP earned"
                  value={metrics.totalXp}
                  sub="by club members in period"
                />
                <StatCard
                  icon={Medal}
                  label="Campus rank"
                  value={detail.standing ? `#${detail.standing.rank ?? '-'}` : '-'}
                  sub={detail.standing?.scope}
                />
              </div>

              {/* ------------------------------------------------ score breakdown */}
              <section className="app-card mt-6">
                <h3 className="flex items-center gap-2 text-sm font-black text-[#073c57] dark:text-slate-100">
                  <Activity size={16} className="text-[#145f82]" /> Score breakdown
                </h3>
                <div className="mt-4">
                  <PillarBars
                    pillars={subject.pillars.map((p) => ({
                      ...p,
                      label:
                        (detail.weights?.find((w) => w.key === p.key) || {}).label ||
                        PILLAR_LABELS[p.key]
                    }))}
                  />
                </div>
                {subject.excludedPillars?.length > 0 && (
                  <p className="mt-3 text-[11px] text-slate-500">
                    Excluded for lack of data: {subject.excludedPillars.join(', ')}{' '}
                    - their weight was redistributed across the measured pillars
                    rather than scored as zero.
                  </p>
                )}
              </section>

              {/* ------------------------------------------------ charts */}
              <div className="mt-6 grid gap-4 lg:grid-cols-2">
                <ChartCard
                  icon={UsersRound}
                  title="Member growth"
                  subtitle="Estimated member count at each month end"
                  footnote={
                    charts.memberGrowth.some((r) => r.estimated)
                      ? 'Months before join/leave logging began are shown as the current-roster baseline (estimated).'
                      : 'Every point comes from logged joins and departures.'
                  }
                >
                  <ResponsiveContainer width="100%" height={240}>
                    <AreaChart data={charts.memberGrowth}>
                      <defs>
                        <linearGradient id="detailGrowthFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={CHART_COLORS[1]} stopOpacity={0.5} />
                          <stop offset="100%" stopColor={CHART_COLORS[1]} stopOpacity={0.05} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                      <XAxis
                        dataKey="month"
                        tickFormatter={formatMonth}
                        tick={{ fontSize: 11, fill: chart.axis }}
                      />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: chart.axis }} />
                      <Tooltip
                        contentStyle={chart.tooltipStyle}
                        labelFormatter={(m) => formatMonth(m)}
                      />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Area
                        type="monotone"
                        dataKey="members"
                        name="Members"
                        stroke={CHART_COLORS[1]}
                        fill="url(#detailGrowthFill)"
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </ChartCard>

                <ChartCard
                  icon={LineChart}
                  title="Monthly participation"
                  subtitle="Verified attendances and completed events per month"
                >
                  <ResponsiveContainer width="100%" height={240}>
                    <ComposedChart data={charts.monthlyParticipation}>
                      <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                      <XAxis
                        dataKey="month"
                        tickFormatter={formatMonth}
                        tick={{ fontSize: 11, fill: chart.axis }}
                      />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: chart.axis }} />
                      <Tooltip
                        contentStyle={chart.tooltipStyle}
                        labelFormatter={(m) => formatMonth(m)}
                      />
                      <Legend
                        formatter={(v) =>
                          v === 'attended' ? 'Attendances' : 'Events completed'
                        }
                        wrapperStyle={{ fontSize: 12 }}
                      />
                      <Bar dataKey="attended" fill={CHART_COLORS[0]} radius={[4, 4, 0, 0]} />
                      <Line
                        type="monotone"
                        dataKey="eventsCompleted"
                        stroke={CHART_COLORS[5]}
                        strokeWidth={2}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </ChartCard>

                <ChartCard
                  icon={BarChart3}
                  title="Registration vs attendance"
                  subtitle="Do registered students actually show up?"
                >
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={charts.registrationVsAttendance}>
                      <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                      <XAxis
                        dataKey="month"
                        tickFormatter={formatMonth}
                        tick={{ fontSize: 11, fill: chart.axis }}
                      />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: chart.axis }} />
                      <Tooltip
                        contentStyle={chart.tooltipStyle}
                        labelFormatter={(m) => formatMonth(m)}
                      />
                      <Legend wrapperStyle={{ fontSize: 12 }} />
                      <Bar dataKey="registered" fill={CHART_COLORS[3]} radius={[4, 4, 0, 0]} />
                      <Bar dataKey="attended" fill={CHART_COLORS[0]} radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </ChartCard>

                <ChartCard
                  icon={PieChart}
                  title="Event completion"
                  subtitle="Completed, upcoming and cancelled events in the period"
                  chips={
                    completionRate != null
                      ? [`${completionRate}% of finished events completed`]
                      : []
                  }
                >
                  {charts.eventCompletion.completed +
                    charts.eventCompletion.upcoming +
                    charts.eventCompletion.cancelled === 0 ? (
                    <p className="py-16 text-center text-sm text-slate-500">
                      No events in this period.
                    </p>
                  ) : (
                    <ResponsiveContainer width="100%" height={240}>
                      <RePieChart>
                        <Pie
                          data={[
                            { name: 'Completed', value: charts.eventCompletion.completed },
                            { name: 'Upcoming', value: charts.eventCompletion.upcoming },
                            { name: 'Cancelled', value: charts.eventCompletion.cancelled }
                          ].filter((d) => d.value > 0)}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={58}
                          outerRadius={88}
                          paddingAngle={2}
                        >
                          {[
                            STATUS_COLORS.completed,
                            STATUS_COLORS.upcoming,
                            STATUS_COLORS.cancelled
                          ].map((color, i) => (
                            <Cell key={color} fill={color} index={i} />
                          ))}
                        </Pie>
                        <Tooltip contentStyle={chart.tooltipStyle} />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                      </RePieChart>
                    </ResponsiveContainer>
                  )}
                </ChartCard>

                <ChartCard
                  icon={Users}
                  title="Engagement trend"
                  subtitle="Distinct active members (attendance or XP) per month"
                >
                  <ResponsiveContainer width="100%" height={240}>
                    <AreaChart data={charts.engagementTrend}>
                      <defs>
                        <linearGradient id="detailEngageFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={CHART_COLORS[2]} stopOpacity={0.45} />
                          <stop offset="100%" stopColor={CHART_COLORS[2]} stopOpacity={0.05} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                      <XAxis
                        dataKey="month"
                        tickFormatter={formatMonth}
                        tick={{ fontSize: 11, fill: chart.axis }}
                      />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: chart.axis }} />
                      <Tooltip
                        contentStyle={chart.tooltipStyle}
                        labelFormatter={(m) => formatMonth(m)}
                      />
                      <Area
                        type="monotone"
                        dataKey="activeMembers"
                        name="Active members"
                        stroke={CHART_COLORS[2]}
                        fill="url(#detailEngageFill)"
                        strokeWidth={2}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </ChartCard>

                <ChartCard
                  icon={MessagesSquare}
                  title="Satisfaction trend"
                  subtitle="Average student rating per month (1-5)"
                  footnote={
                    metrics.feedbackCount === 0
                      ? 'Students rate events they attended. Until feedback exists this chart stays empty and the pillar is excluded from the score.'
                      : undefined
                  }
                >
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={charts.satisfactionTrend}>
                      <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                      <XAxis
                        dataKey="month"
                        tickFormatter={formatMonth}
                        tick={{ fontSize: 11, fill: chart.axis }}
                      />
                      <YAxis
                        domain={[1, 5]}
                        ticks={[1, 2, 3, 4, 5]}
                        tick={{ fontSize: 11, fill: chart.axis }}
                      />
                      <Tooltip
                        contentStyle={chart.tooltipStyle}
                        labelFormatter={(m) => formatMonth(m)}
                        formatter={(v, name, props) => [
                          `${v} / 5 (${props?.payload?.count || 0} rating(s))`,
                          'Average rating'
                        ]}
                      />
                      <Bar dataKey="avgRating" fill={CHART_COLORS[1]} radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </ChartCard>
              </div>

              {/* ------------------------------------------------ feedback list */}
              <section className="app-card mt-6">
                <h3 className="flex items-center gap-2 text-sm font-black text-[#073c57] dark:text-slate-100">
                  <MessagesSquare size={16} className="text-[#145f82]" /> Student
                  feedback
                </h3>

                {detail.feedback.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-500">
                    No feedback collected for this club yet. Students can rate the
                    events they attended from the Events page.
                  </p>
                ) : (
                  <ul className="mt-4 flex flex-col gap-3">
                    {detail.feedback.map((f) => (
                      <li key={f.id} className="soft-panel rounded-xl px-4 py-3">
                        <div className="flex flex-wrap items-center gap-3">
                          <Stars rating={f.rating} />
                          <span className="text-sm font-bold text-[#073c57] dark:text-slate-100">
                            {f.studentName}
                          </span>
                          {f.eventTitle && (
                            <span className="text-xs text-slate-500">
                              on {f.eventTitle}
                            </span>
                          )}
                          <span className="ml-auto text-[11px] text-slate-400">
                            {new Date(f.createdAt).toLocaleDateString()}
                          </span>
                        </div>
                        {f.comment && (
                          <p className="mt-1.5 text-sm leading-5 text-slate-600 dark:text-slate-300">
                            {f.comment}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <div className="mt-6">
                <MethodologyCard
                  weights={detail.weights}
                  open={showMethodology}
                  onToggle={() => setShowMethodology((v) => !v)}
                />
              </div>
            </>
          )}
        </div>
      </main>

      {toast && (
        <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />
      )}
    </div>
  );
};

export default ClubDetailAnalytics;
