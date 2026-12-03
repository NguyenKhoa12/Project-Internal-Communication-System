import { Router } from 'express';
import { pool, withTransaction } from '../config/db.js';
import { requireAdmin, requireAuth, requirePermission } from '../middleware/auth.js';
import { getRolePermissionMap, replaceRolePermissions, roleExists } from '../services/permissions.js';
import { DEFAULT_ROLE_PERMISSIONS } from '../config/defaults.js';
import { audit } from '../services/audit.js';

const router = Router();

router.use(requireAuth, requirePermission('accounts.manage'));

router.get('/permissions', async (req, res, next) => {
  try {
    res.json({ data: await getRolePermissionMap() });
  } catch (e) {
    next(e);
  }
});

router.put('/permissions', requireAdmin, async (req, res, next) => {
  try {
    const map = req.body?.permissions;
    if (!map || typeof map !== 'object') return res.status(400).json({ error: 'invalid_permissions' });
    await withTransaction((conn) => replaceRolePermissions(conn, map));
    const data = await getRolePermissionMap();
    audit(req, 'role_permissions_changed', { detail: data });
    return res.json({ data });
  } catch (e) {
    return next(e);
  }
});

router.post('/permissions/reset', requireAdmin, async (req, res, next) => {
  try {
    await withTransaction((conn) => replaceRolePermissions(conn, DEFAULT_ROLE_PERMISSIONS));
    audit(req, 'role_permissions_reset');
    res.json({ data: await getRolePermissionMap() });
  } catch (e) {
    next(e);
  }
});

const DESCRIPTION_MAX = 500;

// Mô tả vai trò do quản trị viên viết
router.get('/descriptions', async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT id, description FROM roles WHERE description IS NOT NULL');
    res.json({ data: Object.fromEntries(rows.map((r) => [r.id, r.description])) });
  } catch (e) {
    next(e);
  }
});

// Sửa mô tả một vai trò
router.put('/:id/description', requireAdmin, async (req, res, next) => {
  try {
    const id = String(req.params.id);
    if (!(await roleExists(id))) return res.status(404).json({ error: 'not_found' });
    const raw = req.body?.description;
    if (raw !== null && raw !== undefined && typeof raw !== 'string') {
      return res.status(400).json({ error: 'invalid_description' });
    }
    const description = String(raw ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (description.length > DESCRIPTION_MAX) return res.status(400).json({ error: 'description_too_long' });
    await pool.query('UPDATE roles SET description = ? WHERE id = ?', [description || null, id]);
    audit(req, 'role_description_changed', { target: id, detail: { description: description || null } });
    return res.json({ data: { id, description: description || null } });
  } catch (e) {
    return next(e);
  }
});

export default router;
