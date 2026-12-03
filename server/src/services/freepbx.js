import 'dotenv/config';
import { randomBytes, randomInt } from 'node:crypto';

const API_URL = (process.env.FREEPBX_API_URL || '').replace(/\/+$/, '');
const CLIENT_ID = process.env.FREEPBX_CLIENT_ID || '';
const CLIENT_SECRET = process.env.FREEPBX_CLIENT_SECRET || '';
const TIMEOUT_MS = 15000;
const LIST_CACHE_MS = 10000;

export const freepbxEnabled = Boolean(API_URL && CLIENT_ID && CLIENT_SECRET);
export const PROTECTED_EXTENSIONS = new Set(['100', '299', '969']);
const voicemailEnabled = (process.env.PBX_VOICEMAIL_TOKEN || '').length >= 32;

let token = null;
let listCache = null;
let secretFieldCheck = null;
let queryArgsCheck = null;
let cdrFieldsCheck = null;
const inputFieldsChecks = new Map();

function freepbxError(message, type = 'freepbx_error') {
  return Object.assign(new Error(`FreePBX: ${message}`), { status: 502, type });
}

async function request(url, init) {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (e) {
    throw freepbxError(e.message);
  }
}

async function getToken() {
  if (token && token.expiresAt > Date.now()) return token.value;
  const res = await request(`${API_URL}/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: CLIENT_ID, client_secret: CLIENT_SECRET }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token) throw freepbxError(`không lấy được token (${res.status} ${data.error || ''})`);
  token = { value: data.access_token, expiresAt: Date.now() + ((data.expires_in || 3600) - 60) * 1000 };
  return token.value;
}

// Chuỗi trong câu GraphQL
const str = (value) => JSON.stringify(String(value));

export async function gql(query) {
  const res = await request(`${API_URL}/gql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await getToken()}` },
    body: JSON.stringify({ query }),
  });
  if (res.status === 401) token = null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.errors?.length) {
    throw freepbxError(data.errors?.map((e) => e.message).join('; ') || `HTTP ${res.status}`);
  }
  return data.data;
}

// Kiểm tra kết quả mutation
function checkStatus(result, action) {
  if (!result || result.status === false) throw freepbxError(`${action}: ${result?.message || 'thất bại'}`);
  return result;
}

// Các số máy nhánh đang có trên FreePBX
export async function listExtensions() {
  if (listCache && listCache.expiresAt > Date.now()) return listCache.value;
  const data = await gql('query { fetchAllExtensions { status message extension { extensionId } } }');
  const value = new Set((data.fetchAllExtensions?.extension || []).map((e) => String(e.extensionId)));
  listCache = { value, expiresAt: Date.now() + LIST_CACHE_MS };
  return value;
}

// Các trường của một kiểu GraphQL
async function typeFields(typeName) {
  const data = await gql(`query { __type(name: ${str(typeName)}) { fields { name type { name ofType { name } } } } }`);
  return (data.__type?.fields || []).map((f) => ({ name: f.name, typeName: f.type?.name || f.type?.ofType?.name }));
}

// Kiểm tra đọc được SIP secret
async function checkSecretField() {
  const root = await gql('query { __schema { queryType { name } } }');
  const fetchType = (await typeFields(root.__schema.queryType.name)).find((f) => f.name === 'fetchExtension')?.typeName;
  const userType = fetchType && (await typeFields(fetchType)).find((f) => f.name === 'user')?.typeName;
  return Boolean(userType && (await typeFields(userType)).some((f) => f.name === 'extPassword'));
}

// Kiểm tra đọc được SIP secret
export function canReadSecret() {
  secretFieldCheck ??= checkSecretField().catch((e) => {
    secretFieldCheck = null;
    throw e;
  });
  return secretFieldCheck;
}

// SIP secret FreePBX đang dùng cho máy nhánh
export async function readSecret(extension) {
  const data = await gql(`query { fetchExtension(extensionId: ${str(extension)}) {
    status message user { extPassword }
  } }`);
  const secret = data.fetchExtension?.user?.extPassword;
  if (!secret) throw freepbxError(`không đọc được SIP secret của máy nhánh ${extension}`);
  return String(secret);
}

// Tên các trường đầu vào của một mutation
function mutationInputFields(mutation) {
  if (!inputFieldsChecks.has(mutation)) {
    const check = (async () => {
      const schema = await gql(
        `query { __schema { mutationType { fields { name args { name type { name ofType { name } } } } } } }`
      );
      const arg = schema.__schema.mutationType.fields
        .find((f) => f.name === mutation)
        ?.args.find((a) => a.name === 'input');
      const inputType = arg?.type?.name || arg?.type?.ofType?.name;
      if (!inputType) return new Set();
      const input = await gql(`query { __type(name: ${str(inputType)}) { inputFields { name } } }`);
      return new Set((input.__type?.inputFields || []).map((f) => f.name));
    })().catch((e) => {
      inputFieldsChecks.delete(mutation);
      throw e;
    });
    inputFieldsChecks.set(mutation, check);
  }
  return inputFieldsChecks.get(mutation);
}

const addExtensionFields = () => mutationInputFields('addExtension');

// Hộp thư thoại cho máy nhánh mới
async function voicemailInput() {
  if (!voicemailEnabled) return 'vmEnable: false';
  const fields = await addExtensionFields();
  const password = fields.has('vmPassword') ? `, vmPassword: ${str(String(randomInt(100000, 1000000)))}` : '';
  return `vmEnable: true${password}`;
}

// Tạo máy nhánh trên FreePBX
async function addAppExtension(extension, name) {
  const added = await gql(`mutation { addExtension(input: {
    extensionId: ${str(extension)}, name: ${str(name)}, tech: "pjsip", email: "",
    ${await voicemailInput()}, umEnable: false, maxContacts: "1"
  }) { status message } }`);
  listCache = null;
  checkStatus(added.addExtension, 'tạo máy nhánh');
}

// Tạo máy nhánh PJSIP mới
export async function createExtension({ extension, name }) {
  if (!(await canReadSecret())) throw freepbxError('FreePBX không cho đọc SIP secret qua API (thiếu user.extPassword)');
  await addAppExtension(extension, name);
  return readSecret(extension);
}

// Thử đặt SIP secret qua updateExtension
async function trySetSecret(extension) {
  const fields = await mutationInputFields('updateExtension');
  const field = ['extPassword', 'secret'].find((f) => fields.has(f));
  if (!field) return false;
  const secret = randomBytes(16).toString('hex');
  const updated = await gql(`mutation { updateExtension(input: {
    extensionId: ${str(extension)}, ${field}: ${str(secret)}
  }) { status message } }`);
  if (updated.updateExtension?.status === false) return false;
  return (await readSecret(extension)) === secret;
}

// Tên máy nhánh trên FreePBX
async function extensionName(extension) {
  try {
    const data = await gql(`query { fetchExtension(extensionId: ${str(extension)}) { status message user { name } } }`);
    return data.fetchExtension?.user?.name || null;
  } catch {
    return null;
  }
}

// Đổi SIP secret của máy nhánh riêng do app tạo
export async function rotateSecret(extension) {
  if (!/^\d{4,}$/.test(String(extension)))
    throw freepbxError(`không đổi secret máy nhánh ${extension}`, 'freepbx_unsupported');
  if (await trySetSecret(extension)) return readSecret(extension);

  if (!(await mutationInputFields('deleteExtension')).has('extensionId')) {
    throw freepbxError(
      'FreePBX không cho đổi SIP secret (updateExtension bỏ qua extPassword) và không có deleteExtension',
      'freepbx_unsupported'
    );
  }
  const before = await readSecret(extension);
  const name = (await extensionName(extension)) || extension;
  const deleted = await gql(
    `mutation { deleteExtension(input: { extensionId: ${str(extension)} }) { status message } }`
  );
  listCache = null;
  checkStatus(deleted.deleteExtension, 'xóa máy nhánh để tạo lại');
  try {
    await addAppExtension(extension, name);
  } catch (e) {
    throw freepbxError(`đã xóa máy nhánh ${extension} nhưng tạo lại lỗi: ${e.message}`, 'freepbx_recreate_failed');
  }
  const secret = await readSecret(extension);
  if (secret === before)
    throw freepbxError(`tạo lại máy nhánh ${extension} nhưng secret không đổi`, 'freepbx_unsupported');
  return secret;
}

// Xóa hẳn một máy nhánh trên FreePBX
export async function deleteExtension(extension) {
  if (PROTECTED_EXTENSIONS.has(String(extension))) throw freepbxError(`không xóa máy nhánh có sẵn ${extension}`);
  if (!(await mutationInputFields('deleteExtension')).has('extensionId')) {
    throw freepbxError('FreePBX không có deleteExtension, không xóa được máy nhánh qua API');
  }
  const deleted = await gql(
    `mutation { deleteExtension(input: { extensionId: ${str(extension)} }) { status message } }`
  );
  listCache = null;
  checkStatus(deleted.deleteExtension, `xóa máy nhánh ${extension}`);
}

// Áp dụng cấu hình
export async function applyConfig() {
  const data = await gql('mutation { doreload(input: {}) { status message } }');
  checkStatus(data.doreload, 'Apply Config');
}

// Tên các tham số của từng truy vấn GraphQL
function queryArgs() {
  queryArgsCheck ??= gql('query { __schema { queryType { fields { name args { name } } } } }')
    .then(
      (data) =>
        new Map(
          (data.__schema?.queryType?.fields || []).map((f) => [f.name, new Set((f.args || []).map((a) => a.name))])
        )
    )
    .catch((e) => {
      queryArgsCheck = null;
      throw e;
    });
  return queryArgsCheck;
}

// FreePBX có lọc lịch sử cuộc gọi theo ngày được không
export async function canFilterCdrDates() {
  const args = (await queryArgs()).get('fetchAllCdrs');
  return Boolean(args?.has('startDate') && args.has('endDate'));
}

// Ngày kế tiếp của "YYYY-MM-DD"
function nextDay(date) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

// Tên kiểu thật của một trường GraphQL
const namedType = (t) => (t ? t.name || namedType(t.ofType) : null);

// Các trường của một dòng CDR mà FreePBX có
function cdrFields() {
  cdrFieldsCheck ??= (async () => {
    const wrap = 'type { kind name ofType { kind name ofType { kind name ofType { kind name } } } }';
    const schema = await gql(`query { __schema { queryType { fields { name ${wrap} } } } }`);
    const listType = namedType(schema.__schema?.queryType?.fields?.find((f) => f.name === 'fetchAllCdrs')?.type);
    if (!listType) return new Set();
    const list = await gql(`query { __type(name: ${str(listType)}) { fields { name ${wrap} } } }`);
    const rowType = namedType(list.__type?.fields?.find((f) => f.name === 'cdrs')?.type);
    if (!rowType) return new Set();
    const row = await gql(`query { __type(name: ${str(rowType)}) { fields { name } } }`);
    return new Set((row.__type?.fields || []).map((f) => f.name));
  })().catch((e) => {
    cdrFieldsCheck = null;
    throw e;
  });
  return cdrFieldsCheck;
}

// Lịch sử cuộc gọi, mới nhất trước
export async function fetchCdrs(first, { from = '', to = '' } = {}) {
  const args = [`first: ${Math.trunc(Number(first)) || 1}`, 'orderby: date'];
  if ((from || to) && (await canFilterCdrDates())) {
    args.push(`startDate: ${str(from || '1970-01-01')}`, `endDate: ${str(to ? nextDay(to) : '9999-12-31')}`);
  }
  const extra = await cdrFields().then(
    (fields) => ['dstchannel', 'lastapp'].filter((f) => fields.has(f)),
    () => []
  );
  const data = await gql(`query { fetchAllCdrs(${args.join(', ')}) {
    status message cdrs { uniqueid sequence calldate src dst cnum disposition billsec ${extra.join(' ')} }
  } }`);
  return data?.fetchAllCdrs?.cdrs || [];
}

// Apply Config sau khi đã lưu xong
export function applyConfigQuietly() {
  return applyConfig().then(
    () => true,
    (e) => {
      console.error(e.message);
      return false;
    }
  );
}

// Lỗi khi gọi FreePBX
export function sendFreepbxError(res, e) {
  console.error(e.message);
  return res.status(502).json({ error: 'freepbx_error' });
}
