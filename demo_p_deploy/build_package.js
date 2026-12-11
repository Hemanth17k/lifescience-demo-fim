// Builds one Metadata API package = force-app/demo_p (our code) + demo_p_deploy/guards_mdapi (guards in other demos' code).
// Usage (from the project root):  node demo_p_deploy/build_package.js [outDir]
// Then dry run:                   sf project deploy start -o Demo --dry-run --metadata-dir <outDir> --wait 60
// The guards depend on our classes/fields, so they always travel together in one package.
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const out = path.resolve(process.argv[2] || path.join(root, 'demo_p_deploy', 'out_batch'));
const guards = path.join(root, 'demo_p_deploy', 'guards_mdapi');

fs.rmSync(out, { recursive: true, force: true });
execSync(`sf project convert source --source-dir "${path.join(root, 'force-app', 'demo_p')}" --output-dir "${out}"`, { cwd: root, stdio: 'inherit' });

// copy guard files
for (const dir of ['triggers', 'flows']) {
  const from = path.join(guards, dir);
  if (!fs.existsSync(from)) continue;
  fs.mkdirSync(path.join(out, dir), { recursive: true });
  for (const f of fs.readdirSync(from)) fs.copyFileSync(path.join(from, f), path.join(out, dir, f));
}

// merge package.xml members
const pkgPath = path.join(out, 'package.xml');
let pkg = fs.readFileSync(pkgPath, 'utf8');
const guardPkg = fs.readFileSync(path.join(guards, 'package.xml'), 'utf8');
const typeRe = /<types>([\s\S]*?)<\/types>/g;
let m;
while ((m = typeRe.exec(guardPkg))) {
  const name = /<name>(.*?)<\/name>/.exec(m[1])[1];
  const members = [...m[1].matchAll(/<members>(.*?)<\/members>/g)].map((x) => x[1]);
  const existing = new RegExp(`<types>([\\s\\S]*?)<name>${name}</name>\\s*</types>`).exec(pkg);
  const addXml = members.map((x) => `        <members>${x}</members>\n`).join('');
  if (existing) {
    pkg = pkg.replace(existing[0], existing[0].replace(`<name>${name}</name>`, `${addXml.trimStart()}        <name>${name}</name>`));
  } else {
    pkg = pkg.replace('    <version>', `    <types>\n${addXml}        <name>${name}</name>\n    </types>\n    <version>`);
  }
}
fs.writeFileSync(pkgPath, pkg);
console.log('Combined package written to', out);
