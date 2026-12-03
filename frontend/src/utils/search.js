// Tìm kiếm không phân biệt dấu và hoa thường
export function foldText(text) {
  return String(text ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

// Khớp mọi từ khóa tìm kiếm
export function matchesSearch(query, fields) {
  const words = foldText(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = fields.map(foldText).join(' ');
  return words.every((word) => haystack.includes(word));
}
