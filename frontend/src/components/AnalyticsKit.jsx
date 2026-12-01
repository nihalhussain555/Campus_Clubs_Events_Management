import React from 'react';
import { Info } from 'lucide-react';
import { useTheme } from '../hooks/useTheme';

// Recharts draws with inline SVG attributes, so its text and grid colors have
// to come from JS rather than the .dark CSS overrides in styles.css.
export const useChartTheme = () => {
  const { theme } = useTheme();
  const dark = theme === 'dark';

  return {
    axis: dark ? '#94a3b8' : '#64748b',
    grid: dark ? '#1e293b' : '#e2e8f0',
    cursor: dark ? 'rgba(148,163,184,0.12)' : 'rgba(20,95,130,0.08)',
    tooltipStyle: {
      backgroundColor: dark ? '#0f172a' : '#ffffff',
      border: `1px solid ${dark ? '#334155' : '#bcddeb'}`,
      borderRadius: 12,
      fontSize: 12,
      color: dark ? '#e2e8f0' : '#050505'
    }
  };
};

// The app's existing brand ramp, kept identical to AnalyticsCharts.jsx.
export const CHART_COLORS = [
  '#145f82',
  '#2d7a9b',
  '#5aa9c9',
  '#93c9de',
  '#073c57',
  '#c2703d'
];

export const STATUS_COLORS = {
  completed: '#2d7a9b',
  upcoming: '#93c9de',
  cancelled: '#c2703d'
};

export const ChartCard = ({ icon: Icon, title, subtitle, chips = [], children, footnote }) => (
  <section className="app-card flex flex-col gap-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="flex items-center gap-3">
        {Icon && (
          <div className="icon-tile h-10 w-10">
            <Icon size={18} />
          </div>
        )}
        <div>
          <h3 className="text-sm font-black text-[#073c57] dark:text-slate-100">
            {title}
          </h3>
          {subtitle && (
            <p className="text-xs text-slate-500">{subtitle}</p>
          )}
        </div>
      </div>

      {chips.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {chips.map((chip) => (
            <span key={chip} className="chip">{chip}</span>
          ))}
        </div>
      )}
    </div>

    <div className="min-h-[240px] w-full">{children}</div>

    {footnote && (
      <p className="text-[11px] leading-4 text-slate-500">{footnote}</p>
    )}
  </section>
);

const scoreTone = (score) => {
  if (score == null) return 'bg-slate-100 text-slate-500';
  if (score >= 75) return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (score >= 50) return 'bg-[#e8f5fb] text-[#145f82] border-[#bcddeb]';
  return 'bg-amber-50 text-amber-700 border-amber-200';
};

export const ScorePill = ({ score, size = 'md' }) => (
  <span
    className={`inline-flex items-center rounded-full border font-black ${
      size === 'lg' ? 'px-3 py-1 text-base' : 'px-2 py-0.5 text-xs'
    } ${scoreTone(score)}`}
  >
    {score == null ? 'No data' : score}
  </span>
);

export const DeltaBadge = ({ delta }) => {
  if (delta == null) {
    return <span className="text-xs font-bold text-slate-400">no prev data</span>;
  }

  if (delta === 0) {
    return <span className="text-xs font-bold text-slate-500">steady</span>;
  }

  const up = delta > 0;

  return (
    <span
      className={`text-xs font-black ${up ? 'text-emerald-600' : 'text-[#c2703d]'}`}
    >
      {up ? '▲' : '▼'} {Math.abs(delta)}
    </span>
  );
};

export const formatMonth = (ym) => {
  const [year, month] = ym.split('-').map(Number);

  return new Date(Date.UTC(year, month - 1, 1)).toLocaleString('en-US', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC'
  });
};

export const monthAxisTicks = (months) =>
  Object.fromEntries(months.map((m) => [m, formatMonth(m)]));

export const PILLAR_LABELS = {
  execution: 'Event execution & completion',
  participation: 'Student participation',
  engagement: 'Member engagement',
  satisfaction: 'Student satisfaction',
  consistency: 'Activity consistency'
};

export const PillarBars = ({ pillars, compact = false }) => (
  <ul className="flex flex-col gap-2.5">
    {pillars.map((pillar) => {
      const pct = pillar.measured && pillar.weight
        ? Math.round(((pillar.points ?? 0) / pillar.weight) * 100)
        : 0;

      return (
        <li key={pillar.key}>
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-700 dark:text-slate-200">
              {pillar.label || PILLAR_LABELS[pillar.key] || pillar.key}
            </span>
            <span className="text-slate-500">
              {pillar.measured
                ? `${pillar.points ?? 0} / ${pillar.weight}`
                : 'excluded - no data'}
            </span>
          </div>

          <div className="mt-1 h-2.5 rounded-full bg-slate-200 dark:bg-slate-700">
            <div
              className="h-2.5 rounded-full transition-all"
              style={{
                width: `${pct}%`,
                backgroundColor: pillar.measured ? '#145f82' : '#94a3b8'
              }}
            />
          </div>

          {!compact && pillar.explanation && (
            <p className="mt-1 text-[11px] leading-4 text-slate-500">
              {pillar.explanation}
            </p>
          )}
        </li>
      );
    })}
  </ul>
);

export const MethodologyCard = ({ weights, open, onToggle }) => (
  <section className="app-card">
    <button
      type="button"
      onClick={onToggle}
      className="flex w-full items-center justify-between gap-3 text-left"
    >
      <span className="flex items-center gap-3">
        <span className="icon-tile h-10 w-10">
          <Info size={18} />
        </span>
        <span>
          <span className="block text-sm font-black text-[#073c57] dark:text-slate-100">
            How the performance score is calculated
          </span>
          <span className="block text-xs text-slate-500">
            Out of 100 transparent points, from real database records only
          </span>
        </span>
      </span>
      <span className="text-slate-400">{open ? '−' : '+'}</span>
    </button>

    {open && weights && (
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {weights.map((w) => (
          <div key={w.key} className="soft-panel rounded-xl p-3">
            <p className="text-xs font-black text-[#145f82]">
              {w.label} - {w.weight} pts
            </p>
            <p className="mt-1 text-[11px] leading-4 text-slate-600 dark:text-slate-300">
              {w.description}
            </p>
          </div>
        ))}
        <p className="text-[11px] leading-4 text-slate-500 sm:col-span-2">
          Pillars with no real data in the selected period are excluded and
          their weight is redistributed across the measured pillars, so no
          score is inflated or punished by missing information. Volume metrics
          are normalised against the strongest club in the same selection.
        </p>
      </div>
    )}
  </section>
);

export const downloadBlob = (blob, filename) => {
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');

  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(url);
};
