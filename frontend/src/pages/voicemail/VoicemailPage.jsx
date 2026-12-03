import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Download,
  Inbox,
  LoaderCircle,
  Mic,
  Play,
  Search,
  Square,
  Trash2,
  Voicemail as VoicemailIcon,
} from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import Toast from '@/components/common/Toast';
import { useToast } from '@/hooks/useToast';
import { useVoicemailUnread } from '@/hooks/useVoicemailUnread';
import { usePreferences } from '@/context/preferences';
import { formatDuration, formatFileSize } from '@/utils/format';
import { matchesSearch } from '@/utils/search';
import { inDateRange } from '@/utils/dateRange';
import DateRangeFilter from '@/components/common/DateRangeFilter';
import { findStaffByExtension } from '@/services/staffService';
import {
  deleteVoicemail,
  fetchVoicemailAudio,
  fetchVoicemails,
  VOICEMAIL_KINDS,
  VOICEMAIL_UPDATED_EVENT,
  voicemailFileName,
} from '@/services/voicemailService';
import VoicemailPlayer from './VoicemailPlayer';
import './VoicemailPage.css';

const TABS = [
  { id: 'inbox', kind: VOICEMAIL_KINDS.INBOX, label: 'voicemailPage.tabInbox', Icon: Inbox },
  { id: 'mine', kind: VOICEMAIL_KINDS.RECORDINGS, label: 'voicemailPage.tabMine', Icon: Mic },
];

// Lỗi API -> lý do hiển thị
function reasonText(t, e) {
  if (e?.code === 'network') return t('voicemail.errNetwork');
  if (e?.status === 404) return t('voicemailPage.errNotFound');
  if (e?.status === 401 || e?.status === 403) return t('voicemail.errAuth');
  return t('voicemail.errServer');
}

// Người bên kia / người gọi
function peerLabel(t, voicemail) {
  const number = voicemail.peerNumber || '';
  const name = findStaffByExtension(number)?.name || voicemail.peerName || '';
  if (name && number && name !== number) return `${name} (${number})`;
  return name || number || t('call.unknown');
}

// Trang hộp thư thoại
function VoicemailPage() {
  const { t } = usePreferences();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = TABS.find((item) => item.id === searchParams.get('tab')) || TABS[0];
  const inbox = tab.kind === VOICEMAIL_KINDS.INBOX;
  const unread = useVoicemailUnread();
  const [items, setItems] = useState([]);
  const [status, setStatus] = useState('loading');
  const [player, setPlayer] = useState(null);
  const [loadingAudioId, setLoadingAudioId] = useState(null);
  const [downloadingId, setDownloadingId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [toast, showToast] = useToast(4000);
  const [search, setSearch] = useState('');
  const [heardFilter, setHeardFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const listRequestRef = useRef(0);
  const audioRequestRef = useRef(0);

  // Tải danh sách của mục đang mở
  const load = useCallback(() => {
    const request = ++listRequestRef.current;
    fetchVoicemails(tab.kind)
      .then((list) => {
        if (request !== listRequestRef.current) return;
        setItems(list);
        setStatus('ready');
      })
      .catch((e) => {
        if (request !== listRequestRef.current) return;
        setStatus((prev) => (prev === 'ready' ? prev : 'error'));
        showToast(t('voicemailPage.loadFailed', { reason: reasonText(t, e) }));
      });
  }, [tab.kind, showToast, t]);

  useEffect(() => {
    load();
    window.addEventListener(VOICEMAIL_UPDATED_EVENT, load);
    return () => {
      window.removeEventListener(VOICEMAIL_UPDATED_EVENT, load);
      listRequestRef.current += 1;
      audioRequestRef.current += 1;
    };
  }, [load]);

  useEffect(() => {
    if (!player) return undefined;
    return () => URL.revokeObjectURL(player.url);
  }, [player]);

  // Đổi mục
  const selectTab = (next) => {
    if (next.id === tab.id) return;
    audioRequestRef.current += 1;
    setPlayer(null);
    setLoadingAudioId(null);
    setConfirmDeleteId(null);
    setItems([]);
    setStatus('loading');
    setSearchParams(next.id === TABS[0].id ? {} : { tab: next.id }, { replace: true });
  };

  // Đánh dấu đã nghe
  const markHeard = (id) => setItems((prev) => prev.map((v) => (v.id === id && !v.heard ? { ...v, heard: true } : v)));

  // Nghe / dừng nghe một bản ghi
  const togglePlay = async (voicemail) => {
    if (player?.id === voicemail.id) {
      audioRequestRef.current += 1;
      setPlayer(null);
      return;
    }
    const request = ++audioRequestRef.current;
    setLoadingAudioId(voicemail.id);
    try {
      const blob = await fetchVoicemailAudio(voicemail.id, { unheard: !voicemail.heard });
      markHeard(voicemail.id);
      if (request !== audioRequestRef.current) return;
      setPlayer({ id: voicemail.id, url: URL.createObjectURL(blob) });
    } catch (e) {
      if (request === audioRequestRef.current) showToast(t('voicemailPage.playFailed', { reason: reasonText(t, e) }));
    } finally {
      if (request === audioRequestRef.current) setLoadingAudioId(null);
    }
  };

  // Tải file về máy
  const download = async (voicemail) => {
    if (downloadingId) return;
    setDownloadingId(voicemail.id);
    let url = player?.id === voicemail.id ? player.url : '';
    const ownUrl = !url;
    try {
      if (ownUrl) {
        url = URL.createObjectURL(await fetchVoicemailAudio(voicemail.id, { unheard: !voicemail.heard }));
        markHeard(voicemail.id);
      }
      const link = document.createElement('a');
      link.href = url;
      link.download = voicemailFileName(voicemail);
      document.body.appendChild(link);
      link.click();
      link.remove();
      if (ownUrl) setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      if (ownUrl && url) URL.revokeObjectURL(url);
      showToast(t('voicemailPage.downloadFailed', { reason: reasonText(t, e) }));
    } finally {
      setDownloadingId(null);
    }
  };

  const remove = async (voicemail) => {
    const { id } = voicemail;
    if (deletingId) return;
    setConfirmDeleteId(null);
    setDeletingId(id);
    try {
      await deleteVoicemail(id, { unheard: !voicemail.heard });
      showToast(t('voicemailPage.deleted'));
    } catch (e) {
      if (e?.status !== 404) {
        showToast(t('voicemailPage.deleteFailed', { reason: reasonText(t, e) }));
        return;
      }
    } finally {
      setDeletingId(null);
    }
    if (player?.id === id) {
      audioRequestRef.current += 1;
      setPlayer(null);
    }
    setItems((prev) => prev.filter((v) => v.id !== id));
  };

  const shownItems = useMemo(
    () =>
      items.filter((v) => {
        if (inbox && heardFilter === 'unheard' && v.heard) return false;
        if (inbox && heardFilter === 'heard' && !v.heard) return false;
        if (!inDateRange(v.createdAt, fromDate, toDate)) return false;
        return matchesSearch(search, [v.name, peerLabel(t, v)]);
      }),
    [items, search, heardFilter, inbox, fromDate, toDate, t]
  );
  const filtering = search.trim() !== '' || (inbox && heardFilter !== 'all') || Boolean(fromDate || toDate);

  const clearFilters = () => {
    setSearch('');
    setHeardFilter('all');
    setFromDate('');
    setToDate('');
  };

  const colSpan = 5;
  let emptyText = '';
  if (status === 'loading') emptyText = t('voicemailPage.loading');
  else if (status === 'error') emptyText = t('voicemailPage.loadError');
  else if (items.length === 0) emptyText = t(inbox ? 'voicemailPage.emptyInbox' : 'voicemailPage.empty');
  else if (shownItems.length === 0) emptyText = t('filter.noMatch');

  return (
    <MainLayout>
      <h1 className="visually-hidden">{t('voicemailPage.title')}</h1>
      <div className="voicemail-tabs" role="tablist" aria-label={t('voicemailPage.title')}>
        {TABS.map((item) => {
          const { Icon } = item;
          const selected = item.id === tab.id;
          const count = item.kind === VOICEMAIL_KINDS.INBOX ? unread : 0;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={selected}
              className={`voicemail-tab ${selected ? 'active' : ''}`}
              onClick={() => selectTab(item)}
            >
              <Icon size={16} aria-hidden="true" /> {t(item.label)}
              {count > 0 && (
                <span className="voicemail-tab-count" title={t('voicemailPage.unheard', { count })}>
                  {count > 99 ? '99+' : count}
                  <span className="visually-hidden">{` (${t('voicemailPage.unheard', { count })})`}</span>
                </span>
              )}
            </button>
          );
        })}
      </div>
      <p className="voicemail-hint">{t(inbox ? 'voicemailPage.hintInbox' : 'voicemailPage.hint')}</p>

      <div className="list-toolbar">
        <label className="list-search">
          <Search size={16} aria-hidden="true" />
          <input
            autoComplete="off"
            type="search"
            placeholder={t('common.search')}
            aria-label={t('common.search')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        {inbox && (
          <select
            className="list-select"
            value={heardFilter}
            onChange={(e) => setHeardFilter(e.target.value)}
            aria-label={t('voicemailPage.filterAll')}
          >
            <option value="all">{t('voicemailPage.filterAll')}</option>
            <option value="unheard">{t('voicemailPage.filterUnheard')}</option>
            <option value="heard">{t('voicemailPage.filterHeard')}</option>
          </select>
        )}
        <DateRangeFilter from={fromDate} to={toDate} onFromChange={setFromDate} onToChange={setToDate} />
        {filtering && status === 'ready' && (
          <span className="list-count" aria-live="polite">
            {t('filter.count', { shown: shownItems.length, total: items.length })}
          </span>
        )}
      </div>
      <div className="table-wrapper" role="tabpanel">
        <table className="data-table voicemail-table">
          <colgroup>
            <col style={{ width: '34%' }} />
            <col style={{ width: '28%' }} />
            <col style={{ width: '11%' }} />
            <col style={{ width: '11%' }} />
            <col style={{ width: '16%' }} />
          </colgroup>
          <thead>
            <tr>
              <th>{t('voicemailPage.name')}</th>
              <th>{t(inbox ? 'voicemailPage.caller' : 'voicemailPage.peer')}</th>
              <th className="col-num">{t('voicemailPage.duration')}</th>
              <th className="col-num">{t('voicemailPage.size')}</th>
              <th className="col-actions">
                <span className="visually-hidden">{t('voicemailPage.actions')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {emptyText && (
              <tr>
                <td colSpan={colSpan} className="empty-row">
                  {emptyText}
                  {status === 'error' && (
                    <>
                      {' '}
                      <button type="button" className="link-btn" onClick={load}>
                        {t('voicemail.retry')}
                      </button>
                    </>
                  )}
                  {status === 'ready' && items.length > 0 && (
                    <>
                      {' '}
                      <button type="button" className="link-btn" onClick={clearFilters}>
                        {t('calls.clearFilters')}
                      </button>
                    </>
                  )}
                </td>
              </tr>
            )}
            {status !== 'error' &&
              shownItems.map((v) => {
                const playing = player?.id === v.id;
                const peer = peerLabel(t, v);
                const unheard = !v.heard;
                const rowClass = [playing && 'voicemail-row-playing', unheard && 'voicemail-row-new']
                  .filter(Boolean)
                  .join(' ');
                return [
                  <tr key={v.id} className={rowClass || undefined}>
                    <td title={v.name}>
                      <span className="cell-person">
                        <span className={`cell-tile ${inbox ? 'blue' : 'purple'}`} aria-hidden="true">
                          {inbox ? <VoicemailIcon size={17} /> : <Mic size={17} />}
                        </span>
                        <span className="cell-person-text">
                          <span className="cell-person-name voicemail-name">
                            {unheard && <span className="voicemail-new-badge">{t('voicemailPage.new')}</span>}
                            {v.name}
                          </span>
                        </span>
                      </span>
                    </td>
                    <td title={peer}>{peer}</td>
                    <td className="col-num">{formatDuration(v.duration || 0)}</td>
                    <td className="col-num">{formatFileSize(v.size || 0)}</td>
                    <td className="col-actions">
                      <div className={`row-actions ${confirmDeleteId === v.id ? 'confirming' : ''}`}>
                        {confirmDeleteId === v.id ? (
                          <>
                            <button type="button" className="row-confirm-btn danger" onClick={() => remove(v)}>
                              {t('common.confirmDelete')}
                            </button>
                            <button type="button" className="row-confirm-btn" onClick={() => setConfirmDeleteId(null)}>
                              {t('common.cancel')}
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="row-icon-btn"
                              onClick={() => togglePlay(v)}
                              disabled={loadingAudioId === v.id}
                              aria-pressed={playing}
                              title={
                                loadingAudioId === v.id
                                  ? t('voicemailPage.loadingAudio')
                                  : playing
                                    ? t('voicemailPage.stop')
                                    : t('voicemailPage.play')
                              }
                              aria-label={`${playing ? t('voicemailPage.stop') : t('voicemailPage.play')}: ${v.name}`}
                            >
                              {loadingAudioId === v.id ? (
                                <LoaderCircle size={16} className="row-icon-spin" />
                              ) : playing ? (
                                <Square size={14} fill="currentColor" />
                              ) : (
                                <Play size={16} />
                              )}
                            </button>
                            <button
                              type="button"
                              className="row-icon-btn"
                              onClick={() => download(v)}
                              disabled={Boolean(downloadingId)}
                              title={t('voicemailPage.download')}
                              aria-label={`${t('voicemailPage.download')}: ${v.name}`}
                            >
                              <Download size={16} />
                            </button>
                            <button
                              type="button"
                              className="row-icon-btn danger"
                              onClick={() => setConfirmDeleteId(v.id)}
                              disabled={deletingId === v.id}
                              title={t('common.delete')}
                              aria-label={`${t('common.delete')}: ${v.name}`}
                            >
                              <Trash2 size={16} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>,
                  playing && (
                    <tr key={`${v.id}-player`} className="voicemail-player-row">
                      <td colSpan={colSpan}>
                        <VoicemailPlayer
                          src={player.url}
                          fallbackDuration={v.duration || 0}
                          label={`${t('voicemailPage.nowPlaying')}: ${v.name}`}
                          t={t}
                        />
                      </td>
                    </tr>
                  ),
                ];
              })}
          </tbody>
        </table>
      </div>

      <Toast message={toast} />
    </MainLayout>
  );
}

export default VoicemailPage;
