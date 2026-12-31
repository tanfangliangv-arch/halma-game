import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'dist-minigame');

function copyDir(src, dst, filter = () => true) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (!filter(s, entry.name)) continue;
    if (entry.isDirectory()) {
      copyDir(s, d, filter);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

function totalSizeBytes(dir) {
  let sum = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    sum += entry.isDirectory() ? totalSizeBytes(full) : fs.statSync(full).size;
  }
  return sum;
}

fs.rmSync(OUT, { recursive: true, force: true });
copyDir(path.join(ROOT, 'minigame'), OUT);
copyDir(
  path.join(ROOT, 'src'),
  path.join(OUT, 'src'),
  (_full, name) => name !== 'main.js' && name !== 'styles.css'
);

const kb = (totalSizeBytes(OUT) / 1024).toFixed(1);
console.log(`Built WeChat / Douyin Mini-Game package -> ${OUT}`);
console.log(`Total bundle size: ${kb} KB (Limit: 4096 KB — ${(Number(kb) / 40.96).toFixed(2)}% used)`);
