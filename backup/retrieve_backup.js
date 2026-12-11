// Retrieves every component listed in backup/Demo_org_baseline.xml from the Demo org, in batches
// (Metadata API allows ~10,000 files per retrieve), then packs everything into ONE zip in backup/.
// Usage (project root):  node backup/retrieve_backup.js <workDir>
// Read-only against the org.
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const work = path.resolve(process.argv[2] || path.join(root, 'backup', '_work'));
const manifest = fs.readFileSync(path.join(__dirname, 'Demo_org_baseline.xml'), 'utf8');
const version = (/<version>(.*?)<\/version>/.exec(manifest) || [])[1] || '68.0';
const LIMIT = 2500; // members per batch; some members are folders of many files
const stamp = new Date().toISOString().slice(0, 10);
const zipName = `Demo_org_metadata_baseline_${stamp}.zip`;

const types = [...manifest.matchAll(/<types>([\s\S]*?)<\/types>/g)].map((m) => ({
  name: /<name>(.*?)<\/name>/.exec(m[1])[1],
  members: [...m[1].matchAll(/<members>(.*?)<\/members>/g)].map((x) => x[1]),
}));

// build batches
const batches = [];
let cur = [], count = 0;
for (const t of types) {
  for (let i = 0; i < t.members.length; i += LIMIT) {
    const part = t.members.slice(i, i + LIMIT);
    if (count + part.length > LIMIT && cur.length) { batches.push(cur); cur = []; count = 0; }
    cur.push({ name: t.name, members: part });
    count += part.length;
  }
}
if (cur.length) batches.push(cur);

fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
const merged = path.join(work, 'Demo_org_metadata');
fs.mkdirSync(merged, { recursive: true });
const log = [];

function copyDir(from, to) {
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const s = path.join(from, e.name), d = path.join(to, e.name);
    if (e.isDirectory()) { fs.mkdirSync(d, { recursive: true }); copyDir(s, d); }
    else if (e.name !== 'package.xml') fs.copyFileSync(s, d);
  }
}

batches.forEach((b, i) => {
  const n = i + 1;
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<Package xmlns="http://soap.sforce.com/2006/04/metadata">\n' +
    b.map((t) => `    <types>\n${t.members.map((m) => `        <members>${m.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</members>\n`).join('')}        <name>${t.name}</name>\n    </types>\n`).join('') +
    `    <version>${version}</version>\n</Package>\n`;
  const pkg = path.join(work, `batch${n}.xml`);
  fs.writeFileSync(pkg, xml);
  const out = path.join(work, `batch${n}`);
  const label = `batch ${n}/${batches.length} (${b.map((t) => t.name).join(', ').slice(0, 120)})`;
  try {
    execSync(`sf project retrieve start -o Demo --manifest "${pkg}" --target-metadata-dir "${out}" --unzip --wait 60`, { cwd: root, stdio: 'pipe', maxBuffer: 1 << 28 });
    const unz = fs.readdirSync(out, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(out, e.name));
    for (const u of unz) copyDir(u, merged);
    log.push(`OK    ${label}`);
  } catch (e) {
    log.push(`FAIL  ${label}: ${String(e.stderr || e.message).split('\n').slice(0, 3).join(' ')}`);
  }
  fs.rmSync(out, { recursive: true, force: true });
  console.log(log[log.length - 1]);
});

fs.copyFileSync(path.join(__dirname, 'Demo_org_baseline.xml'), path.join(merged, 'package.xml'));
fs.writeFileSync(path.join(merged, 'RETRIEVE_LOG.txt'), log.join('\n') + '\n');
const zip = path.join(__dirname, zipName);
fs.rmSync(zip, { force: true });
execSync(`tar.exe -a -c -f "${zip}" -C "${work}" Demo_org_metadata`, { stdio: 'inherit' });
fs.writeFileSync(path.join(__dirname, 'RETRIEVE_LOG.txt'), log.join('\n') + '\n');
console.log('Backup zip:', zip, (fs.statSync(zip).size / 1048576).toFixed(1) + ' MB');
console.log('Failed batches:', log.filter((l) => l.startsWith('FAIL')).length, 'of', batches.length);
