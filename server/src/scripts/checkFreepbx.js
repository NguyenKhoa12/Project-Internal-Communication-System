import { canReadSecret, freepbxEnabled, gql, listExtensions } from '../services/freepbx.js';

const USED_FIELDS = {
  addExtension: ['extensionId', 'name', 'tech', 'email', 'vmEnable', 'umEnable', 'maxContacts'],
  updateExtension: ['extensionId', 'name'],
  doreload: [],
};

const typeName = (t) => (t ? t.name || typeName(t.ofType) : '?');

async function inputFields(typeNameValue) {
  const data = await gql(`query { __type(name: ${JSON.stringify(typeNameValue)}) {
    inputFields { name type { kind name ofType { kind name ofType { kind name } } } }
  } }`);
  return data.__type?.inputFields || [];
}

async function main() {
  if (!freepbxEnabled) {
    console.log('Chưa cấu hình: điền FREEPBX_API_URL, FREEPBX_CLIENT_ID, FREEPBX_CLIENT_SECRET trong .env');
    process.exitCode = 1;
    return;
  }
  const extensions = await listExtensions();
  console.log(`Kết nối được. FreePBX đang có ${extensions.size} máy nhánh: ${[...extensions].sort().join(', ')}`);

  const schema = await gql(`query { __schema { mutationType { fields {
    name args { name type { kind name ofType { kind name } } }
  } } } }`);
  const mutations = new Map(schema.__schema.mutationType.fields.map((f) => [f.name, f]));
  let ok = true;
  for (const [name, used] of Object.entries(USED_FIELDS)) {
    const mutation = mutations.get(name);
    if (!mutation) {
      console.log(`✗ Không có mutation ${name}`);
      ok = false;
      continue;
    }
    const inputArg = mutation.args.find((a) => a.name === 'input');
    const fields = inputArg ? await inputFields(typeName(inputArg.type)) : [];
    const names = fields.map((f) => f.name);
    const unknown = used.filter((f) => !names.includes(f));
    const required = fields
      .filter((f) => f.type.kind === 'NON_NULL' && !used.includes(f.name) && f.name !== 'clientMutationId')
      .map((f) => f.name);
    ok = ok && !unknown.length && !required.length;
    console.log(`${unknown.length || required.length ? '✗' : '✓'} ${name}(${names.join(', ')})`);
    if (unknown.length) console.log(`    app gửi trường FreePBX không có: ${unknown.join(', ')}`);
    if (required.length) console.log(`    FreePBX bắt buộc mà app chưa gửi: ${required.join(', ')}`);
  }
  const readable = await canReadSecret();
  ok = ok && readable;
  console.log(`${readable ? '✓' : '✗'} đọc SIP secret qua fetchExtension { user { extPassword } }`);
  console.log(
    ok
      ? 'Mọi thứ khớp, tạo khoa / tài khoản sẽ tự tạo máy nhánh.'
      : 'Có chỗ chưa khớp, gửi kết quả này cho người viết code.'
  );
  process.exitCode = ok ? 0 : 1;
}

main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
