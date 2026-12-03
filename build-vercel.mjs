import { cp, mkdir, rm, writeFile } from 'node:fs/promises';

const root = new URL('./', import.meta.url);
const output = new URL('dist/', root);
const files = [
  'index.html',
  'styles.css',
  'booth.js',
  'drive.js',
  'assets/ubeloom-logo.png',
  'assets/strip.svg',
  'assets/strip-market.svg',
  'assets/strip-golden.svg',
  'assets/ubeloom-frame-template.png',
  'assets/ubeloom-market-day-template.png',
  'assets/ubeloom-golden-crunch-template.png',
  'assets/drive-folder-qr.png',
];

await rm(output, { recursive: true, force: true });
await mkdir(new URL('assets/', output), { recursive: true });
await Promise.all(files.map((file) => cp(new URL(file, root), new URL(file, output))));

const config = {
  clientId: process.env.UBELOOM_DRIVE_CLIENT_ID?.trim(),
  apiKey: process.env.UBELOOM_DRIVE_API_KEY?.trim(),
  projectNumber: process.env.UBELOOM_DRIVE_PROJECT_NUMBER?.trim(),
};
await writeFile(new URL('drive-config.json', output), JSON.stringify(Object.values(config).every(Boolean) ? config : {}));
