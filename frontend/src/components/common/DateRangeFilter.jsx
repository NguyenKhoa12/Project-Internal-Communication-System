import { usePreferences } from '@/context/preferences';

// Lọc theo khoảng ngày
export default function DateRangeFilter({ from, to, onFromChange, onToChange }) {
  const { t } = usePreferences();
  return (
    <div className="date-range" role="group" aria-label={t('filter.dateRange')}>
      <label className="date-range-field">
        <span>{t('filter.fromDate')}</span>
        <input type="date" value={from} max={to || undefined} onChange={(e) => onFromChange(e.target.value)} />
      </label>
      <label className="date-range-field">
        <span>{t('filter.toDate')}</span>
        <input type="date" value={to} min={from || undefined} onChange={(e) => onToChange(e.target.value)} />
      </label>
    </div>
  );
}
