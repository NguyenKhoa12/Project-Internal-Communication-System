import { pool } from '../config/db.js';

const RENAMES = [
  { id: 'admin', from: 'Quản trị hệ thống', to: 'Quản lý và vận hành hệ thống' },
  { id: 'reception', from: 'Tổng đài viên', to: 'Tổng đài' },
];

// Đổi tên phòng ban mặc định cũ
export async function ensureDepartmentNames(db = pool) {
  let renamed = 0;
  for (const { id, from, to } of RENAMES) {
    try {
      const [result] = await db.query('UPDATE departments SET name = ? WHERE id = ? AND name = ?', [to, id, from]);
      renamed += result.affectedRows || 0;
    } catch (e) {
      if (e?.code !== 'ER_DUP_ENTRY') throw e;
    }
  }
  return renamed;
}
