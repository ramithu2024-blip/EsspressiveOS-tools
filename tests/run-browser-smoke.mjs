import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { watch } from 'node:fs';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const timeoutMs = Number(process.env.BROWSER_TEST_TIMEOUT_MS || 120_000);
const chromiumBin = process.env.CHROMIUM_BIN || '/usr/bin/chromium';
const testPages = process.argv.slice(2);
if (!testPages.length) testPages.push('browser-smoke.html');
const testStartedAt = Date.now();
const allowedPages = new Set(['browser-smoke.html', 'wizard-regression.html', 'clock-picker-visual.html', 'wizard-navigation.html']);
if (testPages.some(page => !allowedPages.has(page))) {
  throw new Error('Choose browser-smoke.html, wizard-regression.html, clock-picker-visual.html, or wizard-navigation.html.');
}
const mime = new Map([
  ['.css', 'text/css; charset=utf-8'], ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'], ['.json', 'application/json'],
  ['.md', 'text/markdown; charset=utf-8'], ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'], ['.ttf', 'font/ttf'], ['.wasm', 'application/wasm'],
]);

let browser;
let server;
let profile;
let socket;
let nextId = 0;
const pending = new Map();
const eventWaiters = new Map();

function send(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
}

async function waitForDevToolsFile(directory, child, timeout) {
  const file = join(directory, 'DevToolsActivePort');
  const existing = await readFile(file, 'utf8').catch(() => '');
  if (existing) return existing.trim().split(/\r?\n/)[0];
  return new Promise((resolve, reject) => {
    const finish = (error, port) => {
      clearTimeout(timer);
      watcher.close();
      child.off('exit', onExit);
      error ? reject(error) : resolve(port);
    };
    const check = async () => {
      const content = await readFile(file, 'utf8').catch(() => '');
      if (content) finish(null, content.trim().split(/\r?\n/)[0]);
    };
    const onExit = code => finish(new Error(`Chromium exited before CDP startup (code ${code}).`));
    const watcher = watch(directory, () => { void check(); });
    const timer = setTimeout(() => finish(new Error('Timed out waiting for Chromium DevTools startup.')), timeout);
    child.once('exit', onExit);
    void check();
  });
}

async function main() {
  const serverErrors = [];
  server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      const requested = resolve(root, `.${pathname}`);
      if (requested !== root && !requested.startsWith(root + sep)) {
        response.writeHead(403).end('Forbidden');
        return;
      }
      const info = await stat(requested);
      if (!info.isFile()) throw Object.assign(new Error('Not a file'), { code: 'ENOENT' });
      const body = await readFile(requested);
      response.writeHead(200, {
        'Content-Type': mime.get(extname(requested)) || 'application/octet-stream',
        'Content-Length': body.length,
        'Cache-Control': 'no-store',
      });
      response.end(body);
    } catch (error) {
      const status = error.code === 'ENOENT' ? 404 : 500;
      response.writeHead(status).end(status === 404 ? 'Not found' : 'Static test server error');
    }
  });
  server.on('error', error => serverErrors.push(error));
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  profile = await mkdtemp(join(tmpdir(), 'espos-studio-browser-'));
  browser = spawn(chromiumBin, [
    '--headless=new', '--no-sandbox', '--disable-gpu',
    ...(process.env.BROWSER_SCREENSHOT_PATH ? ['--window-size=1440,1000'] : []),
    '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
  ], { stdio: 'ignore' });
  const port = await waitForDevToolsFile(profile, browser, 10_000);
  const targetResponse = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' });
  if (!targetResponse.ok) throw new Error(`Could not open browser smoke page (HTTP ${targetResponse.status}).`);
  const target = await targetResponse.json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (!message.id) {
      for (const waiter of eventWaiters.get(message.method) || []) waiter(message);
      return;
    }
    const task = pending.get(message.id);
    if (!task) return;
    pending.delete(message.id);
    if (message.error) task.reject(new Error(message.error.message));
    else task.resolve(message);
  };
  socket.onerror = () => {
    for (const task of pending.values()) task.reject(new Error('Chromium DevTools connection failed.'));
    pending.clear();
  };
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  await send('Page.enable');
  await send('Runtime.enable');
  for (let pageIndex = 0; pageIndex < testPages.length; pageIndex++) {
    const testPage = testPages[pageIndex];
    const pageStartedAt = Date.now();
    const loaded = new Promise((resolve, reject) => {
      const onLoad = () => {
        clearTimeout(timer);
        eventWaiters.delete('Page.loadEventFired');
        resolve();
      };
      const timer = setTimeout(() => {
        eventWaiters.delete('Page.loadEventFired');
        reject(new Error(`Timed out loading ${testPage}.`));
      }, 10_000);
      eventWaiters.set('Page.loadEventFired', [onLoad]);
    });
    await send('Page.navigate', { url: `http://127.0.0.1:${address.port}/tests/${testPage}` });
    await loaded;
    const evaluation = await send('Runtime.evaluate', {
      expression: `new Promise(resolve => {
        const snapshot = () => ({ title: document.title, log: document.querySelector('#out, #result')?.textContent || '' });
        const complete = () => /^(PASS|FAIL) — (EspOS Studio browser smoke|wizard regression|clock picker visual|wizard navigation)$/.test(document.title);
        if (complete()) return resolve(snapshot());
        const observer = new MutationObserver(() => {
          if (complete()) { observer.disconnect(); clearTimeout(timer); resolve(snapshot()); }
        });
        observer.observe(document.querySelector('title'), { childList: true, subtree: true });
        const timer = setTimeout(() => { observer.disconnect(); resolve({ ...snapshot(), title: 'TIMEOUT — browser smoke exceeded its deadline' }); }, ${timeoutMs});
      })`,
      awaitPromise: true,
      returnByValue: true,
    });
    const result = evaluation.result?.result?.value;
    if (!result || typeof result.title !== 'string') {
      throw new Error(`${testPage} returned an invalid result: ${JSON.stringify(evaluation.result || evaluation)}`);
    }
    console.log(result.log);
    if (!result.title.startsWith('PASS')) {
      console.error(result.title);
      process.exitCode = 1;
    } else {
      console.log(result.title);
    }
    console.log(`${testPage} duration: ${((Date.now() - pageStartedAt) / 1000).toFixed(2)}s`);
    if (pageIndex + 1 < testPages.length) {
      await send('Runtime.evaluate', {
        expression: `(async () => {
          localStorage.clear();
          await Promise.all((await caches.keys()).map(key => caches.delete(key)));
          await Promise.all((await navigator.serviceWorker.getRegistrations()).map(registration => registration.unregister()));
          const databases = await indexedDB.databases();
          await Promise.all(databases.map(database => new Promise(resolve => {
            const request = indexedDB.deleteDatabase(database.name);
            request.onsuccess = request.onerror = request.onblocked = resolve;
          })));
        })()`,
        awaitPromise: true,
      });
    }
  }
  if (process.env.BROWSER_SCREENSHOT_PATH) {
    const capture = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    await writeFile(resolve(process.env.BROWSER_SCREENSHOT_PATH), Buffer.from(capture.result.data, 'base64'));
    console.log(`Screenshot saved: ${resolve(process.env.BROWSER_SCREENSHOT_PATH)}`);
  }
  if (serverErrors.length) throw serverErrors[0];
}

try {
  await main();
} catch (error) {
  console.error(error.stack || error.message);
  process.exitCode = 1;
} finally {
  console.log(`Browser test duration: ${((Date.now() - testStartedAt) / 1000).toFixed(2)}s`);
  socket?.close();
  if (browser && browser.exitCode === null) {
    browser.kill('SIGTERM');
    await new Promise(resolve => {
      if (browser.exitCode !== null) return resolve();
      browser.once('exit', resolve);
      setTimeout(() => {
        if (browser.exitCode === null) browser.kill('SIGKILL');
        resolve();
      }, 2_000).unref();
    });
  }
  if (server) await new Promise(resolve => server.close(resolve));
  if (profile) await rm(profile, { recursive: true, force: true });
}
