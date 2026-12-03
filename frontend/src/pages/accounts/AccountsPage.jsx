import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LockOpen,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Search,
  ShieldCheck,
  ChevronDown,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import MainLayout from '@/components/layout/MainLayout';
import Avatar from '@/components/common/Avatar';
import Toast from '@/components/common/Toast';
import { useToast } from '@/hooks/useToast';
import { copyText } from '@/utils/clipboard';
import { getCurrentUser } from '@/utils/currentUser';
import { formatClock, timeAgo } from '@/utils/format';
import { loadStaff, STAFF_UPDATED_EVENT } from '@/services/staffService';
import { hasPermission } from '@/services/authService';
import { DEPARTMENT_GROUPS, getDepartmentById } from '@/services/departmentService';
import { usePreferences } from '@/context/preferences';
import { usePresence } from '@/hooks/usePresence';
import {
  ACCOUNTS_UPDATED_EVENT,
  PERMISSIONS,
  PERMISSION_GROUPS,
  ROLES,
  applyRoleBound,
  createAccount,
  deleteAccount,
  generatePassword,
  getEffectivePermissions,
  getRole,
  isRoleBoundPermission,
  isUsernameTaken,
  loadAccounts,
  loadRoleDescriptions,
  loadRolePermissions,
  previewSipExtension,
  resetPassword,
  resetRolePermissions,
  roleHasBoundPermission,
  saveRoleDescription,
  saveRolePermissions,
  updateAccount,
} from '@/services/accountService';
import {
  getDepartmentGroupLabel,
  getDepartmentName,
  getPermissionGroupLabel,
  getPermissionLabel,
  getPositionLabel,
  getRoleDescription,
  getRoleName,
} from '@/utils/labels';
import { COMMON_POSITION, roleForPosition, rolesForDepartment } from '@/services/positionService';
import PermissionMatrix from './PermissionMatrix';
import './AccountsPage.css';

const ROLES_OPEN_KEY = 'acc.rolesOpen';
const ROLE_DESC_MAX = 500;

const emptyForm = {
  staffId: '',
  username: '',
  password: '',
  confirm: '',
  role: 'lecturer',
  permissionMode: 'role',
  permissions: [],
  status: 'active',
};

const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{3,32}$/;

const API_ERRORS = {
  username_taken: 'acc.errorUsernameTaken',
  staff_taken: 'acc.errorStaffTaken',
  invalid_username: 'acc.errorUsername',
  reserved_username: 'acc.errorUsernameReserved',
  username_is_extension: 'acc.errorUsernameIsExtension',
  password_short: 'acc.errorPasswordShort',
  password_long: 'acc.errorPasswordLong',
  password_composition: 'acc.errorPasswordComposition',
  password_username: 'acc.errorPasswordUsername',
  password_weak: 'acc.errorPasswordWeak',
  invalid_staff: 'acc.errorStaff',
  role_not_in_department: 'acc.errorRoleDepartment',
  invalid_role: 'acc.errorRoleMissing',
  cannot_change_self: 'acc.errorSelf',
  cannot_reset_self: 'acc.cannotResetSelf',
  forbidden: 'acc.errorForbidden',
  permission_exceeds: 'acc.errorPermissionExceeds',
  account_exceeds: 'acc.errorAccountExceeds',
  department_no_code: 'acc.errorDepartmentNoCode',
  sip_range_full: 'acc.errorSipRangeFull',
  network: 'acc.errorNetwork',
};

const ROW_MENU_WIDTH = 248;
const ROW_MENU_HEIGHT = 250;

// Thông báo lỗi từ API
function apiErrorText(t, e) {
  if (e?.code === 'freepbx_error') return t('acc.errorFreepbx', { message: e.data?.message || '' });
  return t(API_ERRORS[e?.code] || 'acc.saveError');
}

// Thông báo sau khi tạo tài khoản
function createdText(t, username, { sipExtension, freepbx, applied }) {
  if (!sipExtension) return t('acc.createdToast', { username });
  if (freepbx === 'created')
    return t(applied ? 'acc.createdPbxToast' : 'acc.createdPbxNoApplyToast', { username, sip: sipExtension });
  return t('acc.createdSipToast', { username, sip: sipExtension });
}

// Thông báo khi khóa / xóa tài khoản
function sipRevokeText(t, sip) {
  if (!sip) return '';
  if (sip.state === 'rotated') return sip.applied ? '' : t('acc.sipRevokedNoApply', { sip: sip.extension });
  if (sip.state === 'department') return t('acc.sipRevokeDepartment', { sip: sip.extension });
  if (sip.state === 'missing') return t('acc.sipRevokeMissing', { sip: sip.extension });
  if (sip.state === 'kept') return t('acc.sipKept', { sip: sip.extension });
  if (sip.state === 'not_found') return t('acc.sipNotFound', { sip: sip.extension });
  return t('acc.sipRevokeFailed', { sip: sip.extension });
}

// Mô tả vai trò thu gọn
function ClampedText({ text }) {
  const { t } = usePreferences();
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const [overflow, setOverflow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => setOverflow(el.scrollHeight > el.clientHeight + 1));
    observer.observe(el);
    return () => observer.disconnect();
  }, [text]);
  return (
    <div className="acc-role-desc-text">
      <p ref={ref} className={open ? 'open' : ''}>
        {text}
      </p>
      {(overflow || open) && (
        <button type="button" className="acc-role-more" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          {t(open ? 'acc.roleDescLess' : 'acc.roleDescMore')}
        </button>
      )}
    </div>
  );
}

function departmentGroupOf(person) {
  return getDepartmentById(person.department)?.group;
}

function AccountsPage() {
  const navigate = useNavigate();
  const { t } = usePreferences();
  const online = usePresence();
  const [user] = useState(getCurrentUser);
  const [staff, setStaff] = useState(loadStaff);
  const [accounts, setAccounts] = useState([]);
  const [accountsLoaded, setAccountsLoaded] = useState(false);
  const [rolePerms, setRolePerms] = useState({});
  const [roleDescs, setRoleDescs] = useState({});
  const [descEdit, setDescEdit] = useState(null);
  const [rolesOpen, setRolesOpen] = useState(() => localStorage.getItem(ROLES_OPEN_KEY) !== '0');
  const [draftPerms, setDraftPerms] = useState({});
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState('accounts');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [modal, setModal] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState('');
  const [sipPreview, setSipPreview] = useState({ key: '', value: '', note: '', error: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [tempPassword, setTempPassword] = useState('');
  const [resetMode, setResetMode] = useState('random');
  const [manualPassword, setManualPassword] = useState({ password: '', confirm: '' });
  const [showManualPassword, setShowManualPassword] = useState(false);
  const [resetError, setResetError] = useState('');
  const [forceChange, setForceChange] = useState(true);
  const [copied, setCopied] = useState(false);
  const [rowMenu, setRowMenu] = useState(null);
  const rowMenuRef = useRef(null);
  const rowMenuTriggerRef = useRef(null);
  const [toast, showToast] = useToast();
  const canManage = hasPermission('accounts.manage');

  useEffect(() => {
    if (!canManage) navigate('/home');
  }, [canManage, navigate]);

  // Tải tài khoản và phân quyền
  const refreshAccounts = useCallback(async () => {
    try {
      const [list, perms, descs] = await Promise.all([loadAccounts(), loadRolePermissions(), loadRoleDescriptions()]);
      setAccounts(list);
      setAccountsLoaded(true);
      setRolePerms(perms);
      setRoleDescs(descs);
      setLoadFailed(false);
      return perms;
    } catch {
      setLoadFailed(true);
      return null;
    }
  }, []);

  useEffect(() => {
    if (!canManage) return undefined;
    refreshAccounts().then((perms) => perms && setDraftPerms(perms));
    const refreshStaff = () => setStaff(loadStaff());
    window.addEventListener(STAFF_UPDATED_EVENT, refreshStaff);
    window.addEventListener(ACCOUNTS_UPDATED_EVENT, refreshAccounts);
    window.addEventListener('storage', refreshStaff);
    return () => {
      window.removeEventListener(STAFF_UPDATED_EVENT, refreshStaff);
      window.removeEventListener(ACCOUNTS_UPDATED_EVENT, refreshAccounts);
      window.removeEventListener('storage', refreshStaff);
    };
  }, [canManage, refreshAccounts]);

  const staffById = useMemo(() => new Map(staff.map((p) => [p.id, p])), [staff]);

  // Vai trò mặc định khi tạo tài khoản
  const defaultRoleFor = (person) => {
    const role = roleForPosition(person.position);
    return rolesForDepartment(getDepartmentById(person.department)).includes(role) ? role : COMMON_POSITION;
  };

  const formPerson = modal ? staffById.get(Number(form.staffId)) || null : null;
  const roleAllowed = new Set(
    formPerson ? rolesForDepartment(getDepartmentById(formPerson.department)) : ROLES.map((r) => r.id)
  );
  const roleOptions = ROLES.map((r) => r.id).filter(
    (id) => (roleAllowed.has(id) || id === form.role) && (id !== 'admin' || user.isAdmin || form.role === 'admin')
  );

  const staffWithoutAccount = useMemo(() => {
    if (!accountsLoaded) return [];
    const hasAccount = new Set(accounts.map((a) => a.staffId));
    return staff.filter((p) => !hasAccount.has(p.id));
  }, [staff, accounts, accountsLoaded]);

  const rows = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    const roleOrder = (id) => ROLES.findIndex((r) => r.id === id);
    return accounts
      .map((account) => ({ account, person: staffById.get(account.staffId) || null }))
      .filter(({ account, person }) => {
        if (roleFilter !== 'all' && account.role !== roleFilter) return false;
        if (statusFilter === 'online' && !online.has(account.uid || account.username)) return false;
        if (statusFilter === 'locked' && account.status !== 'locked') return false;
        if (!keyword) return true;
        const text = `${person?.name || ''} ${account.username} ${person ? getDepartmentName(person.department) : ''}`;
        return text.toLowerCase().includes(keyword);
      })
      .sort(
        (x, y) =>
          roleOrder(x.account.role) - roleOrder(y.account.role) ||
          (x.person?.name || '').localeCompare(y.person?.name || '', 'vi')
      );
  }, [accounts, staffById, search, roleFilter, statusFilter, online]);

  const countByRole = useMemo(() => {
    const counts = {};
    accounts.forEach((a) => {
      counts[a.role] = (counts[a.role] || 0) + 1;
    });
    return counts;
  }, [accounts]);

  const creating = modal?.type === 'create';
  const previewKey = creating && form.staffId ? `${form.staffId}|${form.role}` : '';
  useEffect(() => {
    if (!previewKey) return undefined;
    const [staffId, role] = previewKey.split('|');
    let cancelled = false;
    previewSipExtension(Number(staffId), role)
      .then(({ sipExtension: value, freepbx }) => {
        if (cancelled) return;
        const note = freepbx === 'create' ? 'acc.sipPbxCreate' : 'acc.sipAuto';
        setSipPreview({ key: previewKey, value, note, error: '' });
      })
      .catch((e) => {
        if (!cancelled) setSipPreview({ key: previewKey, value: '', note: '', error: apiErrorText(t, e) });
      });
    return () => {
      cancelled = true;
    };
  }, [previewKey, t]);
  const sip = sipPreview.key === previewKey ? sipPreview : { value: '', note: '', error: '' };

  useEffect(() => {
    if (!rowMenu) return undefined;
    const menu = rowMenuRef.current;
    const items = () => [...(menu?.querySelectorAll('[role="menuitem"]:not(:disabled)') || [])];
    if (rowMenu.keyboard) items()[0]?.focus();
    const close = () => setRowMenu(null);
    const onDown = (e) => {
      if (menu?.contains(e.target) || rowMenuTriggerRef.current?.contains(e.target)) return;
      close();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        close();
        rowMenuTriggerRef.current?.focus();
      } else if (e.key === 'Tab') {
        close();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const list = items();
        if (!list.length) return;
        e.preventDefault();
        const i = list.indexOf(document.activeElement);
        const step = e.key === 'ArrowDown' ? 1 : -1;
        list[(i + step + list.length) % list.length].focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    document.addEventListener('scroll', close, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', close);
      document.removeEventListener('scroll', close, true);
    };
  }, [rowMenu]);

  useLayoutEffect(() => {
    const menu = rowMenuRef.current;
    const trigger = rowMenuTriggerRef.current;
    if (!rowMenu || rowMenu.up || !menu || !trigger) return;
    const height = menu.offsetHeight;
    if (rowMenu.top + height <= window.innerHeight - 8) return;
    const triggerTop = trigger.getBoundingClientRect().top;
    const fitsAbove = triggerTop - 6 - height >= 8;
    setRowMenu({
      ...rowMenu,
      up: true,
      top: fitsAbove ? undefined : 8,
      bottom: fitsAbove ? window.innerHeight - triggerTop + 6 : undefined,
    });
  }, [rowMenu]);

  if (!canManage) return null;

  const onlineCount = accounts.filter((a) => online.has(a.uid || a.username)).length;
  const lockedCount = accounts.filter((a) => a.status !== 'active').length;

  // Tài khoản đang đăng nhập
  const isSelf = (account) =>
    account.username === user.extension || (user.staffId !== null && account.staffId === user.staffId);
  const editingSelf = modal?.type === 'edit' && isSelf(modal.account);
  const selfLocked = editingSelf && !user.isAdmin;

  const closeModal = () => setModal(null);

  // Mở menu thao tác của dòng
  const toggleRowMenu = (e, account) => {
    if (rowMenu?.id === account.id) {
      setRowMenu(null);
      return;
    }
    rowMenuTriggerRef.current = e.currentTarget;
    const rect = e.currentTarget.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.right - ROW_MENU_WIDTH, window.innerWidth - ROW_MENU_WIDTH - 8));
    const up = rect.bottom + ROW_MENU_HEIGHT + 8 > window.innerHeight;
    setRowMenu({
      id: account.id,
      left,
      ...(up ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }),
      up,
      keyboard: e.detail === 0,
    });
  };

  // Mô tả của vai trò
  const roleDesc = (roleId) => roleDescs[roleId] || getRoleDescription(roleId);

  const toggleRolesOpen = () => {
    setRolesOpen((open) => {
      localStorage.setItem(ROLES_OPEN_KEY, open ? '0' : '1');
      return !open;
    });
  };

  // Lưu mô tả vai trò đang sửa
  const saveDescEdit = async () => {
    if (!descEdit) return;
    const { roleId, text } = descEdit;
    if (text.trim().length > ROLE_DESC_MAX) {
      showToast(t('acc.roleDescTooLong', { max: ROLE_DESC_MAX }));
      return;
    }
    const ok = await run(async () => {
      const saved = await saveRoleDescription(roleId, text.trim());
      setRoleDescs((prev) => {
        const next = { ...prev };
        if (saved) next[roleId] = saved;
        else delete next[roleId];
        return next;
      });
    });
    if (ok) {
      setDescEdit(null);
      showToast(t('acc.roleDescSaved', { role: getRoleName(roleId) }));
    }
  };

  // Chọn một thao tác trong menu
  const menuAction = (action) => () => {
    setRowMenu(null);
    action();
  };

  // Thông báo lỗi từ API
  const errorText = (e) => apiErrorText(t, e);

  // Chạy thao tác lưu
  const run = async (work) => {
    if (saving) return false;
    setSaving(true);
    try {
      await work();
      return true;
    } catch (e) {
      showToast(errorText(e));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const openCreate = (person = null) => {
    const role = person ? defaultRoleFor(person) : emptyForm.role;
    setForm({
      ...emptyForm,
      staffId: person ? String(person.id) : '',
      role,
      permissions: rolePerms[role] || [],
    });
    setFormError('');
    setShowPassword(false);
    setModal({ type: 'create' });
  };

  const openEdit = (account) => {
    setForm({
      ...emptyForm,
      staffId: String(account.staffId),
      username: account.username,
      role: account.role,
      permissionMode: account.customPermissions ? 'custom' : 'role',
      permissions: getEffectivePermissions(account, rolePerms),
      status: account.status,
    });
    setFormError('');
    setModal({ type: 'edit', account });
  };

  const openReset = (account) => {
    setTempPassword(generatePassword());
    setResetMode('random');
    setManualPassword({ password: '', confirm: '' });
    setShowManualPassword(false);
    setResetError('');
    setForceChange(true);
    setCopied(false);
    setModal({ type: 'reset', account });
  };

  // Chọn nhân viên khi tạo tài khoản
  const handleStaffChange = (staffId) => {
    const person = staffById.get(Number(staffId));
    setForm((f) => {
      if (!person) return { ...f, staffId };
      const role = defaultRoleFor(person);
      return {
        ...f,
        staffId,
        role,
        permissions: f.permissionMode === 'role' ? rolePerms[role] || [] : applyRoleBound(role, f.permissions),
      };
    });
  };

  const handleRoleChange = (role) => {
    setForm((f) => ({
      ...f,
      role,
      permissions: f.permissionMode === 'role' ? rolePerms[role] || [] : applyRoleBound(role, f.permissions),
    }));
  };

  const changePermissionMode = (mode) => {
    setForm((f) => ({
      ...f,
      permissionMode: mode,
      permissions: mode === 'role' ? rolePerms[f.role] || [] : f.permissions,
    }));
  };

  const toggleFormPermission = (permId) => {
    setForm((f) => ({
      ...f,
      permissions: f.permissions.includes(permId)
        ? f.permissions.filter((p) => p !== permId)
        : [...f.permissions, permId],
    }));
  };

  const fillRandomPassword = () => {
    const pw = generatePassword();
    setForm((f) => ({ ...f, password: pw, confirm: pw }));
    setShowPassword(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (saving) return;
    const isCreate = modal.type === 'create';
    const username = form.username.trim();

    let error = '';
    if (isCreate && !form.staffId) error = t('acc.errorStaff');
    else if (!USERNAME_PATTERN.test(username)) {
      error = t('acc.errorUsername');
    } else if (isUsernameTaken(accounts, username, modal.account?.id ?? null)) error = t('acc.errorUsernameTaken');
    else if (isCreate && form.password.length < 8) error = t('acc.errorPasswordShort');
    else if (isCreate && form.password !== form.confirm) error = t('acc.errorPasswordMismatch');
    else if (form.role !== 'admin' && form.permissionMode === 'custom' && form.permissions.length === 0) {
      error = t('acc.errorPermissions');
    } else if (
      (isCreate || form.role !== modal.account?.role) &&
      formPerson &&
      !rolesForDepartment(getDepartmentById(formPerson.department)).includes(form.role)
    ) {
      error = t('acc.errorRoleDepartment');
    }
    if (error) {
      setFormError(error);
      return;
    }

    const customPermissions = form.role === 'admin' || form.permissionMode === 'role' ? null : form.permissions;
    setSaving(true);
    try {
      if (isCreate) {
        const created = await createAccount({
          staffId: Number(form.staffId),
          username,
          password: form.password,
          role: form.role,
          customPermissions,
          status: form.status,
        });
        showToast(createdText(t, username, created));
      } else {
        const updated = await updateAccount(modal.account.id, {
          username,
          role: form.role,
          ...(!selfLocked && { customPermissions }),
          status: form.status,
        });
        showToast(sipRevokeText(t, updated?.sip) || t('acc.updatedToast', { username }));
      }
      closeModal();
    } catch (err) {
      setFormError(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleLock = async (account) => {
    const willLock = account.status === 'active';
    let result = null;
    const ok = await run(async () => {
      result = await updateAccount(account.id, { status: willLock ? 'locked' : 'active' });
    });
    if (ok) {
      showToast(
        sipRevokeText(t, result?.sip) ||
          t(willLock ? 'acc.lockedToast' : 'acc.unlockedToast', { username: account.username })
      );
    }
  };

  const confirmReset = async () => {
    const { account } = modal;
    const manual = resetMode === 'manual';
    const password = manual ? manualPassword.password : tempPassword;
    if (manual && password.length < 8) {
      setResetError(t('acc.errorPasswordShort'));
      return;
    }
    if (manual && password !== manualPassword.confirm) {
      setResetError(t('acc.errorPasswordMismatch'));
      return;
    }
    setResetError('');
    const ok = await run(() => resetPassword(account.id, password, forceChange));
    if (!ok) return;
    showToast(t('acc.resetToast', { username: account.username }));
    closeModal();
  };

  const confirmDelete = async () => {
    if (saving) return;
    const { account } = modal;
    setSaving(true);
    try {
      const { sip } = (await deleteAccount(account.id)) || {};
      const params = { username: account.username, sip: sip?.extension };
      if (sip?.state === 'deleted')
        showToast(t(sip.applied ? 'acc.deletedPbxToast' : 'acc.deletedPbxNoApplyToast', params));
      else showToast(sipRevokeText(t, sip) || t('acc.deletedToast', params));
      closeModal();
    } catch (e) {
      showToast(e?.code === 'freepbx_error' ? t('acc.errorFreepbxDelete') : errorText(e));
    } finally {
      setSaving(false);
    }
  };

  const copyTempPassword = async () => {
    const ok = await copyText(tempPassword);
    if (ok) {
      setCopied(true);
    } else {
      showToast(t('common.copyFailed'));
    }
  };

  const savePermissions = async () => {
    const ok = await run(async () => {
      const saved = await saveRolePermissions(draftPerms);
      setRolePerms(saved);
      setDraftPerms(saved);
    });
    if (ok) showToast(t('acc.permsSavedToast'));
  };

  const restoreDefaults = async () => {
    const ok = await run(async () => {
      const defaults = await resetRolePermissions();
      setRolePerms(defaults);
      setDraftPerms(defaults);
    });
    if (ok) showToast(t('acc.permsResetToast'));
  };

  const modalPerson = modal?.account ? staffById.get(modal.account.staffId) : null;
  const candidateGroups = DEPARTMENT_GROUPS.map((g) => ({
    group: g,
    people: staffWithoutAccount.filter((p) => departmentGroupOf(p) === g.id),
  })).filter(({ people }) => people.length > 0);

  return (
    <MainLayout>
      <h1 className="visually-hidden">{t('acc.title')}</h1>
      <div className="acc-tabs">
        <button className={`acc-tab ${tab === 'accounts' ? 'active' : ''}`} onClick={() => setTab('accounts')}>
          <Users size={16} /> {t('acc.tabAccounts')}
        </button>
        <button className={`acc-tab ${tab === 'roles' ? 'active' : ''}`} onClick={() => setTab('roles')}>
          <ShieldCheck size={16} /> {t('acc.tabRoles')}
        </button>
      </div>

      {loadFailed && <p className="acc-error">{t('acc.loadError')}</p>}

      {tab === 'accounts' && (
        <>
          <div className="acc-stats">
            <div className="acc-stat">
              <span className="acc-stat-label">{t('acc.statTotal')}</span>
              <span className="acc-stat-value">{accounts.length}</span>
            </div>
            <div className="acc-stat">
              <span className="acc-stat-label dot green">{t('acc.statActive')}</span>
              <span className="acc-stat-value">{onlineCount}</span>
            </div>
            <div className="acc-stat">
              <span className="acc-stat-label dot red">{t('acc.statLocked')}</span>
              <span className="acc-stat-value">{lockedCount}</span>
            </div>
            <div className="acc-stat">
              <span className="acc-stat-label dot orange">{t('acc.statNoAccount')}</span>
              <span className="acc-stat-value">{staffWithoutAccount.length}</span>
            </div>
          </div>

          <div className="acc-toolbar">
            <label className="acc-search">
              <Search size={16} />
              <input
                autoComplete="off"
                placeholder={t('common.search')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <select className="acc-select" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              <option value="all">{t('acc.allRoles')}</option>
              {ROLES.map((r) => (
                <option key={r.id} value={r.id}>
                  {getRoleName(r.id)}
                </option>
              ))}
            </select>
            <select className="acc-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="all">{t('acc.allStatuses')}</option>
              <option value="online">{t('acc.statActive')}</option>
              <option value="locked">{t('acc.statLocked')}</option>
            </select>
            <button className="primary-btn acc-btn-icon" onClick={() => openCreate()}>
              <UserPlus size={16} /> {t('acc.create')}
            </button>
          </div>

          <div className="table-wrapper">
            <table className="data-table acc-table">
              <colgroup>
                <col style={{ width: '22.5%' }} />
                <col style={{ width: '12.2%' }} />
                <col style={{ width: '13.8%' }} />
                <col style={{ width: '14.9%' }} />
                <col style={{ width: '15.4%' }} />
                <col style={{ width: '13.1%' }} />
                <col style={{ width: '8.1%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th>{t('acc.colStaff')}</th>
                  <th>{t('acc.colUsername')}</th>
                  <th>{t('acc.colDepartment')}</th>
                  <th>{t('acc.colRole')}</th>
                  <th>{t('acc.colStatus')}</th>
                  <th>{t('acc.colLastLogin')}</th>
                  <th className="col-actions">{t('acc.colActions')}</th>
                </tr>
              </thead>
              <tbody>
                {accountsLoaded && rows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="empty-row">
                      {t('acc.empty')}
                    </td>
                  </tr>
                )}
                {rows.map(({ account, person }) => {
                  const role = getRole(account.role);
                  const self = isSelf(account);
                  const protectedAdmin = account.role === 'admin' && !user.isAdmin;
                  const custom = account.role !== 'admin' && !!account.customPermissions;
                  const active = account.status === 'active';
                  const isOnline = online.has(account.uid || account.username);
                  const loginLocked = active && !!account.loginLockedUntil;
                  let statusLabel = t('presence.offline');
                  let statusClass = 'inactive';
                  if (loginLocked) {
                    statusLabel = t('acc.loginLocked');
                    statusClass = 'pending';
                  } else if (isOnline) {
                    statusLabel = t('presence.online');
                    statusClass = 'active';
                  } else if (!active) statusLabel = t('acc.statLocked');
                  return (
                    <tr key={account.id} className={active ? '' : 'acc-row-locked'}>
                      <td>
                        <div className="acc-person">
                          <Avatar
                            name={person?.name || account.username}
                            extension={account.uid || account.username}
                            size={34}
                            online={isOnline}
                          />
                          <div className="acc-person-info">
                            <span className="acc-person-name">
                              <span className="acc-ellipsis">{person?.name || t('acc.deletedStaff')}</span>
                              {self && <span className="acc-you">{t('common.you')}</span>}
                            </span>
                            <span className="acc-person-sub">{getPositionLabel(person?.position) || '—'}</span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="acc-username">{account.username}</span>
                      </td>
                      <td title={person ? getDepartmentName(person.department) : undefined}>
                        {person ? getDepartmentName(person.department) : '—'}
                      </td>
                      <td>
                        <span className={`acc-role-badge role-${role.id}`} title={getRoleName(role.id)}>
                          {getRoleName(role.id)}
                        </span>
                        {custom && (
                          <span className="acc-custom" title={t('acc.customHint')}>
                            {t('acc.custom')}
                          </span>
                        )}
                      </td>
                      <td className="acc-status-cell">
                        <span
                          className={`status-badge ${statusClass}`}
                          title={loginLocked ? t('acc.loginLockedHint') : undefined}
                        >
                          {statusLabel}
                        </span>
                        {loginLocked && (
                          <span className="acc-lock-until">
                            {t('acc.loginLockedUntil', { time: formatClock(account.loginLockedUntil) })}
                          </span>
                        )}
                      </td>
                      <td className="acc-muted">
                        {isOnline
                          ? t('presence.online')
                          : account.lastLogin
                            ? timeAgo(account.lastLogin)
                            : t('acc.neverLoggedIn')}
                      </td>
                      <td className="col-actions">
                        <div className={`acc-actions ${rowMenu?.id === account.id ? 'menu-open' : ''}`}>
                          {protectedAdmin && (
                            <span className="acc-muted" title={t('acc.errorForbidden')}>
                              —
                            </span>
                          )}
                          {!protectedAdmin && (
                            <button
                              type="button"
                              className={`acc-icon-btn acc-menu-trigger ${rowMenu?.id === account.id ? 'open' : ''}`}
                              onClick={(e) => toggleRowMenu(e, account)}
                              title={t('acc.colActions')}
                              aria-label={`${t('acc.colActions')}: ${account.username}`}
                              aria-haspopup="menu"
                              aria-expanded={rowMenu?.id === account.id}
                            >
                              <MoreHorizontal size={18} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {(() => {
            const row = rowMenu && rows.find((r) => r.account.id === rowMenu.id);
            if (!row) return null;
            const { account } = row;
            const self = isSelf(account);
            const active = account.status === 'active';
            return (
              <div
                ref={rowMenuRef}
                className={`acc-row-menu ${rowMenu.up ? 'up' : ''}`}
                style={{ top: rowMenu.top, bottom: rowMenu.bottom, left: rowMenu.left, width: ROW_MENU_WIDTH }}
                role="menu"
                aria-label={`${t('acc.colActions')}: ${account.username}`}
              >
                <div className="acc-row-menu-head">
                  <span className="acc-row-menu-name">{row.person?.name || account.username}</span>
                  <span className="acc-row-menu-sub">{account.username}</span>
                </div>
                <button type="button" role="menuitem" onClick={menuAction(() => openEdit(account))}>
                  <Pencil size={16} />
                  <span className="acc-row-menu-text">{t('acc.editAction')}</span>
                </button>
                <button type="button" role="menuitem" disabled={self} onClick={menuAction(() => openReset(account))}>
                  <KeyRound size={16} />
                  <span className="acc-row-menu-text">
                    {t('acc.resetAction')}
                    {self && <small>{t('acc.cannotResetSelf')}</small>}
                  </span>
                </button>
                <button type="button" role="menuitem" disabled={self} onClick={menuAction(() => toggleLock(account))}>
                  {active ? <Lock size={16} /> : <LockOpen size={16} />}
                  <span className="acc-row-menu-text">
                    {active ? t('acc.lockAction') : t('acc.unlockAction')}
                    {self && <small>{t('acc.cannotLockSelf')}</small>}
                  </span>
                </button>
                <div className="acc-row-menu-sep" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className="danger"
                  disabled={self}
                  onClick={menuAction(() => setModal({ type: 'delete', account }))}
                >
                  <Trash2 size={16} />
                  <span className="acc-row-menu-text">
                    {t('acc.deleteAction')}
                    {self && <small>{t('acc.cannotDeleteSelf')}</small>}
                  </span>
                </button>
              </div>
            );
          })()}

          {staffWithoutAccount.length > 0 && (
            <div className="acc-pending">
              <h3>{t('acc.pendingTitle', { count: staffWithoutAccount.length })}</h3>
              <p>{t('acc.pendingHint')}</p>
              <div className="acc-pending-list">
                {staffWithoutAccount.map((p) => (
                  <button key={p.id} className="acc-pending-item" onClick={() => openCreate(p)}>
                    <Avatar name={p.name} extension={p.extension} size={32} />
                    <span className="acc-person-info">
                      <span className="acc-person-name">
                        <span className="acc-ellipsis">{p.name}</span>
                      </span>
                      <span className="acc-person-sub">
                        {[getDepartmentName(p.department), p.extension].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                    <UserPlus size={16} className="acc-pending-icon" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {tab === 'roles' && (
        <>
          <div className="acc-section-head">
            <button
              type="button"
              className="acc-section-toggle"
              onClick={toggleRolesOpen}
              aria-expanded={rolesOpen}
              aria-controls="acc-role-cards"
            >
              <ChevronDown size={18} className={rolesOpen ? '' : 'collapsed'} aria-hidden="true" />
              <span>{t('acc.rolesInfoTitle')}</span>
            </button>
            {!rolesOpen && (
              <span className="acc-section-note">{t('acc.rolesInfoCollapsed', { count: ROLES.length })}</span>
            )}
          </div>
          {rolesOpen && (
            <div className="acc-role-cards" id="acc-role-cards">
              {ROLES.map((r) => {
                const count = r.id === 'admin' ? PERMISSIONS.length : (draftPerms[r.id] || []).length;
                const editing = descEdit?.roleId === r.id;
                return (
                  <div key={r.id} className={`acc-role-card role-${r.id}`}>
                    <div className="acc-role-card-top">
                      <span className={`acc-role-badge role-${r.id}`}>{getRoleName(r.id)}</span>
                      <span className="acc-role-count">{t('acc.accountCount', { count: countByRole[r.id] || 0 })}</span>
                    </div>
                    {editing ? (
                      <div className="acc-role-desc-edit">
                        <textarea
                          value={descEdit.text}
                          onChange={(e) => setDescEdit({ roleId: r.id, text: e.target.value })}
                          maxLength={ROLE_DESC_MAX}
                          rows={3}
                          autoFocus
                          aria-label={t('acc.roleDescLabel', { role: getRoleName(r.id) })}
                          placeholder={getRoleDescription(r.id)}
                        />
                        <div className="acc-role-desc-actions">
                          <button
                            type="button"
                            className="secondary-btn"
                            onClick={() => setDescEdit(null)}
                            disabled={saving}
                          >
                            {t('common.cancel')}
                          </button>
                          <button type="button" className="primary-btn" onClick={saveDescEdit} disabled={saving}>
                            {t('common.save')}
                          </button>
                        </div>
                        <span className="acc-role-desc-hint">{t('acc.roleDescHint')}</span>
                      </div>
                    ) : (
                      <div className="acc-role-desc">
                        <ClampedText text={roleDesc(r.id)} />
                        {user.isAdmin && (
                          <button
                            type="button"
                            className="acc-icon-btn acc-role-desc-btn"
                            onClick={() =>
                              setDescEdit({ roleId: r.id, text: roleDescs[r.id] || getRoleDescription(r.id) })
                            }
                            title={t('acc.roleDescEdit')}
                            aria-label={t('acc.roleDescLabel', { role: getRoleName(r.id) })}
                          >
                            <Pencil size={14} />
                          </button>
                        )}
                      </div>
                    )}
                    <div className="acc-role-progress">
                      <span style={{ width: `${(count / PERMISSIONS.length) * 100}%` }} />
                    </div>
                    <span className="acc-role-perm-count">
                      {t('acc.permCount', { count, total: PERMISSIONS.length })}
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          <PermissionMatrix
            draftPerms={draftPerms}
            rolePerms={rolePerms}
            setDraftPerms={setDraftPerms}
            canEdit={user.isAdmin}
            saving={saving}
            onSave={savePermissions}
            onRestore={restoreDefaults}
          />
        </>
      )}

      {(modal?.type === 'create' || modal?.type === 'edit') && (
        <div className="modal-overlay" onClick={closeModal}>
          <form className="acc-modal" onClick={(e) => e.stopPropagation()} onSubmit={handleSave}>
            <div className="acc-modal-header">
              <h3>{modal.type === 'create' ? t('acc.create') : t('acc.editTitle')}</h3>
              <button type="button" className="acc-icon-btn" onClick={closeModal} title={t('common.close')}>
                <X size={18} />
              </button>
            </div>

            {modal.type === 'create' ? (
              <label className="acc-field">
                <span className="acc-field-label">{t('acc.colStaff')}</span>
                <select value={form.staffId} onChange={(e) => handleStaffChange(e.target.value)}>
                  <option value="">{t('acc.chooseStaff')}</option>
                  {candidateGroups.map(({ group, people }) => (
                    <optgroup key={group.id} label={getDepartmentGroupLabel(group.id)}>
                      {people.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} · {getDepartmentName(p.department)}
                          {p.extension && ` (${p.extension})`}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
            ) : (
              <div className="acc-modal-person">
                <Avatar
                  name={modalPerson?.name || modal.account.username}
                  extension={modal.account.uid || modal.account.username}
                  size={40}
                />
                <span className="acc-person-info">
                  <span className="acc-person-name">{modalPerson?.name || t('acc.deletedStaff')}</span>
                  <span className="acc-person-sub">
                    {modalPerson
                      ? `${getDepartmentName(modalPerson.department)} · ${t('home.extension', { ext: modalPerson.extension })}`
                      : '—'}
                  </span>
                </span>
              </div>
            )}

            <div className="acc-field-row">
              <label className="acc-field">
                <span className="acc-field-label">{t('acc.colUsername')}</span>
                <input
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                  readOnly={selfLocked}
                  aria-readonly={selfLocked}
                  autoComplete="off"
                />
              </label>
              <label className="acc-field">
                <span className="acc-field-label">{t('acc.colRole')}</span>
                <select value={form.role} onChange={(e) => handleRoleChange(e.target.value)} disabled={editingSelf}>
                  {roleOptions.map((id) => (
                    <option key={id} value={id}>
                      {roleAllowed.has(id) ? getRoleName(id) : t('acc.roleNotInDepartment', { name: getRoleName(id) })}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="acc-hint acc-role-desc">
              {selfLocked
                ? t('acc.cannotChangeOwnAccount')
                : editingSelf
                  ? t('acc.cannotChangeOwnRole')
                  : roleDesc(getRole(form.role).id)}
            </p>

            <label className="acc-field">
              <span className="acc-field-label">{t('acc.sipExtension')}</span>
              <input
                autoComplete="off"
                value={modal.type === 'create' ? sip.value : modal.account.sipExtension || ''}
                placeholder="—"
                readOnly
              />
            </label>
            <p className={`acc-hint acc-role-desc${modal.type === 'create' && sip.error ? ' acc-hint-error' : ''}`}>
              {modal.type === 'create'
                ? sip.error || t(sip.note || 'acc.sipAuto')
                : t(modal.account.sipExtension ? 'acc.sipFixed' : 'acc.sipNone')}
            </p>

            {modal.type === 'create' && (
              <>
                <div className="acc-field-row">
                  <label className="acc-field">
                    <span className="acc-field-label">{t('acc.password')}</span>
                    <span className="acc-password">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={form.password}
                        onChange={(e) => setForm({ ...form, password: e.target.value })}
                        autoComplete="new-password"
                      />
                      <button
                        type="button"
                        className="acc-icon-btn"
                        onClick={() => setShowPassword((v) => !v)}
                        title={showPassword ? t('acc.hidePassword') : t('acc.showPassword')}
                      >
                        {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </span>
                  </label>
                  <label className="acc-field">
                    <span className="acc-field-label">{t('acc.confirmPassword')}</span>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={form.confirm}
                      onChange={(e) => setForm({ ...form, confirm: e.target.value })}
                      autoComplete="new-password"
                    />
                  </label>
                </div>
                <button type="button" className="acc-link-btn" onClick={fillRandomPassword}>
                  <RefreshCw size={14} /> {t('acc.randomPassword')}
                </button>
              </>
            )}

            <div className="acc-field">
              <span className="acc-field-label">{t('acc.permissions')}</span>
              {form.role === 'admin' ? (
                <p className="acc-hint">{t('acc.adminAllPerms')}</p>
              ) : (
                <div className="acc-perm-mode">
                  <label className="acc-option">
                    <input
                      type="radio"
                      name="permissionMode"
                      checked={form.permissionMode === 'role'}
                      onChange={() => changePermissionMode('role')}
                      disabled={selfLocked}
                    />
                    {t('acc.byRole')}
                  </label>
                  <label className="acc-option">
                    <input
                      type="radio"
                      name="permissionMode"
                      checked={form.permissionMode === 'custom'}
                      onChange={() => changePermissionMode('custom')}
                      disabled={selfLocked}
                    />
                    {t('acc.customForAccount')}
                  </label>
                </div>
              )}
              <div className="acc-perm-grid">
                {PERMISSION_GROUPS.map((group) => (
                  <div key={group} className="acc-perm-group">
                    <span className="acc-perm-group-label">{getPermissionGroupLabel(group)}</span>
                    {PERMISSIONS.filter((p) => p.group === group).map((perm) => {
                      const bound = isRoleBoundPermission(perm.id);
                      const disabled =
                        form.role === 'admin' ||
                        form.permissionMode === 'role' ||
                        selfLocked ||
                        bound ||
                        (!user.isAdmin && !user.permissions.includes(perm.id));
                      const checked =
                        form.role === 'admin' ||
                        (bound ? roleHasBoundPermission(form.role, perm.id) : form.permissions.includes(perm.id));
                      return (
                        <label
                          key={perm.id}
                          className={`acc-option small ${disabled ? 'disabled' : ''}`}
                          title={bound && form.role !== 'admin' ? t('acc.roleBoundPerm') : undefined}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={disabled}
                            onChange={() => toggleFormPermission(perm.id)}
                          />
                          {getPermissionLabel(perm.id)}
                        </label>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>

            <label className="acc-switch-row">
              <span className="acc-switch-text">
                <span className="acc-field-label">{t('acc.allowLogin')}</span>
                <span className="acc-hint">{editingSelf ? t('acc.cannotLockSelf') : t('acc.allowLoginHint')}</span>
              </span>
              <span className="acc-toggle">
                <input
                  type="checkbox"
                  checked={form.status === 'active'}
                  disabled={editingSelf}
                  onChange={(e) => setForm({ ...form, status: e.target.checked ? 'active' : 'locked' })}
                />
                <span className="acc-toggle-track" />
              </span>
            </label>

            {formError && <p className="acc-error">{formError}</p>}

            <div className="modal-actions">
              <button type="button" className="secondary-btn" onClick={closeModal}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="primary-btn" disabled={saving}>
                {modal.type === 'create' ? t('acc.create') : t('acc.saveChanges')}
              </button>
            </div>
          </form>
        </div>
      )}

      {modal?.type === 'reset' && (
        <div className="modal-overlay" onClick={closeModal}>
          <div className="acc-modal small" onClick={(e) => e.stopPropagation()}>
            <div className="acc-modal-header">
              <h3>{t('acc.resetAction')}</h3>
              <button className="acc-icon-btn" onClick={closeModal} title={t('common.close')}>
                <X size={18} />
              </button>
            </div>
            <div className="acc-perm-mode">
              <label className="acc-option">
                <input
                  type="radio"
                  name="resetMode"
                  checked={resetMode === 'random'}
                  onChange={() => {
                    setResetMode('random');
                    setResetError('');
                  }}
                />
                {t('acc.randomPassword')}
              </label>
              <label className="acc-option">
                <input
                  type="radio"
                  name="resetMode"
                  checked={resetMode === 'manual'}
                  onChange={() => {
                    setResetMode('manual');
                    setResetError('');
                  }}
                />
                {t('acc.manualPassword')}
              </label>
            </div>

            {resetMode === 'random' ? (
              <>
                <p className="acc-modal-text">
                  {t('acc.tempPasswordFor')} <strong>{modal.account.username}</strong>. {t('acc.tempPasswordHint')}
                </p>
                <div className="acc-temp-password">
                  <code>{tempPassword}</code>
                  <button
                    className="acc-icon-btn"
                    onClick={() => {
                      setTempPassword(generatePassword());
                      setCopied(false);
                    }}
                    title={t('acc.anotherPassword')}
                  >
                    <RefreshCw size={16} />
                  </button>
                  <button className="acc-icon-btn" onClick={copyTempPassword} title={t('common.copy')}>
                    {copied ? <Check size={16} /> : <Copy size={16} />}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p className="acc-modal-text">
                  {t('acc.newPasswordFor')} <strong>{modal.account.username}</strong>.
                </p>
                <label className="acc-field">
                  <span className="acc-field-label">{t('acc.password')}</span>
                  <span className="acc-password">
                    <input
                      type={showManualPassword ? 'text' : 'password'}
                      value={manualPassword.password}
                      onChange={(e) => setManualPassword((p) => ({ ...p, password: e.target.value }))}
                      autoComplete="new-password"
                      autoFocus
                    />
                    <button
                      type="button"
                      className="acc-icon-btn"
                      onClick={() => setShowManualPassword((v) => !v)}
                      title={showManualPassword ? t('acc.hidePassword') : t('acc.showPassword')}
                    >
                      {showManualPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </span>
                </label>
                <label className="acc-field">
                  <span className="acc-field-label">{t('acc.confirmPassword')}</span>
                  <input
                    type={showManualPassword ? 'text' : 'password'}
                    value={manualPassword.confirm}
                    onChange={(e) => setManualPassword((p) => ({ ...p, confirm: e.target.value }))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') confirmReset();
                    }}
                    autoComplete="new-password"
                  />
                </label>
              </>
            )}

            <label className="acc-option">
              <input type="checkbox" checked={forceChange} onChange={(e) => setForceChange(e.target.checked)} />
              {t('acc.forceChange')}
            </label>
            {resetError && <p className="acc-error">{resetError}</p>}
            <div className="modal-actions">
              <button className="secondary-btn" onClick={closeModal}>
                {t('common.cancel')}
              </button>
              <button className="primary-btn" onClick={confirmReset} disabled={saving}>
                {t('acc.confirmReset')}
              </button>
            </div>
          </div>
        </div>
      )}

      {modal?.type === 'delete' && (
        <div className="modal-overlay" onClick={closeModal}>
          <div className="acc-modal small" onClick={(e) => e.stopPropagation()}>
            <div className="acc-modal-header">
              <h3>{t('acc.deleteTitle')}</h3>
              <button className="acc-icon-btn" onClick={closeModal} title={t('common.close')}>
                <X size={18} />
              </button>
            </div>
            <p className="acc-modal-text">
              {t('acc.deleteText1')} <strong>{modal.account.username}</strong> {t('acc.deleteText2')}
            </p>
            {/^\d{4,}$/.test(modal.account.sipExtension || '') && (
              <p className="acc-modal-text">{t('acc.deleteSipNote', { sip: modal.account.sipExtension })}</p>
            )}
            <div className="modal-actions">
              <button className="secondary-btn" onClick={closeModal}>
                {t('common.cancel')}
              </button>
              <button className="acc-danger-btn" onClick={confirmDelete} disabled={saving}>
                {t('acc.deleteAction')}
              </button>
            </div>
          </div>
        </div>
      )}

      <Toast message={toast} />
    </MainLayout>
  );
}

export default AccountsPage;
