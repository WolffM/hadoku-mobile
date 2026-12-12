import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { curlInstallHeaders, installHeaders, resetInstallHeaders, signInSendsInstall } from './install-id.mjs';

// A real file under XDG_CONFIG_HOME, and a real curl request built the way
// fetch-episode.mjs builds its config.
const ID = '0123456789abcdef0123456789abcdef';
const home = mkdtempSync(join(tmpdir(), 'install-id-'));
const savedXdg = process.env.XDG_CONFIG_HOME;
process.env.XDG_CONFIG_HOME = home;
after(() => {
  if (savedXdg === undefined) delete process.env.XDG_CONFIG_HOME;
  else process.env.XDG_CONFIG_HOME = savedXdg;
  rmSync(home, { recursive: true, force: true });
});

function writeId(content) {
  mkdirSync(join(home, 'hadoku'), { recursive: true });
  writeFileSync(join(home, 'hadoku', 'install-id'), content);
}

beforeEach(() => {
  rmSync(join(home, 'hadoku'), { recursive: true, force: true });
  resetInstallHeaders();
});

test('a well-formed id is sent, trimmed, and read once', () => {
  writeId(` ${ID}\n`);
  assert.deepEqual(installHeaders(), { 'X-Hadoku-Install': ID });
  writeId('f'.repeat(32));
  assert.deepEqual(installHeaders(), { 'X-Hadoku-Install': ID });
});

test('no file sends nothing', () => {
  assert.deepEqual(installHeaders(), {});
  assert.deepEqual(curlInstallHeaders(), []);
});

test('a malformed id sends nothing', () => {
  for (const bad of [ID.toUpperCase(), ID.slice(1), `${ID}0`, `${ID.slice(0, 16)} ${ID.slice(16)}`]) {
    writeId(bad);
    resetInstallHeaders();
    assert.deepEqual(installHeaders(), {}, bad);
  }
});

test('curl sends the id beside the key', async () => {
  writeId(ID);
  const seen = [];
  const server = createServer((req, res) => {
    seen.push(req.headers);
    res.end('{}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const config = [
      `url = "http://127.0.0.1:${server.address().port}/watchparty/media/x/index.json"`,
      'header = "X-User-Key: k"',
      ...curlInstallHeaders(),
      'output = "/dev/null"',
      'fail',
      'silent',
    ].join('\n');
    const curl = spawn('curl', ['--config', '-'], { stdio: ['pipe', 'inherit', 'inherit'] });
    curl.stdin.end(config);
    assert.equal(await new Promise((resolve) => curl.on('close', resolve)), 0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
  assert.equal(seen.length, 1);
  assert.equal(seen[0]['x-user-key'], 'k');
  assert.equal(seen[0]['x-hadoku-install'], ID);
});

// The page side is checked live on the emulator (`pnpm emulator:sign-in`,
// `pnpm e2e:signed-in`); this pins what the helper does with Playwright's route.
function pageRecordingRoutes() {
  const routes = [];
  return { routes, route: async (url, handler) => routes.push({ url, handler }) };
}

test('the sign-in carries the id, beside the headers the page sent', async () => {
  writeId(ID);
  const page = pageRecordingRoutes();
  const sentInstall = await signInSendsInstall(page);
  assert.deepEqual(page.routes.map((r) => r.url), ['https://hadoku.me/session/create']);
  assert.throws(sentInstall, /never reached/);
  let continued;
  await page.routes[0].handler({
    request: () => ({ headers: () => ({ 'x-user-key': 'k', 'content-type': 'application/json' }) }),
    continue: async (overrides) => (continued = overrides),
  });
  assert.deepEqual(continued.headers, { 'x-user-key': 'k', 'content-type': 'application/json', 'X-Hadoku-Install': ID });
  sentInstall();
});

test('no id refuses to sign in at all', async () => {
  const page = pageRecordingRoutes();
  await assert.rejects(signInSendsInstall(page), /no installation id/);
  assert.equal(page.routes.length, 0);
});
