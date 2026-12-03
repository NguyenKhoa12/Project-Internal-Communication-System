import { pool } from '../config/db.js';
import { freepbxEnabled, listExtensions, readSecret } from '../services/freepbx.js';
import { encryptSecret, encryptSipPref, loadSecretKey } from '../services/secrets.js';

async function main() {
  if (!freepbxEnabled) throw new Error('Chưa cấu hình FREEPBX_* trong .env');
  loadSecretKey();
  const existing = await listExtensions();

  const [departments] = await pool.query('SELECT id, name, code FROM departments WHERE code IS NOT NULL');
  for (const d of departments) {
    if (!existing.has(d.code)) {
      console.log(`- Khoa ${d.name} (${d.code}): chưa có trên FreePBX, bỏ qua`);
      continue;
    }
    await pool.query('UPDATE departments SET sip_secret = ? WHERE id = ?', [
      encryptSecret(await readSecret(d.code)),
      d.id,
    ]);
    console.log(`✓ Khoa ${d.name} (${d.code})`);
  }

  const [accounts] = await pool.query(
    'SELECT id, username, sip_extension FROM accounts WHERE sip_extension IS NOT NULL'
  );
  for (const a of accounts) {
    if (!existing.has(a.sip_extension)) {
      console.log(`- Tài khoản ${a.username} (${a.sip_extension}): chưa có trên FreePBX, bỏ qua`);
      continue;
    }
    const secret = await readSecret(a.sip_extension);
    await pool.query(
      `INSERT INTO user_prefs (account_id, pref_key, value) VALUES (?, 'sip', ?)
       ON DUPLICATE KEY UPDATE value = JSON_SET(value, '$.sipExtension', ?, '$.secret', ?)`,
      [
        a.id,
        JSON.stringify(encryptSipPref({ wsServer: '', domain: '', sipExtension: a.sip_extension, secret })),
        a.sip_extension,
        encryptSecret(secret),
      ]
    );
    console.log(`✓ Tài khoản ${a.username} (${a.sip_extension})`);
  }
  console.log('Xong. Người dùng tải lại web là softphone đăng ký bằng secret mới.');
}

main()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
