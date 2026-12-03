import { useEffect, useMemo, useState } from 'react';
import {
  ChartColumn,
  ChartPie,
  ChartSpline,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  TriangleAlert,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fetchCallHistory } from '@/services/callService';
import MainLayout from '@/components/layout/MainLayout';
import { formatDuration } from '@/utils/format';
import { usePreferences } from '@/context/preferences';
import '@/pages/calls/CallsPage.css';
import './CallStatsPage.css';

const STATS_LIMIT = 1000;
const DEFAULT_DAYS = 7;
const MAX_RANGE_DAYS = 31;
const DAY_MS = 86400000;
const CHART_HEIGHT = 260;

const ANSWERED = 'Đã trả lời';
const MISSED = 'Nhỡ';
const FAILED = 'Thất bại';

const CHART_TYPES = [
  { id: 'bar', Icon: ChartColumn, labelKey: 'callStats.chartBar' },
  { id: 'line', Icon: ChartSpline, labelKey: 'callStats.chartLine' },
  { id: 'pie', Icon: ChartPie, labelKey: 'callStats.chartPie' },
];
const CHART_TYPE_KEY = 'callStats.chartType.';

function loadChartType(card) {
  try {
    const saved = localStorage.getItem(CHART_TYPE_KEY + card);
    return CHART_TYPES.some((type) => type.id === saved) ? saved : 'bar';
  } catch {
    return 'bar';
  }
}

function useChartType(card) {
  const [type, setType] = useState(() => loadChartType(card));
  const change = (next) => {
    setType(next);
    try {
      localStorage.setItem(CHART_TYPE_KEY + card, next);
    } catch {}
  };
  return [type, change];
}

function isoDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function shiftDay(iso, days) {
  const d = new Date(`${iso}T00:00:00`);
  d.setDate(d.getDate() + days);
  return isoDate(d);
}

function defaultRange() {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - (DEFAULT_DAYS - 1));
  return { from: isoDate(from), to: isoDate(to) };
}

// Số ngày của khoảng
function rangeDays(from, to) {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  return Math.round((end - start) / DAY_MS) + 1;
}

function rangeErrorOf(from, to) {
  if (!from || !to) return { key: 'callStats.rangeRequired' };
  const days = rangeDays(from, to);
  if (!Number.isFinite(days)) return { key: 'callStats.rangeRequired' };
  if (days < 1) return { key: 'callStats.rangeInvalid' };
  if (days > MAX_RANGE_DAYS) return { key: 'callStats.rangeTooLong', params: { days: MAX_RANGE_DAYS } };
  return null;
}

// Thời lượng CDR ra số giây
function parseDuration(value) {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  const text = String(value ?? '').trim();
  if (/^\d+$/.test(text)) return Number(text);
  const match = text.match(/^(?:(\d+):)?(\d+):([0-5]\d)$/);
  if (!match) return null;
  return Number(match[1] || 0) * 3600 + Number(match[2]) * 60 + Number(match[3]);
}

const DAY_SERIES = [
  { key: 'answered', labelKey: 'calls.type.answered', color: 'var(--chart-answered)' },
  { key: 'missed', labelKey: 'calls.type.missed', color: 'var(--chart-missed)' },
  { key: 'failed', labelKey: 'calls.type.failed', color: 'var(--chart-failed)' },
];
const TYPE_TO_SERIES = { [ANSWERED]: 'answered', [MISSED]: 'missed', [FAILED]: 'failed' };

const EXTENSION_PATTERN = /^\d{2,6}$/;
const OUTSIDE_PATTERN = /^\+?\d{7,}$/;

function callDirection(call) {
  const caller = String(call.caller ?? '').trim();
  const callee = String(call.callee ?? '').trim();
  if (!EXTENSION_PATTERN.test(caller)) return 'inbound';
  if (OUTSIDE_PATTERN.test(callee)) return 'outbound';
  return 'internal';
}

const PERIODS = [
  { key: 'night', from: 0, to: 6, labelKey: 'callStats.period.night', color: 'var(--chart-period-night)' },
  { key: 'morning', from: 6, to: 12, labelKey: 'callStats.period.morning', color: 'var(--chart-period-morning)' },
  {
    key: 'afternoon',
    from: 12,
    to: 18,
    labelKey: 'callStats.period.afternoon',
    color: 'var(--chart-period-afternoon)',
  },
  { key: 'evening', from: 18, to: 24, labelKey: 'callStats.period.evening', color: 'var(--chart-period-evening)' },
];

function emptyCounts() {
  return { answered: 0, missed: 0, failed: 0, total: 0 };
}

function countCall(row, call) {
  row.total += 1;
  const series = TYPE_TO_SERIES[call.type];
  if (series) row[series] += 1;
}

// Số cuộc gọi theo từng ngày trong khoảng
function buildDaily(calls, from, to) {
  const days = [];
  const index = new Map();
  const start = new Date(`${from}T00:00:00`);
  const count = rangeDays(from, to);
  for (let i = 0; i < count; i += 1) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const date = isoDate(d);
    const row = { date, label: `${date.slice(8, 10)}/${date.slice(5, 7)}`, ...emptyCounts() };
    index.set(date, row);
    days.push(row);
  }
  for (const c of calls) {
    const row = index.get(c.date);
    if (row) countCall(row, c);
  }
  return days;
}

// Số cuộc gọi theo giờ
function buildHourly(calls) {
  const hours = Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    label: String(h).padStart(2, '0'),
    ...emptyCounts(),
  }));
  for (const c of calls) {
    const match = String(c.time ?? '').match(/^(\d{1,2}):/);
    const h = match ? Number(match[1]) : -1;
    if (h >= 0 && h < 24) countCall(hours[h], c);
  }
  return hours;
}

// Khung gợi ý của biểu đồ
function ChartTooltip({ active, payload, title, rows }) {
  if (!active || !payload?.length) return null;
  const data = payload[0].payload;
  return (
    <div className="call-stats-tooltip">
      <div className="call-stats-tooltip-title">{title(data)}</div>
      {rows(data).map((row) => (
        <div key={row.label} className="call-stats-tooltip-row">
          {row.color && <span className="call-stats-swatch" style={{ background: row.color }} />}
          <span>{row.label}</span>
          <strong>{row.value}</strong>
        </div>
      ))}
    </div>
  );
}

const AXIS_TICK = { fill: 'var(--text-muted)', fontSize: 12 };
const LINE_PADDING = { left: 16, right: 8 };
const GRID = <CartesianGrid vertical={false} stroke="var(--border-soft)" />;

// Nút chọn kiểu biểu đồ
function ChartTypeSwitch({ value, onChange, t }) {
  return (
    <div className="call-stats-switch" role="radiogroup" aria-label={t('callStats.chartType')}>
      {CHART_TYPES.map(({ id, Icon, labelKey }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          className={value === id ? 'active' : ''}
          onClick={() => onChange(id)}
          title={t(labelKey)}
        >
          <Icon size={16} aria-hidden="true" />
          <span>{t(labelKey)}</span>
        </button>
      ))}
    </div>
  );
}

// Chú thích màu
function Legend({ items, t }) {
  return (
    <ul className="call-stats-legend">
      {items.map((s) => (
        <li key={s.key}>
          <span className="call-stats-swatch" style={{ background: s.color }} />
          {t(s.labelKey)}
        </li>
      ))}
    </ul>
  );
}

// Biểu đồ tròn
function DonutChart({ slices, total, t }) {
  const shown = slices.filter((s) => s.value > 0);
  return (
    <div className="call-stats-pie">
      <div className="call-stats-pie-chart">
        <ResponsiveContainer width="100%" height={CHART_HEIGHT - 20}>
          <PieChart>
            <Pie
              data={shown}
              dataKey="value"
              nameKey="label"
              innerRadius="58%"
              outerRadius="92%"
              paddingAngle={shown.length > 1 ? 1.5 : 0}
              stroke="var(--surface)"
              strokeWidth={2}
              isAnimationActive={false}
            >
              {shown.map((s) => (
                <Cell key={s.key} fill={s.color} />
              ))}
            </Pie>
            <Tooltip
              content={
                <ChartTooltip
                  title={(d) => d.label}
                  rows={(d) => [
                    { label: t('callStats.totalCalls'), value: `${d.value} · ${Math.round((d.value / total) * 100)}%` },
                  ]}
                />
              }
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="call-stats-pie-center" aria-hidden="true">
          <strong>{total}</strong>
          <span>{t('callStats.pieTotal')}</span>
        </div>
      </div>
      <ul className="call-stats-pie-legend">
        {slices.map((s) => (
          <li key={s.key}>
            <span className="call-stats-swatch" style={{ background: s.color }} />
            <span className="call-stats-pie-label">{s.label}</span>
            <strong>{s.value}</strong>
            <span className="call-stats-pie-pct">{total ? `${Math.round((s.value / total) * 100)}%` : '—'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function DailyChart({ data, type, totals, t }) {
  if (type === 'pie') {
    const slices = DAY_SERIES.map((s) => ({ key: s.key, label: t(s.labelKey), value: totals[s.key], color: s.color }));
    return <DonutChart slices={slices} total={totals.total} t={t} />;
  }
  const tooltip = (
    <Tooltip
      cursor={type === 'bar' ? { fill: 'var(--surface-3)' } : { stroke: 'var(--border-strong)' }}
      content={
        <ChartTooltip
          title={(d) => `${d.label} · ${t('callStats.totalCalls')}: ${d.total}`}
          rows={(d) => DAY_SERIES.map((s) => ({ label: t(s.labelKey), value: d[s.key], color: s.color }))}
        />
      }
    />
  );
  const xAxis = (
    <XAxis
      dataKey="label"
      tick={AXIS_TICK}
      axisLine={false}
      tickLine={false}
      interval="preserveStartEnd"
      minTickGap={8}
      padding={type === 'line' ? LINE_PADDING : undefined}
    />
  );
  const yAxis = <YAxis allowDecimals={false} tick={AXIS_TICK} axisLine={false} tickLine={false} width={36} />;
  if (type === 'line') {
    return (
      <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          {GRID}
          {xAxis}
          {yAxis}
          {tooltip}
          {DAY_SERIES.map((s, i) => (
            <Line
              key={s.key}
              type="monotone"
              dataKey={s.key}
              name={t(s.labelKey)}
              stroke={s.color}
              strokeWidth={i === 0 ? 2.5 : 2}
              dot={{ r: 3, strokeWidth: 0, fill: s.color }}
              activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--surface)' }}
              isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    );
  }
  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        {GRID}
        {xAxis}
        {yAxis}
        {tooltip}
        {DAY_SERIES.map((s, i) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            name={t(s.labelKey)}
            stackId="day"
            fill={s.color}
            stroke="var(--surface)"
            strokeWidth={1}
            maxBarSize={28}
            radius={i === DAY_SERIES.length - 1 ? [4, 4, 0, 0] : 0}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

function HourlyChart({ data, type, t }) {
  if (type === 'pie') {
    const total = data.reduce((sum, h) => sum + h.total, 0);
    const slices = PERIODS.map((p) => ({
      key: p.key,
      label: t(p.labelKey),
      color: p.color,
      value: data.filter((h) => h.hour >= p.from && h.hour < p.to).reduce((sum, h) => sum + h.total, 0),
    }));
    return <DonutChart slices={slices} total={total} t={t} />;
  }
  const tooltip = (
    <Tooltip
      cursor={type === 'bar' ? { fill: 'var(--surface-3)' } : { stroke: 'var(--border-strong)' }}
      content={
        <ChartTooltip
          title={(d) => `${d.label}:00 – ${d.label}:59 · ${t('callStats.totalCalls')}: ${d.total}`}
          rows={(d) => DAY_SERIES.map((s) => ({ label: t(s.labelKey), value: d[s.key], color: s.color }))}
        />
      }
    />
  );
  const xAxis = (
    <XAxis
      dataKey="label"
      tick={AXIS_TICK}
      axisLine={false}
      tickLine={false}
      interval="preserveStartEnd"
      minTickGap={4}
      padding={type === 'line' ? LINE_PADDING : undefined}
    />
  );
  const yAxis = <YAxis allowDecimals={false} tick={AXIS_TICK} axisLine={false} tickLine={false} width={36} />;
  if (type === 'line') {
    return (
      <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          {GRID}
          {xAxis}
          {yAxis}
          {tooltip}
          <Line
            type="monotone"
            dataKey="total"
            name={t('callStats.totalCalls')}
            stroke="var(--chart-answered)"
            strokeWidth={2.5}
            dot={false}
            activeDot={{ r: 5, strokeWidth: 2, stroke: 'var(--surface)' }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    );
  }
  return (
    <ResponsiveContainer width="100%" height={CHART_HEIGHT}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        {GRID}
        {xAxis}
        {yAxis}
        {tooltip}
        <Bar
          dataKey="total"
          name={t('callStats.totalCalls')}
          fill="var(--chart-answered)"
          maxBarSize={20}
          radius={[4, 4, 0, 0]}
          isAnimationActive={false}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

function computeStats(calls) {
  let answered = 0;
  let missed = 0;
  let failed = 0;
  let talkSeconds = 0;
  let timedCalls = 0;
  const direction = { outbound: 0, inbound: 0, internal: 0 };

  for (const c of calls) {
    const seconds = c.type === ANSWERED ? parseDuration(c.duration) : null;
    if (c.type === ANSWERED) answered += 1;
    else if (c.type === MISSED) missed += 1;
    else if (c.type === FAILED) failed += 1;
    direction[callDirection(c)] += 1;
    if (seconds !== null) {
      talkSeconds += seconds;
      timedCalls += 1;
    }
  }

  return {
    total: calls.length,
    answered,
    missed,
    failed,
    ...direction,
    answerRate: calls.length ? answered / calls.length : null,
    talkSeconds,
    avgSeconds: timedCalls ? talkSeconds / timedCalls : null,
  };
}

// Cuộc gọi của một ngày cho biểu đồ theo giờ
function useDayCalls(day) {
  const [result, setResult] = useState({ day: '', calls: [], failed: false, partial: false });
  useEffect(() => {
    if (!day) return undefined;
    const controller = new AbortController();
    fetchCallHistory({ from: day, to: day, limit: STATS_LIMIT, signal: controller.signal })
      .then(({ calls, truncated }) => {
        if (controller.signal.aborted) return;
        const list = calls.filter((c) => !c.date || c.date === day);
        setResult({ day, calls: list, failed: false, partial: truncated || calls.length >= STATS_LIMIT });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.error('Lỗi tải CDR theo ngày:', err);
        setResult({ day, calls: [], failed: true, partial: false });
      });
    return () => controller.abort();
  }, [day]);
  const ready = Boolean(day) && result.day === day;
  return {
    ready,
    loading: Boolean(day) && !ready,
    failed: ready && result.failed,
    partial: ready && result.partial,
    calls: ready ? result.calls : [],
  };
}

function CallStatsPage() {
  const { t } = usePreferences();
  const [range, setRange] = useState(defaultRange);
  const [result, setResult] = useState({ key: '', calls: [], failed: false, truncated: false });
  const [dayChart, setDayChart] = useChartType('day');
  const [hourChart, setHourChart] = useChartType('hour');
  const today = isoDate(new Date());
  const [hourDay, setHourDay] = useState(today);
  const [overviewOpen, setOverviewOpen] = useState(false);

  const rangeError = rangeErrorOf(range.from, range.to);
  const rangeKey = rangeError ? '' : `${range.from}|${range.to}`;

  useEffect(() => {
    if (!rangeKey) return undefined;
    const [from, to] = rangeKey.split('|');
    const controller = new AbortController();
    fetchCallHistory({ from, to, limit: STATS_LIMIT, signal: controller.signal })
      .then(({ calls, truncated }) => {
        if (controller.signal.aborted) return;
        setResult({ key: rangeKey, calls, failed: false, truncated });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.error('Lỗi tải CDR cho thống kê:', err);
        setResult({ key: rangeKey, calls: [], failed: true, truncated: false });
      });
    return () => controller.abort();
  }, [rangeKey]);

  const ready = Boolean(rangeKey) && result.key === rangeKey;
  const loading = Boolean(rangeKey) && !ready;
  const calls = useMemo(() => {
    if (!ready) return [];
    const [from, to] = rangeKey.split('|');
    return result.calls.filter((c) => !c.date || (c.date >= from && c.date <= to));
  }, [ready, rangeKey, result.calls]);
  const stats = useMemo(() => computeStats(calls), [calls]);
  const daily = useMemo(() => {
    if (!ready) return [];
    const [from, to] = rangeKey.split('|');
    return buildDaily(calls, from, to);
  }, [ready, rangeKey, calls]);
  const hitLimit = ready && result.calls.length >= STATS_LIMIT;
  const truncated = ready && !hitLimit && result.truncated;
  const showData = ready && !result.failed;

  const dayCalls = useDayCalls(/^\d{4}-\d{2}-\d{2}$/.test(hourDay) ? hourDay : '');
  const hourly = useMemo(() => buildHourly(dayCalls.calls), [dayCalls.calls]);

  const value = (text) => (showData ? text : '—');
  const rateText = stats.answerRate === null ? '—' : `${Math.round(stats.answerRate * 100)}%`;
  const overviewCells = [
    { key: 'total', label: t('callStats.total'), value: value(stats.total) },
    { key: 'answered', tone: 'answered', label: t('calls.type.answered'), value: value(stats.answered) },
    { key: 'missed', tone: 'missed', label: t('calls.type.missed'), value: value(stats.missed) },
    { key: 'failed', tone: 'failed', label: t('calls.type.failed'), value: value(stats.failed) },
    { key: 'rate', label: t('callStats.answerRate'), value: value(rateText) },
    {
      key: 'outbound',
      label: t('callStats.outbound'),
      hint: t('callStats.outboundHint'),
      value: value(stats.outbound),
    },
    { key: 'inbound', label: t('callStats.inbound'), hint: t('callStats.inboundHint'), value: value(stats.inbound) },
    {
      key: 'internal',
      label: t('callStats.internal'),
      hint: t('callStats.internalHint'),
      value: value(stats.internal),
    },
    { key: 'talk', label: t('callStats.talkTime'), value: value(formatDuration(stats.talkSeconds)) },
    {
      key: 'avg',
      label: t('callStats.avgTalk'),
      value: value(stats.avgSeconds === null ? '—' : formatDuration(stats.avgSeconds)),
    },
  ];
  let overviewSummary = '—';
  if (loading) overviewSummary = '…';
  else if (showData) {
    overviewSummary = t('callStats.overviewSummary', {
      total: stats.total,
      rate: rateText,
      talk: formatDuration(stats.talkSeconds),
    });
  }

  const hourHasData = dayCalls.ready && !dayCalls.failed && dayCalls.calls.length > 0;
  let hourEmpty = t('callStats.emptyDay');
  if (dayCalls.loading) hourEmpty = t('calls.loading');
  else if (dayCalls.failed) hourEmpty = t('calls.loadError');

  return (
    <MainLayout>
      <h1 className="visually-hidden">{t('nav.call-stats')}</h1>

      <div className="calls-filter-bar">
        <label className="calls-date-label">
          {t('calls.fromDate')}
          <input
            type="date"
            value={range.from}
            max={range.to || undefined}
            onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
          />
        </label>
        <label className="calls-date-label">
          {t('calls.toDate')}
          <input
            type="date"
            value={range.to}
            min={range.from || undefined}
            onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
          />
        </label>
        <button className="secondary-btn" onClick={() => setRange(defaultRange())}>
          {t('calls.clearFilters')}
        </button>
      </div>

      {rangeError && (
        <div className="calls-error" role="alert">
          <CircleAlert size={18} />
          {t(rangeError.key, rangeError.params)}
        </div>
      )}
      {ready && result.failed && (
        <div className="calls-error" role="alert">
          <CircleAlert size={18} />
          {t('calls.loadError')}
        </div>
      )}
      {hitLimit && (
        <div className="call-stats-warning" role="status">
          <TriangleAlert size={18} />
          {t('callStats.limitWarning', { count: STATS_LIMIT })}
        </div>
      )}
      {truncated && (
        <div className="call-stats-warning" role="status">
          <TriangleAlert size={18} />
          {t('callStats.truncatedWarning')}
        </div>
      )}

      <section className="call-stats-overview">
        <button
          type="button"
          className="call-stats-overview-toggle"
          aria-expanded={overviewOpen}
          aria-controls="call-stats-overview-grid"
          onClick={() => setOverviewOpen((open) => !open)}
        >
          <ChevronRight size={16} className="call-stats-overview-chevron" aria-hidden="true" />
          <span className="call-stats-overview-title">{t('callStats.overview')}</span>
          {!overviewOpen && <span className="call-stats-overview-summary">{overviewSummary}</span>}
        </button>
        {overviewOpen && (
          <dl id="call-stats-overview-grid" className="call-stats-overview-grid" aria-busy={loading}>
            {overviewCells.map((cell) => (
              <div key={cell.key} className="call-stats-cell" title={cell.hint}>
                <dt className={cell.tone ? `call-stats-label dot ${cell.tone}` : 'call-stats-label'}>{cell.label}</dt>
                <dd className="call-stats-cell-value">{loading ? '…' : cell.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      <div className="call-stats-charts">
        <section className="call-stats-card" aria-labelledby="call-stats-by-day">
          <div className="call-stats-card-head">
            <h2 id="call-stats-by-day" className="call-stats-heading">
              {t('callStats.byDay')}
            </h2>
            <ChartTypeSwitch value={dayChart} onChange={setDayChart} t={t} />
          </div>
          <div className="call-stats-card-sub">
            {dayChart !== 'pie' ? <Legend items={DAY_SERIES} t={t} /> : <span>{t('callStats.pieByType')}</span>}
          </div>
          {showData && stats.total > 0 ? (
            <>
              <DailyChart data={daily} type={dayChart} totals={stats} t={t} />
              <details className="call-stats-table-view">
                <summary>{t('callStats.tableView')}</summary>
                <div className="table-wrapper">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>{t('calls.date')}</th>
                        {DAY_SERIES.map((s) => (
                          <th key={s.key} className="call-stats-num">
                            {t(s.labelKey)}
                          </th>
                        ))}
                        <th className="call-stats-num">{t('callStats.totalCalls')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {daily.map((d) => (
                        <tr key={d.date}>
                          <td>{d.label}</td>
                          {DAY_SERIES.map((s) => (
                            <td key={s.key} className="call-stats-num">
                              {d[s.key]}
                            </td>
                          ))}
                          <td className="call-stats-num">
                            <strong>{d.total}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          ) : (
            <div className="call-stats-chart-empty">{loading ? t('calls.loading') : t('callStats.empty')}</div>
          )}
        </section>

        <section className="call-stats-card" aria-labelledby="call-stats-by-hour">
          <div className="call-stats-card-head">
            <h2 id="call-stats-by-hour" className="call-stats-heading">
              {t('callStats.byHour')}
            </h2>
            <ChartTypeSwitch value={hourChart} onChange={setHourChart} t={t} />
          </div>
          <div className="call-stats-card-sub call-stats-day-picker">
            <button
              type="button"
              className="call-stats-day-btn"
              onClick={() => setHourDay((d) => shiftDay(d || today, -1))}
              title={t('callStats.prevDay')}
              aria-label={t('callStats.prevDay')}
            >
              <ChevronLeft size={16} />
            </button>
            <input
              type="date"
              className="call-stats-day-input"
              value={hourDay}
              max={today}
              onChange={(e) => setHourDay(e.target.value)}
              aria-label={t('callStats.hourDay')}
            />
            <button
              type="button"
              className="call-stats-day-btn"
              onClick={() => setHourDay((d) => shiftDay(d || today, 1))}
              disabled={hourDay >= today}
              title={t('callStats.nextDay')}
              aria-label={t('callStats.nextDay')}
            >
              <ChevronRight size={16} />
            </button>
            {hourDay !== today && (
              <button type="button" className="call-stats-today" onClick={() => setHourDay(today)}>
                {t('callStats.today')}
              </button>
            )}
            {hourHasData && (
              <span
                className="call-stats-day-total"
                title={dayCalls.partial ? t('callStats.truncatedWarning') : undefined}
              >
                {t('callStats.dayTotal', { count: dayCalls.calls.length })}
                {dayCalls.partial && <TriangleAlert size={14} aria-label={t('callStats.truncatedWarning')} />}
              </span>
            )}
          </div>
          {hourHasData ? (
            <HourlyChart data={hourly} type={hourChart} t={t} />
          ) : (
            <div className="call-stats-chart-empty">{hourEmpty}</div>
          )}
        </section>
      </div>

      <p className="call-stats-note">{t('callStats.sourceNote')}</p>
    </MainLayout>
  );
}

export default CallStatsPage;
