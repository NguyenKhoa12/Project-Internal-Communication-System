// Ngày dạng YYYY-MM-DD
export function localDateKey(value) {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Thời điểm có nằm trong khoảng ngày đã chọn không
export function inDateRange(value, from, to) {
  if (!from && !to) return true;
  const day = localDateKey(value);
  return Boolean(day) && (!from || day >= from) && (!to || day <= to);
}
