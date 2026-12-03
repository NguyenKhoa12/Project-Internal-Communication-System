import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  ClipboardList,
  Headset,
  Inbox,
  ListChecks,
  Plus,
  Search,
  Settings2,
  UserRound,
} from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import DateRangeFilter from '@/components/common/DateRangeFilter';
import { usePreferences } from '@/context/preferences';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useSupportRequestsWaiting } from '@/hooks/useSupportWaiting';
import { formatDateTime, formatSeparator } from '@/utils/format';
import { inDateRange } from '@/utils/dateRange';
import { matchesSearch } from '@/utils/search';
import { canReplySupport } from '@/services/supportService';
import {
  getRequestContext,
  handlesRequests,
  isInMyQueue,
  isMine,
  isRequestsLoaded,
  PRIORITIES,
  refreshSupportRequests,
  routeForType,
} from '@/services/supportRequestService';
import { GroupIcon, RequestCode, RequestPriority, RequestStatus } from './requestShared';
import {
  groupName,
  requestPath,
  SUPPORT_NEW_PATH,
  SUPPORT_SETTINGS_PATH,
  unitName,
  useRequestData,
} from './requestUtils';
import { SUPPORT_INBOX_PATH } from './supportShared';
import './SupportDesk.css';

const STATUS_FILTERS = [
  'all',
  'pending',
  'received',
  'in_progress',
  'waiting_approval',
  'need_info',
  'completed',
  'closed',
];
const matchesStatus = (request, filter) => {
  if (filter === 'all') return true;
  if (filter === 'closed') return request.status === 'rejected' || request.status === 'cancelled';
  return request.status === filter;
};

// Trang chính mục Hỗ trợ
function SupportHomePage() {
  const { t } = usePreferences();
  const user = useCurrentUser();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { requests, catalog } = useRequestData();
  const chatWaiting = useSupportRequestsWaiting();
  const ctx = getRequestContext();
  const me = user.extension;
  const handler = handlesRequests(ctx);
  const [loaded, setLoaded] = useState(isRequestsLoaded);
  const [loadError, setLoadError] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [groupFilter, setGroupFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  useEffect(() => {
    refreshSupportRequests().then(
      () => {
        setLoaded(true);
        setLoadError(false);
      },
      () => setLoadError(true)
    );
  }, []);

  const mine = useMemo(() => requests.filter((r) => isMine(r, me)), [requests, me]);
  const queue = useMemo(() => requests.filter((r) => isInMyQueue(r, ctx, me)), [requests, ctx, me]);
  const tabParam = searchParams.get('tab');
  let tab = tabParam === 'queue' || tabParam === 'all' ? tabParam : 'mine';
  if (!handler && tab !== 'mine') tab = 'mine';
  if (!tabParam && handler && queue.length > 0) tab = 'queue';
  const setTab = (next) => {
    setSearchParams(next === 'mine' ? {} : { tab: next }, { replace: true });
    setStatusFilter('all');
  };

  const base = tab === 'queue' ? queue : tab === 'all' ? requests : mine;
  const shown = base.filter(
    (r) =>
      matchesStatus(r, statusFilter) &&
      (groupFilter === 'all' || r.groupId === groupFilter) &&
      (priorityFilter === 'all' || r.priority === priorityFilter) &&
      inDateRange(r.createdAt, fromDate, toDate) &&
      matchesSearch(search, [r.code, r.title, r.typeName, r.requesterName, r.assigneeName])
  );
  const countOf = (filter) => base.filter((r) => matchesStatus(r, filter)).length;
  const filtering =
    search.trim() !== '' ||
    statusFilter !== 'all' ||
    groupFilter !== 'all' ||
    priorityFilter !== 'all' ||
    fromDate ||
    toDate;
  const clearFilters = () => {
    setSearch('');
    setStatusFilter('all');
    setGroupFilter('all');
    setPriorityFilter('all');
    setFromDate('');
    setToDate('');
  };

  const common = catalog.types.filter((type) => type.active && type.common);
  const showRequester = tab !== 'mine';
  const open = (request) => navigate(requestPath(request.id));

  const tabs = [
    {
      id: 'mine',
      icon: UserRound,
      label: t('req.tab.mine'),
      count: mine.filter((r) => r.status === 'need_info').length,
    },
    ...(handler ? [{ id: 'queue', icon: ListChecks, label: t('req.tab.queue'), count: queue.length }] : []),
    ...(handler ? [{ id: 'all', icon: ClipboardList, label: t('req.tab.all'), count: 0 }] : []),
  ];

  let emptyText = '';
  if (loaded && base.length === 0) {
    emptyText = { mine: t('req.emptyMine'), queue: t('req.emptyQueue'), all: t('req.emptyAll') }[tab];
  } else if (loaded && shown.length === 0) {
    emptyText = t('req.noMatch');
  }

  return (
    <MainLayout>
      <div className="rq-page">
        <h1 className="visually-hidden">{t('nav.support')}</h1>

        <div className="rq-head">
          <nav className="rq-tabs" aria-label={t('nav.support')}>
            {tabs.map(({ id, icon: Icon, label, count }) => (
              <button
                key={id}
                type="button"
                className={`rq-tab ${tab === id ? 'active' : ''}`}
                aria-current={tab === id ? 'page' : undefined}
                onClick={() => setTab(id)}
              >
                <Icon size={16} aria-hidden="true" />
                {label}
                {count > 0 && <span className="rq-tab-count">{count}</span>}
              </button>
            ))}
            {canReplySupport() && (
              <button type="button" className="rq-tab" onClick={() => navigate(SUPPORT_INBOX_PATH)}>
                <Headset size={16} aria-hidden="true" />
                {t('req.tab.inbox')}
                {chatWaiting > 0 && <span className="rq-tab-count">{chatWaiting}</span>}
              </button>
            )}
            {user.isAdmin && (
              <button type="button" className="rq-tab" onClick={() => navigate(SUPPORT_SETTINGS_PATH)}>
                <Settings2 size={16} aria-hidden="true" />
                {t('req.tab.settings')}
              </button>
            )}
          </nav>
          <button type="button" className="primary-btn rq-new-btn" onClick={() => navigate(SUPPORT_NEW_PATH)}>
            <Plus size={16} aria-hidden="true" />
            {t('req.new')}
          </button>
        </div>

        {tab === 'mine' && common.length > 0 && (
          <section className="rq-shortcuts" aria-labelledby="rq-shortcuts-title">
            <div className="rq-shortcuts-head">
              <div>
                <h2 id="rq-shortcuts-title" className="rq-serif-title">
                  {t('req.shortcutsTitle')}
                </h2>
                <p className="rq-muted">{t('req.shortcutsHint')}</p>
              </div>
              <button type="button" className="link-btn rq-all-types" onClick={() => navigate(SUPPORT_NEW_PATH)}>
                {t('req.allTypes')}
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </div>
            <div className="rq-shortcut-grid">
              {common.map((type) => (
                <button
                  key={type.id}
                  type="button"
                  className="rq-shortcut"
                  onClick={() => navigate(`${SUPPORT_NEW_PATH}?type=${encodeURIComponent(type.id)}`)}
                >
                  <span className="rq-group-tile">
                    <GroupIcon groupId={type.groupId} size={18} />
                  </span>
                  <span className="rq-shortcut-text">
                    <strong>{type.name}</strong>
                    <span>{unitName(t, routeForType(type, user.role).handlerRole)}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="rq-list" aria-label={tabs.find((x) => x.id === tab)?.label}>
          <div className="rq-chips" role="group" aria-label={t('req.filterStatus')}>
            {STATUS_FILTERS.map((id) => {
              const count = countOf(id);
              if (id !== 'all' && count === 0 && statusFilter !== id) return null;
              return (
                <button
                  key={id}
                  type="button"
                  className={`rq-chip ${statusFilter === id ? 'active' : ''}`}
                  aria-pressed={statusFilter === id}
                  onClick={() => setStatusFilter(id)}
                >
                  {id !== 'all' && <span className={`rq-dot ${id}`} aria-hidden="true" />}
                  {t(`req.filter.${id}`)}
                  <span className="rq-chip-count">{count}</span>
                </button>
              );
            })}
          </div>

          <div className="list-toolbar">
            <label className="list-search">
              <Search size={16} aria-hidden="true" />
              <input
                autoComplete="off"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('req.searchPlaceholder')}
                aria-label={t('req.searchPlaceholder')}
              />
            </label>
            <select
              className="list-select"
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              aria-label={t('req.col.type')}
            >
              <option value="all">{t('req.allGroups')}</option>
              {catalog.groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
            <select
              className="list-select"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              aria-label={t('req.col.priority')}
            >
              <option value="all">{t('req.allPriorities')}</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {t(`req.priority.${p}`)}
                </option>
              ))}
            </select>
            <DateRangeFilter from={fromDate} to={toDate} onFromChange={setFromDate} onToChange={setToDate} />
          </div>

          {loadError && <div className="rq-error">{t('req.loadFailed')}</div>}

          <div className="table-wrapper rq-table-wrap">
            <table className={`data-table rq-table ${showRequester ? 'wide' : ''}`}>
              <colgroup>
                <col className="rq-col-code" />
                <col />
                {showRequester && <col className="rq-col-person" />}
                <col className="rq-col-unit" />
                <col className="rq-col-person" />
                <col className="rq-col-priority" />
                <col className="rq-col-status" />
                <col className="rq-col-time" />
              </colgroup>
              <thead>
                <tr>
                  <th>{t('req.col.code')}</th>
                  <th>{t('req.col.request')}</th>
                  {showRequester && <th>{t('req.col.requester')}</th>}
                  <th>{t('req.col.unit')}</th>
                  <th>{t('req.col.assignee')}</th>
                  <th>{t('req.col.priority')}</th>
                  <th>{t('req.col.status')}</th>
                  <th>{t('req.col.updated')}</th>
                </tr>
              </thead>
              <tbody>
                {!loaded && !loadError && (
                  <tr>
                    <td colSpan={showRequester ? 8 : 7} className="empty-row">
                      {t('req.loading')}
                    </td>
                  </tr>
                )}
                {emptyText && (
                  <tr>
                    <td colSpan={showRequester ? 8 : 7} className="empty-row">
                      {emptyText}
                      {filtering && base.length > 0 && (
                        <>
                          {' '}
                          <button type="button" className="link-btn" onClick={clearFilters}>
                            {t('calls.clearFilters')}
                          </button>
                        </>
                      )}
                      {tab === 'mine' && base.length === 0 && (
                        <>
                          {' '}
                          <button type="button" className="link-btn" onClick={() => navigate(SUPPORT_NEW_PATH)}>
                            {t('req.newFirst')}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                )}
                {shown.map((r) => (
                  <tr key={r.id} className={`rq-row ${r.status}`} onClick={() => open(r)}>
                    <td>
                      <RequestCode code={r.code} />
                    </td>
                    <td>
                      <button type="button" className="rq-title-btn" title={r.title}>
                        <span className="rq-row-title">{r.title}</span>
                        <span className="rq-row-type">
                          <GroupIcon groupId={r.groupId} size={13} />
                          {r.title === r.typeName ? groupName(catalog, r.groupId) || r.typeName : r.typeName}
                        </span>
                      </button>
                    </td>
                    {showRequester && (
                      <td className="rq-cell-wrap" title={r.requesterName}>
                        {r.requesterName}
                      </td>
                    )}
                    <td className="rq-cell-wrap">
                      {unitName(t, r.handlerRole)}
                      {r.status === 'waiting_approval' && r.approverRole && (
                        <span className="rq-cell-sub">
                          {t('req.waitingFor', { unit: unitName(t, r.approverRole) })}
                        </span>
                      )}
                    </td>
                    <td className="rq-cell-wrap">
                      {r.assigneeName || <span className="rq-muted">{t('req.unassigned')}</span>}
                    </td>
                    <td>
                      <RequestPriority priority={r.priority} />
                    </td>
                    <td>
                      <RequestStatus status={r.status} />
                    </td>
                    <td className="rq-cell-time" title={formatDateTime(r.updatedAt)}>
                      {formatSeparator(r.updatedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filtering && shown.length > 0 && (
            <p className="rq-count">
              <Inbox size={14} aria-hidden="true" /> {t('req.shownCount', { shown: shown.length, total: base.length })}
            </p>
          )}
        </section>
      </div>
    </MainLayout>
  );
}

export default SupportHomePage;
