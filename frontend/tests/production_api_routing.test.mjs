import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildApiUrl, buildApiWsUrl } from '../src/utils/media.ts';

const FRONTEND_DIR = path.resolve(import.meta.dirname, '..');

test('buildApiUrl and buildApiWsUrl resolve paths against configured VITE_API_URL origin', () => {
  const prodBase = 'https://eduflow-backend-odxo.onrender.com/api/v1';
  assert.equal(
    buildApiUrl('/api/v1/admin/dashboard', prodBase),
    'https://eduflow-backend-odxo.onrender.com/api/v1/admin/dashboard'
  );
  assert.equal(
    buildApiUrl('/api/v1/live-classes', prodBase),
    'https://eduflow-backend-odxo.onrender.com/api/v1/live-classes'
  );
  assert.equal(
    buildApiWsUrl('/api/v1/live-classes/ws/room123?token=abc', prodBase),
    'wss://eduflow-backend-odxo.onrender.com/api/v1/live-classes/ws/room123?token=abc'
  );
});

test('no frontend page calls raw relative fetch(/api/v1/...) without buildApiUrl', () => {
  const pagesDir = path.join(FRONTEND_DIR, 'src', 'pages');
  const files = fs.readdirSync(pagesDir).filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'));
  for (const file of files) {
    const content = fs.readFileSync(path.join(pagesDir, file), 'utf8');
    assert.equal(
      /fetch\s*\(\s*['"`]\/api\/v1\//.test(content),
      false,
      `${file} still contains raw relative fetch('/api/v1/...')`
    );
  }
});

test('Netlify SPA _redirects and >=30s Axios timeout are configured', () => {
  const redirects = fs.readFileSync(path.join(FRONTEND_DIR, 'public', '_redirects'), 'utf8');
  assert.match(redirects, /^\/\*\s+\/index\.html\s+200/m);

  const apiSrc = fs.readFileSync(path.join(FRONTEND_DIR, 'src', 'services', 'api.ts'), 'utf8');
  const match = apiSrc.match(/timeout:\s*(\d+)/);
  assert.ok(match && Number(match[1]) >= 30000, 'api.ts default timeout must be >= 30000ms');
});
