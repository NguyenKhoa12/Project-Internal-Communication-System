import { t } from '@/i18n';
import { positionsForDepartment } from '@/services/positionService';
import { getPositionLabel } from '@/utils/labels';

// Ô chọn chức vụ
export default function PositionSelect({ value, onChange, department, taken = {}, disabled = false }) {
  const options = positionsForDepartment(department);
  const current = value && !options.includes(value);
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled || options.length === 0}>
      {options.length === 0 && <option value="">{t('position.chooseDepartmentFirst')}</option>}
      {current && <option value={value}>{t('position.notInDepartment', { name: getPositionLabel(value) })}</option>}
      {options.map((p) => (
        <option key={p} value={p} disabled={taken[p] !== undefined && p !== value}>
          {getPositionLabel(p)}
        </option>
      ))}
    </select>
  );
}
