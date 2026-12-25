// Writes latest.json, which installed apps read to find an update. Made once, after every
// build has uploaded, so parallel builds can't overwrite each other's entries.
// Usage: node scripts/update-manifest.mjs <folder with .sig files> <version> <owner/repo>
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [folder, version, repo] = process.argv.slice(2);
const PLATFORMS = {
  'darwin-aarch64': /_aarch64\.app\.tar\.gz$/u,
  'windows-x86_64-nsis': /_x64-setup\.exe$/u,
  'windows-x86_64-msi': /_x64_[\w-]+\.msi$/u,
  'windows-aarch64-nsis': /_arm64-setup\.exe$/u,
  'windows-aarch64-msi': /_arm64_[\w-]+\.msi$/u,
};
const files = readdirSync(folder).filter((name) => name.endsWith('.sig')).map((name) => name.slice(0, -4));
const platforms = {};
for (const [platform, pattern] of Object.entries(PLATFORMS)) {
  const found = files.filter((name) => pattern.test(name) && name.includes(`_${version}_`));
  if (found.length !== 1) throw new Error(`${platform}: expected one signed file, found ${found.length}`);
  platforms[platform] = {
    signature: readFileSync(join(folder, `${found[0]}.sig`), 'utf8').trim(),
    url: `https://github.com/${repo}/releases/download/v${version}/${encodeURIComponent(found[0])}`,
  };
}
// For an app that doesn't know which installer it came from.
platforms['windows-x86_64'] = platforms['windows-x86_64-nsis'];
platforms['windows-aarch64'] = platforms['windows-aarch64-nsis'];
writeFileSync(join(folder, 'latest.json'), JSON.stringify({ version, pub_date: new Date().toISOString(), platforms }, null, 2));
console.log(`latest.json for ${version}: ${Object.keys(platforms).join(', ')}`);
