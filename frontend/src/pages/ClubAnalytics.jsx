import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  CalendarCheck,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  GitCompareArrows,
  LayoutDashboard,
  LineChart,
  Medal,
  PieChart,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Users,
  UsersRound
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
import EmptyState from '../components/EmptyState';
import Toast from '../components/Toast';
import { analyticsAPI } from '../services/api';
import {
  CHART_COLORS,
  ChartCard,
  DeltaBadge,
  PILLAR_LABELS,
  PillarBars,
  MethodologyCard,
  ScorePill,
  STATUS_COLORS,
  downloadBlob,
  formatMonth,
  useChartTheme
} from '../components/AnalyticsKit';

const EFFECTIVE_ROLE = {
  student: 'student',
  club_member: 'student',
  club_leader: 'club_leader',
  admin: 'admin'
};

const buildParams = (filters) => {
  const params = {};

  if (filters.from) params.from = filters.from;
  if (filters.to) params.to = filters.to;
  if (filters.semester) params.semester = filters.semester;
  if (filters.academicYear) params.academicYear = filters.academicYear;
  if (filters.category) params.category = filters.category;
  if (filters.clubIds.length) params.clubIds = filters.clubIds.join(',');

  return params;
};

const KpiCard = ({ icon: Icon, label, value, sub, tone }) => (
  <div className="metric-card">
    <div className="flex items-center justify-between">
      <p className="text-[11px] font-black uppercase tracking-wider text-slate-500">
        {label}
      </p>
      <div className="icon-tile h-9 w-9 shrink-0">
        <Icon size={16} />
      </div>
    </div>
    <p className={`mt-2 text-3xl font-black ${tone || 'text-[#073c57] dark:text-slate-100'}`}>
      {value}
    </p>
    {sub && <p className="mt-1 text-[11px] text-slate-500">{sub}</p>}
  </div>
);

const ClubAnalytics = () => {
  const user = useMemo(
    () => JSON.parse(localStorage.getItem('user') || '{}'),
    []
  );
  const role = EFFECTIVE_ROLE[user?.role] || 'student';
  const canDeepAnalyse = role === 'admin' || role === 'club_leader';

  const chart = useChartTheme();

  const [meta, setMeta] = useState(null);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);
  const [toast, setToast] = useState(null);

  const [filters, setFilters] = useState({
    from: '',
    to: '',
    semester: '',
    academicYear: '',
    category: '',
    clubIds: []
  });

  const [expanded, setExpanded] = useState(null);
  const [compareSelection, setCompareSelection] = useState([]);
  const [showCompare, setShowCompare] = useState(false);
  const [showMethodology, setShowMethodology] = useState(false);
  const [exporting, setExporting] = useState('');

  const load = useCallback(async (currentFilters) => {
    const params = buildParams(currentFilters);

    setRefreshing(true);
    setError(null);

    try {
      const { data } = canDeepAnalyse
        ? await analyticsAPI.getRankings(params)
        : await analyticsAPI.getPublic(params);

      setReport(data);
    } catch (err) {
      setError(
        err.response?.data?.message || 'Failed to load analytics. Try again.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [canDeepAnalyse]);

  useEffect(() => {
    load(filters);

    analyticsAPI
      .getMeta()
      .then(({ data }) => setMeta(data))
      .catch(() => setMeta(null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyFilters = (next = filters) => {
    setFilters(next);
    load(next);
  };

  const resetFilters = () => {
    const cleared = {
      from: '',
      to: '',
      semester: '',
      academicYear: '',
      category: '',
      clubIds: []
    };
    setFilters(cleared);
    load(cleared);
  };

  const toggleClubId = (id) => {
    setFilters((f) => ({
      ...f,
      clubIds: f.clubIds.includes(id)
        ? f.clubIds.filter((c) => c !== id)
        : [...f.clubIds, id].slice(0, 20)
    }));
  };

  const toggleCompare = (clubId) => {
    setCompareSelection((sel) => {
      if (sel.includes(clubId)) return sel.filter((c) => c !== clubId);
      if (sel.length >= 6) {
        setToast({ message: 'You can compare up to 6 clubs', type: 'info' });
        return sel;
      }
      return [...sel, clubId];
    });
  };

  const exportCsv = async () => {
    setExporting('csv');
    try {
      const res = await analyticsAPI.exportCsv(buildParams(filters));
      downloadBlob(
        res.data,
        `club-performance-${filters.from || 'trailing'}-${filters.to || '12mo'}.csv`
      );
    } catch {
      setToast({ message: 'CSV export failed', type: 'error' });
    } finally {
      setExporting('');
    }
  };

  const exportPdf = async (type) => {
    const params = { ...buildParams(filters), type };

    if (type === 'semester' && (!filters.semester || !filters.academicYear)) {
      setToast({
        message: 'Pick a semester and academic year first, then export',
        type: 'info'
      });
      return;
    }

    if (type === 'annual' && !filters.academicYear) {
      setToast({ message: 'Pick an academic year first', type: 'info' });
      return;
    }

    setExporting(type);
    try {
      const res = await analyticsAPI.exportPdf(params);
      downloadBlob(res.data, `club-performance-${type}-report.pdf`);
    } catch {
      setToast({ message: 'PDF export failed', type: 'error' });
    } finally {
      setExporting('');
    }
  };

  const compareData = useMemo(() => {
    if (!showCompare) return [];

    const clubs = (report?.ranking || []).filter((r) =>
      compareSelection.includes(r.clubId)
    );

    return Object.keys(PILLAR_LABELS).map((key) => {
      const row = { pillar: PILLAR_LABELS[key].split(' ')[0] };

      for (const club of clubs) {
        const pillar = club.pillars.find((p) => p.key === key);
        row[club.name] = pillar?.measured ? pillar.points ?? 0 : null;
      }

      return row;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCompare, compareSelection, report]);

  if (loading) return <LoadingScreen message="Loading club analytics..." />;

  const overview = report?.overview;
  const ranking = report?.ranking || [];
  const charts = report?.charts;
  const hasClubs = ranking.length > 0;

  const scored = ranking.filter((r) => r.score != null);
  const topPerformers = scored.slice(0, 3);
  const risers = [...scored]
    .filter((r) => r.delta != null && r.delta > 0)
    .sort((a, b) => b.delta - a.delta)
    .slice(0, 5);
  const fallers = [...scored]
    .filter((r) => r.delta != null && r.delta < 0)
    .sort((a, b) => a.delta - b.delta)
    .slice(0, 5);

  const completionTotal = charts
    ? charts.eventCompletion.completed +
      charts.eventCompletion.upcoming +
      charts.eventCompletion.cancelled
    : 0;

  const completionRate =
    charts &&
    charts.eventCompletion.completed + charts.eventCompletion.cancelled > 0
      ? Math.round(
          (charts.eventCompletion.completed /
            (charts.eventCompletion.completed + charts.eventCompletion.cancelled)) *
            100
        )
      : null;

  const compareClubs = ranking.filter((r) =>
    compareSelection.includes(r.clubId)
  );

  return (
    <div className="app-page">
      <Navbar />

      <main className="page-section pt-8">
        <div className="page-container">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow">Club performance</p>
              <h1 className="display-title mt-1">
                Analytics{' '}
                {role === 'club_leader' && 'for my clubs'}
                {role === 'student' && '- public rankings'}
              </h1>
              <p className="mt-1 text-sm text-slate-500">
                {report?.window
                  ? `Period ${report.window.from.slice(0, 10)} to ${report.window.to.slice(0, 10)}`
                  : 'All figures from live database records'}
                {refreshing && ' - refreshing...'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => applyFilters()}
                className="btn-soft flex items-center gap-2"
                disabled={refreshing}
              >
                <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
                Refresh
              </button>

              {canDeepAnalyse && (
                <>
                  <button
                    type="button"
                    onClick={exportCsv}
                    className="btn-secondary flex items-center gap-2"
                    disabled={!!exporting}
                  >
                    <Download size={14} /> CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => exportPdf('semester')}
                    className="btn-secondary flex items-center gap-2"
                    disabled={!!exporting}
                  >
                    <FileText size={14} /> Semester PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => exportPdf('annual')}
                    className="btn-secondary flex items-center gap-2"
                    disabled={!!exporting}
                  >
                    <FileText size={14} /> Annual PDF
                  </button>
                </>
              )}
            </div>
          </div>

          {/* ------------------------------------------------ filters */}
          <div className="app-card mt-6 flex flex-wrap items-end gap-4">
            <label className="flex flex-col gap-1">
              <span className="field-label">From</span>
              <input
                type="date"
                className="field"
                value={filters.from}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, from: e.target.value, semester: '', academicYear: '' }))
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

            <label className="flex flex-col gap-1">
              <span className="field-label">Semester</span>
              <select
                className="field"
                value={filters.semester}
                onChange={(e) =>
                  setFilters((f) => ({
                    ...f,
                    semester: e.target.value,
                    from: '',
                    to: ''
                  }))
                }
              >
                <option value="">Any</option>
                {(meta?.semesters || ['spring', 'summer', 'fall']).map((s) => (
                  <option key={s} value={s}>
                    {s[0].toUpperCase() + s.slice(1)}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="field-label">Academic year</span>
              <select
                className="field"
                value={filters.academicYear}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, academicYear: e.target.value, from: '', to: '' }))
                }
              >
                <option value="">Any</option>
                {(meta?.years || []).map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1">
              <span className="field-label">Category</span>
              <select
                className="field"
                value={filters.category}
                onChange={(e) =>
                  setFilters((f) => ({ ...f, category: e.target.value }))
                }
              >
                <option value="">All categories</option>
                {(meta?.categories || []).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>

            <div className="flex flex-col gap-1">
              <span className="field-label">Clubs</span>
              <div className="flex flex-wrap gap-1.5">
                {(meta?.clubs || []).slice(0, 12).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggleClubId(c.id)}
                    className={`filter-pill ${filters.clubIds.includes(c.id) ? 'filter-pill-active' : ''}`}
                    title={c.name}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="ml-auto flex gap-2">
              <button
                type="button"
                onClick={() => applyFilters()}
                className="btn-primary"
              >
                Apply
              </button>
              <button type="button" onClick={resetFilters} className="btn-soft">
                Reset
              </button>
            </div>
          </div>

          {error && (
            <div className="app-card mt-6 border-red-200">
              <p className="text-sm font-black text-red-700">
                Could not load analytics
              </p>
              <p className="mt-1 text-sm text-slate-600">{error}</p>
              <button
                type="button"
                onClick={() => load(filters)}
                className="btn-secondary mt-3"
              >
                Retry
              </button>
            </div>
          )}

          {!hasClubs && !error && (
            <div className="mt-6">
              <EmptyState
                icon={BarChart3}
                title="No clubs match this selection"
                message="Create clubs or widen the filters to see performance analytics."
                actionLabel="Reset filters"
                onAction={resetFilters}
              />
            </div>
          )}

          {hasClubs && (
            <>
              {/* ------------------------------------------------ KPIs */}
              <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
                <KpiCard
                  icon={UsersRound}
                  label="Total clubs"
                  value={overview?.totalClubs ?? '-'}
                />
                <KpiCard
                  icon={Users}
                  label="Club memberships"
                  value={overview?.totalMemberships ?? '-'}
                  sub={
                    overview?.uniqueMembers != null
                      ? `${overview.uniqueMembers} unique students`
                      : undefined
                  }
                />
                {canDeepAnalyse && (
                  <KpiCard
                    icon={Users}
                    label="Active members"
                    value={overview?.activeMembers ?? '-'}
                    sub="attended, earned XP or joined in period"
                  />
                )}
                <KpiCard
                  icon={CalendarCheck}
                  label="Events conducted"
                  value={overview?.eventsConducted ?? '-'}
                />
                <KpiCard
                  icon={CalendarClock}
                  label="Upcoming events"
                  value={overview?.upcomingEvents ?? '-'}
                />
                {canDeepAnalyse && (
                  <KpiCard
                    icon={BarChart3}
                    label="Total participation"
                    value={overview?.totalParticipation ?? '-'}
                    sub="verified attendances in period"
                  />
                )}
                <KpiCard
                  icon={Medal}
                  label="Overall score"
                  value={overview?.overallScore ?? 'No data'}
                  tone={
                    overview?.overallScore >= 75
                      ? 'text-emerald-600'
                      : overview?.overallScore < 50
                        ? 'text-[#c2703d]'
                        : 'text-[#073c57] dark:text-slate-100'
                  }
                  sub="average of measured club scores"
                />
                <KpiCard
                  icon={AlertTriangle}
                  label="Need improvement"
                  value={
                    overview?.clubsNeedingImprovement?.length ?? 0
                  }
                  tone="text-[#c2703d]"
                  sub={`score below ${meta?.needsImprovementThreshold || 50}`}
                />
              </div>

              {/* ------------------------------------------------ charts */}
              {canDeepAnalyse && charts && (
                <div className="mt-6 grid gap-4 lg:grid-cols-2">
                  <ChartCard
                    icon={LineChart}
                    title="Monthly event participation"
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
                        <YAxis
                          allowDecimals={false}
                          tick={{ fontSize: 11, fill: chart.axis }}
                        />
                        <Tooltip
                          contentStyle={chart.tooltipStyle}
                          labelFormatter={(m) => formatMonth(m)}
                          formatter={(v, name) => [
                            v,
                            name === 'attended' ? 'Attendances' : 'Events completed'
                          ]}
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
                    icon={UsersRound}
                    title="Member growth over time"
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
                          <linearGradient id="growthFill" x1="0" y1="0" x2="0" y2="1">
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
                        <YAxis
                          allowDecimals={false}
                          tick={{ fontSize: 11, fill: chart.axis }}
                        />
                        <Tooltip
                          contentStyle={chart.tooltipStyle}
                          labelFormatter={(m) => formatMonth(m)}
                          formatter={(v, name) => [
                            v,
                            name === 'members'
                              ? 'Members'
                              : name === 'joined'
                                ? 'Joined'
                                : 'Left'
                          ]}
                        />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Area
                          type="monotone"
                          dataKey="members"
                          stroke={CHART_COLORS[1]}
                          fill="url(#growthFill)"
                          strokeWidth={2}
                        />
                        <Line
                          type="monotone"
                          dataKey="joined"
                          stroke={CHART_COLORS[4]}
                          dot={false}
                        />
                        <Line
                          type="monotone"
                          dataKey="left"
                          stroke={CHART_COLORS[5]}
                          dot={false}
                        />
                      </AreaChart>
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
                    title="Event completion rate"
                    subtitle="Completed, upcoming and cancelled events in the period"
                    chips={
                      completionRate != null
                        ? [`${completionRate}% of finished events completed`]
                        : []
                    }
                  >
                    {completionTotal === 0 ? (
                      <p className="py-16 text-center text-sm text-slate-500">
                        No events in this period.
                      </p>
                    ) : (
                      <ResponsiveContainer width="100%" height={240}>
                        <RePieChart>
                          <Pie
                            data={[
                              { name: 'Completed', value: charts.eventCompletion.completed, key: 'completed' },
                              { name: 'Upcoming', value: charts.eventCompletion.upcoming, key: 'upcoming' },
                              { name: 'Cancelled', value: charts.eventCompletion.cancelled, key: 'cancelled' }
                            ].filter((d) => d.value > 0)}
                            dataKey="value"
                            nameKey="name"
                            innerRadius={58}
                            outerRadius={88}
                            paddingAngle={2}
                          >
                            {[
                              { key: 'completed', color: STATUS_COLORS.completed },
                              { key: 'upcoming', color: STATUS_COLORS.upcoming },
                              { key: 'cancelled', color: STATUS_COLORS.cancelled }
                            ].map((entry, i) => (
                              <Cell key={entry.key} fill={entry.color} index={i} />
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
                    title="Club engagement trend"
                    subtitle="Distinct active members (attendance or XP) per month"
                  >
                    <ResponsiveContainer width="100%" height={240}>
                      <AreaChart data={charts.engagementTrend}>
                        <defs>
                          <linearGradient id="engageFill" x1="0" y1="0" x2="0" y2="1">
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
                          fill="url(#engageFill)"
                          strokeWidth={2}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </ChartCard>

                  <ChartCard
                    icon={LineChart}
                    title="Feedback & satisfaction trend"
                    subtitle="Average student rating per month (1-5)"
                    chips={
                      (overview?.totalFeedback ?? 0) === 0
                        ? ['No feedback collected yet']
                        : [`${overview.totalFeedback} rating(s)`]
                    }
                    footnote={
                      (overview?.totalFeedback ?? 0) === 0
                        ? 'Students rate events they attended. Until feedback exists, the satisfaction pillar is excluded from scores.'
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
                        <Bar
                          dataKey="avgRating"
                          name="avgRating"
                          fill={CHART_COLORS[1]}
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartCard>

                  <ChartCard
                    icon={BarChart3}
                    title="Club performance comparison"
                    subtitle="Top clubs by performance score"
                  >
                    <ResponsiveContainer width="100%" height={Math.max(240, topPerformers.length * 34 + 40)}>
                      <BarChart
                        data={scored.slice(0, 8).map((r) => ({
                          name: r.name.length > 18 ? `${r.name.slice(0, 17)}...` : r.name,
                          score: r.score
                        }))}
                        layout="vertical"
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} horizontal={false} />
                        <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11, fill: chart.axis }} />
                        <YAxis
                          type="category"
                          dataKey="name"
                          width={120}
                          tick={{ fontSize: 11, fill: chart.axis }}
                        />
                        <Tooltip contentStyle={chart.tooltipStyle} />
                        <Bar dataKey="score" radius={[0, 6, 6, 0]}>
                          {scored.slice(0, 8).map((r, i) => (
                            <Cell
                              key={r.clubId}
                              fill={
                                r.score >= 75
                                  ? CHART_COLORS[4]
                                  : r.score >= 50
                                    ? CHART_COLORS[0]
                                    : CHART_COLORS[5]
                              }
                              index={i}
                            />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartCard>

                  <ChartCard
                    icon={CalendarCheck}
                    title="Club activity trend"
                    subtitle="Events planned per month across the selection"
                  >
                    <ResponsiveContainer width="100%" height={240}>
                      <BarChart data={charts.activityTrend}>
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
                          formatter={(v, name) => [
                            v,
                            name === 'events' ? 'Events planned' : 'Cancelled'
                          ]}
                        />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        <Bar dataKey="events" fill={CHART_COLORS[2]} radius={[4, 4, 0, 0]} />
                        <Bar dataKey="cancelled" fill={CHART_COLORS[5]} radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartCard>
                </div>
              )}

              {/* ------------------------------------------------ highlights */}
              {scored.length > 0 && (
                <div className="mt-6 grid gap-4 lg:grid-cols-3">
                  <section className="app-card">
                    <h3 className="flex items-center gap-2 text-sm font-black text-[#073c57] dark:text-slate-100">
                      <Medal size={16} className="text-[#145f82]" /> Top performers
                    </h3>
                    <ul className="mt-3 flex flex-col gap-2">
                      {topPerformers.map((r, i) => (
                        <li
                          key={r.clubId}
                          className="soft-panel flex items-center justify-between rounded-xl px-3 py-2"
                        >
                          <span className="flex items-center gap-2 text-sm font-bold text-slate-700 dark:text-slate-200">
                            #{i + 1} {r.name}
                          </span>
                          <ScorePill score={r.score} />
                        </li>
                      ))}
                    </ul>
                  </section>

                  <section className="app-card">
                    <h3 className="flex items-center gap-2 text-sm font-black text-[#073c57] dark:text-slate-100">
                      <TrendingUp size={16} className="text-emerald-600" /> Improving
                    </h3>
                    {risers.length === 0 ? (
                      <p className="mt-3 text-sm text-slate-500">
                        No clubs improved against the previous period.
                      </p>
                    ) : (
                      <ul className="mt-3 flex flex-col gap-2">
                        {risers.map((r) => (
                          <li
                            key={r.clubId}
                            className="soft-panel flex items-center justify-between rounded-xl px-3 py-2 text-sm font-bold text-slate-700 dark:text-slate-200"
                          >
                            {r.name} <DeltaBadge delta={r.delta} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  <section className="app-card">
                    <h3 className="flex items-center gap-2 text-sm font-black text-[#073c57] dark:text-slate-100">
                      <TrendingDown size={16} className="text-[#c2703d]" /> Declining
                    </h3>
                    {fallers.length === 0 ? (
                      <p className="mt-3 text-sm text-slate-500">
                        No clubs declined against the previous period.
                      </p>
                    ) : (
                      <ul className="mt-3 flex flex-col gap-2">
                        {fallers.map((r) => (
                          <li
                            key={r.clubId}
                            className="soft-panel flex items-center justify-between rounded-xl px-3 py-2 text-sm font-bold text-slate-700 dark:text-slate-200"
                          >
                            {r.name} <DeltaBadge delta={r.delta} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>
              )}

              {/* ------------------------------------------------ ranking table */}
              <section className="app-card mt-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="flex items-center gap-2 text-sm font-black text-[#073c57] dark:text-slate-100">
                    <LayoutDashboard size={16} className="text-[#145f82]" /> Club
                    performance ranking
                  </h3>

                  {compareSelection.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowCompare(true)}
                      className="btn-primary flex items-center gap-2"
                    >
                      <GitCompareArrows size={14} />
                      Compare {compareSelection.length}
                    </button>
                  )}
                </div>

                <div className="table-shell mt-4">
                  <table className="min-w-full text-left text-sm">
                    <thead>
                      <tr className="table-head">
                        <th className="table-cell w-8" />
                        <th className="table-cell">Rank</th>
                        <th className="table-cell">Club</th>
                        <th className="table-cell">Category</th>
                        <th className="table-cell">Score</th>
                        <th className="table-cell">Trend</th>
                        <th className="table-cell">Weakest pillar</th>
                        {canDeepAnalyse && <th className="table-cell">Members</th>}
                        {canDeepAnalyse && <th className="table-cell">Attendance</th>}
                        <th className="table-cell w-10" />
                      </tr>
                    </thead>
                    <tbody>
                      {ranking.map((row) => {
                        const deep = 'metrics' in row && row.metrics;

                        return (
                          <React.Fragment key={row.clubId}>
                            <tr className="border-t border-slate-100 dark:border-slate-800">
                              <td className="table-cell">
                                <input
                                  type="checkbox"
                                  aria-label={`Compare ${row.name}`}
                                  checked={compareSelection.includes(row.clubId)}
                                  onChange={() => toggleCompare(row.clubId)}
                                  className="accent-[#145f82]"
                                />
                              </td>
                              <td className="table-cell font-black text-slate-500">
                                {row.rank ?? '-'}
                              </td>
                              <td className="table-cell font-bold text-[#073c57] dark:text-slate-100">
                                {canDeepAnalyse && deep ? (
                                  <Link
                                    to={`/analytics/club/${row.clubId}`}
                                    className="hover:underline"
                                  >
                                    {row.name}
                                  </Link>
                                ) : (
                                  row.name
                                )}
                              </td>
                              <td className="table-cell text-slate-500">{row.category}</td>
                              <td className="table-cell">
                                <ScorePill score={row.score} />
                              </td>
                              <td className="table-cell">
                                <DeltaBadge delta={row.delta} />
                              </td>
                              <td className="table-cell text-slate-500">
                                {row.weakestPillar
                                  ? PILLAR_LABELS[row.weakestPillar] || row.weakestPillar
                                  : '-'}
                              </td>
                              {canDeepAnalyse && (
                                <td className="table-cell text-slate-500">
                                  {deep ? row.metrics.totalMembers : '-'}
                                </td>
                              )}
                              {canDeepAnalyse && (
                                <td className="table-cell text-slate-500">
                                  {deep ? row.metrics.attendanceSessions : '-'}
                                </td>
                              )}
                              <td className="table-cell">
                                <button
                                  type="button"
                                  aria-label="Toggle score breakdown"
                                  onClick={() =>
                                    setExpanded(
                                      expanded === row.clubId ? null : row.clubId
                                    )
                                  }
                                  className="text-slate-400 hover:text-[#145f82]"
                                >
                                  {expanded === row.clubId ? (
                                    <ChevronUp size={16} />
                                  ) : (
                                    <ChevronDown size={16} />
                                  )}
                                </button>
                              </td>
                            </tr>

                            {expanded === row.clubId && (
                              <tr className="border-t border-slate-100 dark:border-slate-800">
                                <td colSpan={canDeepAnalyse ? 10 : 8} className="table-cell">
                                  <div className="grid gap-4 md:grid-cols-2">
                                    <PillarBars
                                      pillars={row.pillars.map((p) => ({
                                        ...p,
                                        label:
                                          (report.weights?.find(
                                            (w) => w.key === p.key
                                          ) || {}).label ||
                                          PILLAR_LABELS[p.key]
                                      }))}
                                    />
                                    {deep ? (
                                      <div className="soft-panel rounded-xl p-3 text-xs leading-5 text-slate-600 dark:text-slate-300">
                                        <p>
                                          <b>Members:</b>{' '}
                                          {row.metrics.activeMembers} active of{' '}
                                          {row.metrics.totalMembers}
                                        </p>
                                        <p>
                                          <b>Events:</b>{' '}
                                          {row.metrics.eventsCompleted} completed,{' '}
                                          {row.metrics.eventsUpcoming} upcoming,{' '}
                                          {row.metrics.eventsCancelled} cancelled
                                        </p>
                                        <p>
                                          <b>Attendance:</b>{' '}
                                          {row.metrics.attendanceSessions} verified
                                          attendances
                                        </p>
                                        <p>
                                          <b>Feedback:</b>{' '}
                                          {row.metrics.feedbackCount > 0
                                            ? `${row.metrics.feedbackCount} rating(s), avg ${row.metrics.avgRating.toFixed(2)}/5`
                                            : 'none yet'}
                                        </p>
                                        {row.score == null && (
                                          <p className="mt-2 font-bold text-amber-600">
                                            No pillar has enough real data yet for a
                                            score.
                                          </p>
                                        )}
                                      </div>
                                    ) : (
                                      <p className="text-xs text-slate-500">
                                        Detailed club data is available to club
                                        leaders and admins.
                                      </p>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* ------------------------------------------------ attention */}
              {overview?.clubsNeedingImprovement?.length > 0 && canDeepAnalyse && (
                <section className="app-card mt-6 border-amber-200">
                  <h3 className="flex items-center gap-2 text-sm font-black text-[#c2703d]">
                    <AlertTriangle size={16} /> Clubs needing improvement
                  </h3>
                  <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {overview.clubsNeedingImprovement.map((c) => (
                      <li
                        key={c.clubId}
                        className="soft-panel flex items-center justify-between rounded-xl px-3 py-2 text-sm"
                      >
                        <Link
                          to={`/analytics/club/${c.clubId}`}
                          className="font-bold text-[#073c57] hover:underline dark:text-slate-100"
                        >
                          {c.name}
                        </Link>
                        <span className="flex items-center gap-2">
                          <span className="text-xs text-slate-500">
                            weak: {PILLAR_LABELS[c.weakestPillar] || c.weakestPillar}
                          </span>
                          <ScorePill score={c.score} />
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {overview?.insufficientDataClubs?.length > 0 && canDeepAnalyse && (
                <p className="mt-3 text-xs text-slate-500">
                  Not enough data to score yet:{' '}
                  {overview.insufficientDataClubs.map((c) => c.name).join(', ')}
                </p>
              )}

              <div className="mt-6">
                <MethodologyCard
                  weights={report.weights || meta?.weights}
                  open={showMethodology}
                  onToggle={() => setShowMethodology((v) => !v)}
                />
              </div>
            </>
          )}
        </div>
      </main>

      {/* ------------------------------------------------ compare modal */}
      {showCompare && (
        <div className="modal-backdrop" onClick={() => setShowCompare(false)}>
          <div
            className="modal-card max-h-[85vh] w-full max-w-3xl overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-black text-[#073c57] dark:text-slate-100">
              Comparing {compareClubs.length} clubs
            </h3>

            <div className="mt-2 flex flex-wrap gap-2">
              {compareClubs.map((c, i) => (
                <span
                  key={c.clubId}
                  className="chip"
                  style={{ borderColor: CHART_COLORS[i % CHART_COLORS.length] }}
                >
                  {c.name} - {c.score ?? 'no data'}
                </span>
              ))}
            </div>

            <div className="mt-4 h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={compareData}>
                  <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
                  <XAxis dataKey="pillar" tick={{ fontSize: 11, fill: chart.axis }} />
                  <YAxis domain={[0, 25]} tick={{ fontSize: 11, fill: chart.axis }} />
                  <Tooltip contentStyle={chart.tooltipStyle} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  {compareClubs.map((c, i) => (
                    <Bar
                      key={c.clubId}
                      dataKey={c.name}
                      fill={CHART_COLORS[i % CHART_COLORS.length]}
                      radius={[4, 4, 0, 0]}
                    />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="button"
                onClick={() => setShowCompare(false)}
                className="btn-secondary"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />
      )}
    </div>
  );
};

export default ClubAnalytics;
