import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { CircleAlert, Download } from 'lucide-react';
import {
  CDR_LIMIT,
  failedReasonText,
  fetchCallHistory,
  FAILED_CALLS_EVENT,
  loadFailedCalls,
  refreshFailedCalls,
} from '@/services/callService';
import { DEPARTMENT_GROUPS } from '@/services/departmentService';
import { getSiteFooter } from '@/services/siteService';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { loadStaff, STAFF_CACHE_KEY, STAFF_UPDATED_EVENT } from '@/services/staffService';
import MainLayout from '@/components/layout/MainLayout';
import CallButton from '@/components/common/CallButton';
import { useDepartments } from '@/hooks/useDepartments';
import { getExtensionLabel } from '@/utils/phone';
import { getDepartmentGroupLabel, getDepartmentName } from '@/utils/labels';
import { matchesSearch } from '@/utils/search';
import { usePreferences } from '@/context/preferences';
import { tOr } from '@/i18n';
import './CallsPage.css';

const SEARCH_DELAY_MS = 400;

const TYPE_OPTIONS = ['all', 'Đã trả lời', 'Nhỡ', 'Thất bại'];
const TYPE_PARAMS = { 'Đã trả lời': 'answered', Nhỡ: 'missed', 'Thất bại': 'failed' };
const TYPE_KEYS = {
  all: 'common.all',
  'Đã trả lời': 'calls.type.answered',
  Nhỡ: 'calls.type.missed',
  'Thất bại': 'calls.type.failed',
};

function typeLabel(type) {
  return TYPE_KEYS[type] ? tOr(TYPE_KEYS[type], type) : type;
}

function typeClass(type) {
  if (type === 'Đã trả lời') return 'active';
  if (type === 'Nhỡ') return 'inactive-danger';
  return 'progress';
}

function formatDate(isoDate) {
  const [y, m, d] = isoDate.split('-');
  return `${d}/${m}/${y}`;
}

function toTimestamp(c) {
  return new Date(`${c.date}T${c.time}`).getTime();
}

// Cuộc gọi thất bại đã có trong CDR
function inCdr(local, cdr) {
  const at = toTimestamp(local);
  return cdr.some(
    (c) =>
      String(c.caller) === local.caller &&
      String(c.callee).endsWith(local.callee.replace(/^9(?=0)/, '')) &&
      Math.abs(toTimestamp(c) - at) <= 60000
  );
}

// Danh bạ nhân viên, tự cập nhật khi danh bạ đổi
function subscribeStaff(callback) {
  const onStorage = (e) => {
    if (e.key === STAFF_CACHE_KEY) callback();
  };
  window.addEventListener(STAFF_UPDATED_EVENT, callback);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(STAFF_UPDATED_EVENT, callback);
    window.removeEventListener('storage', onStorage);
  };
}

// Phòng ban của máy nhánh
function departmentOf(staff, number) {
  const text = String(number ?? '');
  if (!text) return '';
  return staff.find((p) => p.extension === text)?.department || '';
}

// Chữ để tìm của một số máy
function searchFields(staff, number) {
  const text = String(number ?? '');
  const person = text ? staff.find((p) => p.extension === text) : null;
  return person ? [text, person.name, getDepartmentName(person.department)] : [text];
}

function todayIso() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// Ô CSV
function csvCell(value) {
  const text = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

// Số máy nhánh / số điện thoại toàn chữ số
function csvNumberCell(value) {
  const text = String(value ?? '');
  return /^\d+$/.test(text) ? `"=""${text}"""` : csvCell(text);
}

// Tải file CSV
function downloadCsv(fileName, lines) {
  const blob = new Blob([`﻿${lines.join('\r\n')}\r\n`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const CSV_COLUMNS = 12;
const CSV_LEFT = 0;
const CSV_CENTER = 4;
const CSV_RIGHT = 7;
const CSV_RULE = '————————————';

function csvLine(cells) {
  const row = Array(CSV_COLUMNS).fill('');
  Object.entries(cells).forEach(([col, text]) => {
    if (text) row[col] = csvCell(text);
  });
  return row.join(',');
}

function officialDate(t, isoDate) {
  const [y, m, d] = isoDate.split('-');
  return t('calls.csv.dateLine', { d, m, y });
}

function csvRange(t, fromDate, toDate) {
  if (fromDate && toDate) return t('calls.csv.range', { from: formatDate(fromDate), to: formatDate(toDate) });
  if (fromDate) return t('calls.csv.rangeFrom', { from: formatDate(fromDate) });
  if (toDate) return t('calls.csv.rangeTo', { to: formatDate(toDate) });
  return t('calls.csv.rangeUntil', { date: formatDate(todayIso()) });
}

function csvHeading({ t, footer, filters }) {
  const left = [footer.unit, footer.schoolName || t('brand.tagline')].filter(Boolean).map((s) => s.toUpperCase());
  const right = [t('calls.csv.nation'), t('calls.csv.motto')];
  const scope = [
    filters.department !== 'all' && t('calls.csv.department', { name: getDepartmentName(filters.department) }),
    filters.type !== 'all' && t('calls.csv.callType', { name: typeLabel(filters.type) }),
    filters.query && t('calls.csv.keyword', { text: filters.query }),
  ].filter(Boolean);
  return [
    ...right.map((text, i) => csvLine({ [CSV_LEFT]: left[i], [CSV_RIGHT]: text })),
    csvLine({ [CSV_LEFT]: CSV_RULE, [CSV_RIGHT]: CSV_RULE }),
    csvLine({ [CSV_RIGHT]: officialDate(t, todayIso()) }),
    '',
    csvLine({ [CSV_CENTER]: t('calls.csv.title') }),
    csvLine({ [CSV_CENTER]: csvRange(t, filters.fromDate, filters.toDate) }),
    ...scope.map((text) => csvLine({ [CSV_LEFT]: text })),
    '',
  ];
}

function csvClosing({ t, calls, signer }) {
  const count = (type) => calls.filter((c) => c.type === type).length;
  return [
    '',
    csvLine({
      [CSV_LEFT]: t('calls.csv.total', {
        count: calls.length,
        answered: count('Đã trả lời'),
        missed: count('Nhỡ'),
        failed: count('Thất bại'),
      }),
    }),
    '',
    csvLine({ 1: t('calls.csv.preparer'), [CSV_RIGHT + 1]: t('calls.csv.head') }),
    csvLine({ 1: t('calls.csv.sign'), [CSV_RIGHT + 1]: t('calls.csv.signSeal') }),
    '',
    '',
    '',
    csvLine({ 1: signer }),
  ];
}

// Dòng CSV của danh sách cuộc gọi
function buildCallCsv({ t, calls, staff, footer, filters, signer }) {
  const person = (number) => staff.find((p) => p.extension === String(number ?? '')) || null;
  const header = [
    t('calls.csv.no'),
    t('calls.caller'),
    t('calls.csv.callerName'),
    t('calls.callerDept'),
    t('calls.callee'),
    t('calls.csv.calleeName'),
    t('calls.calleeDept'),
    t('calls.date'),
    t('calls.time'),
    t('calls.duration'),
    t('calls.type'),
    t('calls.reason'),
  ].map(csvCell);
  const rows = calls.map((c, i) => {
    const caller = person(c.caller);
    const callee = person(c.callee);
    return [
      csvCell(i + 1),
      csvNumberCell(c.caller),
      csvCell(caller?.name),
      csvCell(caller ? getDepartmentName(caller.department) : ''),
      csvNumberCell(c.callee),
      csvCell(callee?.name),
      csvCell(callee ? getDepartmentName(callee.department) : ''),
      csvCell(formatDate(c.date)),
      csvCell(c.time),
      csvCell(c.duration),
      csvCell(typeLabel(c.type)),
      csvCell(c.reason ? failedReasonText(t, c.reason) : ''),
    ].join(',');
  });
  return [...csvHeading({ t, footer, filters }), header.join(','), ...rows, ...csvClosing({ t, calls, signer })];
}

function CallsPage() {
  const { t } = usePreferences();
  const [calls, setCalls] = useState([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [type, setType] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [department, setDepartment] = useState('all');
  const [localFailed, setLocalFailed] = useState(loadFailedCalls);
  const departments = useDepartments();
  const staff = useSyncExternalStore(subscribeStaff, loadStaff);
  const user = useCurrentUser();

  useEffect(() => {
    const refresh = () => setLocalFailed(loadFailedCalls());
    refreshFailedCalls().catch(() => {});
    window.addEventListener(FAILED_CALLS_EVENT, refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener(FAILED_CALLS_EVENT, refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);

    fetchCallHistory({
      from: fromDate,
      to: toDate,
      search: query,
      type: TYPE_PARAMS[type],
      department: department === 'all' ? '' : department,
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        setCalls(result.calls);
        setTruncated(result.truncated);
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        console.error('Lỗi tải CDR:', err);
        setFailed(true);
        setTruncated(false);
        setLoading(false);
      });
    return () => controller.abort();
  }, [query, fromDate, toDate, type, department]);

  const filteredCalls = useMemo(() => {
    const extraFailed = localFailed.filter(
      (c) =>
        (!fromDate || c.date >= fromDate) &&
        (!toDate || c.date <= toDate) &&
        (type === 'all' || c.type === type) &&
        (department === 'all' ||
          departmentOf(staff, c.caller) === department ||
          departmentOf(staff, c.callee) === department) &&
        matchesSearch(query, [...searchFields(staff, c.caller), ...searchFields(staff, c.callee)]) &&
        !inCdr(c, calls)
    );
    return [...calls, ...extraFailed].sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1));
  }, [calls, localFailed, type, query, fromDate, toDate, department, staff]);

  const resetFilters = () => {
    setSearch('');
    setQuery('');
    setType('all');
    setFromDate('');
    setToDate('');
    setDepartment('all');
  };

  // Xuất bảng ra file CSV
  const exportCsv = () => {
    downloadCsv(
      `${t('calls.csvFileName')}-${todayIso()}.csv`,
      buildCallCsv({
        t,
        calls: filteredCalls,
        staff,
        footer: getSiteFooter(),
        filters: { fromDate, toDate, type, department, query },
        signer: user.name,
      })
    );
  };

  return (
    <MainLayout>
      <h1 className="visually-hidden">{t('calls.title')}</h1>

      <div className="calls-filter-bar">
        <input
          autoComplete="off"
          type="text"
          className="calls-search-input"
          placeholder={t('common.search')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <select value={type} onChange={(e) => setType(e.target.value)}>
          {TYPE_OPTIONS.map((opt) => (
            <option key={opt} value={opt}>
              {typeLabel(opt)}
            </option>
          ))}
        </select>

        <select
          className="calls-dept-select"
          value={department}
          onChange={(e) => setDepartment(e.target.value)}
          aria-label={t('calls.departmentFilter')}
          title={t('calls.departmentFilter')}
        >
          <option value="all">{t('calls.allDepartments')}</option>
          {DEPARTMENT_GROUPS.map((group) => (
            <optgroup key={group.id} label={getDepartmentGroupLabel(group.id)}>
              {departments
                .filter((d) => d.group === group.id)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {getDepartmentName(d.id)}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>

        <label className="calls-date-label">
          {t('calls.fromDate')}
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
        </label>

        <label className="calls-date-label">
          {t('calls.toDate')}
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
        </label>

        <button className="secondary-btn" onClick={resetFilters}>
          {t('calls.clearFilters')}
        </button>

        <button
          type="button"
          className="secondary-btn calls-export-btn"
          onClick={exportCsv}
          disabled={loading || filteredCalls.length === 0}
          title={t('calls.exportHint')}
        >
          <Download size={16} />
          {t('calls.exportCsv')}
        </button>
      </div>

      {failed && (
        <div className="calls-error">
          <CircleAlert size={18} />
          {t('calls.loadError')}
        </div>
      )}

      <div className="table-wrapper">
        <table className="data-table">
          <colgroup>
            <col style={{ width: '21%' }} />
            <col style={{ width: '21%' }} />
            <col style={{ width: '14%' }} />
            <col style={{ width: '10%' }} />
            <col style={{ width: '11%' }} />
            <col style={{ width: '23%' }} />
          </colgroup>
          <thead>
            <tr>
              <th>{t('calls.caller')}</th>
              <th>{t('calls.callee')}</th>
              <th>{t('calls.date')}</th>
              <th>{t('calls.time')}</th>
              <th>{t('calls.duration')}</th>
              <th>{t('calls.type')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && (
              <tr>
                <td colSpan={6} className="empty-row">
                  {t('calls.loading')}
                </td>
              </tr>
            )}
            {!loading && filteredCalls.length === 0 && (
              <tr>
                <td colSpan={6} className="empty-row">
                  {t('calls.empty')}
                </td>
              </tr>
            )}
            {!loading &&
              filteredCalls.map((c, idx) => (
                <tr key={c.id || idx}>
                  <td>
                    <CallButton extension={c.caller} label={getExtensionLabel(c.caller)} />
                  </td>
                  <td>
                    <CallButton extension={c.callee} label={getExtensionLabel(c.callee)} />
                  </td>
                  <td>{formatDate(c.date)}</td>
                  <td>{c.time}</td>
                  <td>{c.duration}</td>
                  <td>
                    <span
                      className={`status-badge ${typeClass(c.type)}`}
                      title={c.reason ? failedReasonText(t, c.reason) : undefined}
                    >
                      {typeLabel(c.type)}
                    </span>
                    {c.reason && <span className="calls-reason">{failedReasonText(t, c.reason)}</span>}
                  </td>
                </tr>
              ))}
            {!loading && calls.length >= CDR_LIMIT && (
              <tr>
                <td colSpan={6} className="empty-row">
                  {t('calls.limitNote', { count: CDR_LIMIT })}
                </td>
              </tr>
            )}
            {!loading && truncated && (
              <tr>
                <td colSpan={6} className="empty-row">
                  {t('calls.truncatedNote')}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </MainLayout>
  );
}

export default CallsPage;
