import bcrypt from 'bcryptjs';

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_BYTES = 72;
export const BCRYPT_ROUNDS = 12;

const COMMON_PASSWORDS = new Set([
  'password',
  'password1',
  'password12',
  'password123',
  'passw0rd',
  'p@ssw0rd',
  'p@ssword',
  'p@ssword123',
  'matkhau',
  'matkhau1',
  'matkhau123',
  'matkhau@123',
  'iloveyou',
  'iloveyou1',
  'anhyeuem',
  'anhyeuem1',
  'emyeuanh',
  'admin123',
  'admin@123',
  'administrator',
  'qwerty123',
  'qwertyuiop',
  '1qaz2wsx',
  'zaq12wsx',
  'abc12345',
  'abcd1234',
  'abc123456',
  'a1234567',
  'a12345678',
  '12345678a',
  '123456789a',
  '1234qwer',
  'qwer1234',
  '123qwe123',
  'qwe123456',
  'sunshine',
  'princess',
  'football',
  'baseball',
  'welcome1',
  'welcome123',
  'letmein1',
  'trustno1',
  'superman',
  'batman123',
  'dragon123',
  'monkey123',
  'starwars',
  'whatever',
  'computer',
  'internet',
  '1234abcd',
  'khongbiet',
  'vietnam123',
  'hanoi123',
  'saigon123',
  'truonghoc',
  'giaovien',
  'giaovien123',
  'hocsinh123',
  'school123',
  'teacher123',
  'changeme',
  'changeme123',
  'default1',
  'test1234',
  'test12345',
  'guest123',
  'user1234',
  'tongdai123',
]);

const COMMON_WORDS = new Set([
  'password',
  'passw',
  'pass',
  'matkhau',
  'mk',
  'admin',
  'administrator',
  'iloveyou',
  'anhyeuem',
  'emyeuanh',
  'qwerty',
  'qwertyuiop',
  'asdf',
  'zxcv',
  'abc',
  'abcd',
  'qwe',
  'qwer',
  'welcome',
  'letmein',
  'test',
  'guest',
  'user',
  'school',
  'teacher',
  'giaovien',
  'hocsinh',
  'truonghoc',
  'tongdai',
  'vietnam',
  'hanoi',
  'saigon',
  'changeme',
  'default',
]);

const SEQUENCES = [
  '01234567890123456789',
  'abcdefghijklmnopqrstuvwxyz',
  'qwertyuiopasdfghjklzxcvbnm',
  '1qaz2wsx3edc4rfv5tgb6yhn7ujm8ik9ol0p',
];

function isSequence(s) {
  return SEQUENCES.some((seq) => seq.includes(s) || [...seq].reverse().join('').includes(s));
}

// Một đoạn ngắn lặp lại
function isRepeated(s) {
  for (let k = 1; k <= s.length / 2; k += 1) {
    if (s.split('').every((ch, i) => ch === s[i % k])) return true;
  }
  return false;
}

// Mật khẩu chứa tên đăng nhập
function containsUsername(s, username) {
  const u = String(username || '')
    .trim()
    .toLowerCase();
  if (!u) return false;
  const reversed = [...u].reverse().join('');
  return [u, reversed].some((name) => s.includes(name) && (name.length >= 4 || s.replaceAll(name, '').length < 6));
}

// Kiểm tra thành phần mật khẩu
function missingComposition(password) {
  return !/\p{Lu}/u.test(password) || !/[^\p{L}\p{M}\p{N}\p{C}\s]/u.test(password);
}

// Lý do mật khẩu không hợp lệ
export function passwordError(password, username = '') {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) return 'password_short';
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) return 'password_long';
  if (missingComposition(password)) return 'password_composition';
  const s = password.toLowerCase();
  if (containsUsername(s, username)) return 'password_username';
  const letters = s.replace(/[^a-z]/g, '');
  const commonBase = COMMON_WORDS.has(letters) && /^[^a-z]*[a-z]+[^a-z]*$/.test(s);
  if (COMMON_PASSWORDS.has(s) || commonBase || new Set(s).size < 4 || isRepeated(s) || isSequence(s)) {
    return 'password_weak';
  }
  return null;
}

export function hashPassword(password) {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

// Hash cũ cần băm lại khi người dùng đăng nhập đúng
export function needsRehash(hash) {
  try {
    return bcrypt.getRounds(hash) < BCRYPT_ROUNDS;
  } catch {
    return false;
  }
}
