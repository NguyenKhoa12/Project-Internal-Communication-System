import { applyConfig, freepbxEnabled, gql, listExtensions, PROTECTED_EXTENSIONS } from '../services/freepbx.js';

const KEEP = [...PROTECTED_EXTENSIONS];

async function main() {
  const confirmed = process.argv.includes('--yes');
  if (!freepbxEnabled) {
    console.log('Chưa cấu hình: điền FREEPBX_API_URL, FREEPBX_CLIENT_ID, FREEPBX_CLIENT_SECRET trong .env');
    process.exitCode = 1;
    return;
  }
  const schema = await gql('query { __schema { mutationType { fields { name } } } }');
  if (!schema.__schema.mutationType.fields.some((f) => f.name === 'deleteExtension')) {
    console.log('FreePBX không có mutation deleteExtension, không xóa được qua API');
    process.exitCode = 1;
    return;
  }

  const all = [...(await listExtensions())].sort();
  const remove = all.filter((ext) => !KEEP.includes(ext));
  console.log(`Giữ lại (${all.length - remove.length}): ${all.filter((ext) => KEEP.includes(ext)).join(', ') || '—'}`);
  console.log(`Sẽ xóa (${remove.length}): ${remove.join(', ') || '—'}`);
  if (!remove.length) return;
  if (!confirmed) {
    console.log('Chưa xóa gì. Kiểm tra danh sách trên rồi chạy lại với --yes để xóa thật.');
    return;
  }

  let failed = 0;
  for (const ext of remove) {
    try {
      const data = await gql(
        `mutation { deleteExtension(input: { extensionId: ${JSON.stringify(ext)} }) { status message } }`
      );
      const result = data.deleteExtension;
      if (result?.status === false) throw new Error(result.message || 'thất bại');
      console.log(`✓ đã xóa ${ext}`);
    } catch (e) {
      failed += 1;
      console.log(`✗ ${ext}: ${e.message}`);
    }
  }
  await applyConfig();
  console.log(`Xong: xóa ${remove.length - failed}/${remove.length} máy nhánh, đã Apply Config.`);
  process.exitCode = failed ? 1 : 0;
}

main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
