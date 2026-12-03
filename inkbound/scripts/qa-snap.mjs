// Automated visual & shader QA capture script.
// Drives window.inkbound through deterministic scenarios in headless Chromium,
// asserts zero WebGL / console / page errors, and saves PNGs into qa-out/.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'qa-out');
const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 375, height: 812 };

async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch {
    console.error(
      'Playwright is not installed; install it ephemerally with `npm install --no-save playwright && npx playwright install chromium` (or set NODE_PATH) and re-run `npm run qa:snap`.',
    );
    process.exit(1);
  }
}

function getFreePort() {
  return new Promise((resolvePort, reject) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolvePort(port));
    });
  });
}

async function waitForUrl(url, child, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (child && child.exitCode !== null) {
      throw new Error(`Vite exited early with code ${child.exitCode}`);
    }
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      /* server not listening yet */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

async function startViteServer() {
  const port = await getFreePort();
  const viteBin = join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr?.on('data', (chunk) => {
    stderr += String(chunk);
  });
  const url = `http://127.0.0.1:${port}/`;
  try {
    await waitForUrl(url, child);
  } catch (err) {
    child.kill('SIGTERM');
    const detail = stderr.trim() ? `\n${stderr.trim()}` : '';
    throw new Error(`${err instanceof Error ? err.message : String(err)}${detail}`);
  }
  return { url, child };
}

async function stopViteServer(child) {
  if (!child || child.exitCode !== null) return;
  await new Promise((done) => {
    const timer = setTimeout(() => {
      if (child.exitCode === null) child.kill('SIGKILL');
      done();
    }, 3000);
    child.once('exit', () => {
      clearTimeout(timer);
      done();
    });
    child.kill('SIGTERM');
  });
}

function buildTargetUrl(baseUrl) {
  const url = new URL(baseUrl);
  url.searchParams.set('manual', '');
  url.searchParams.set('seed', '42');
  return url.toString();
}

const SCENARIOS = [
  {
    file: 'title-dark.png',
    viewport: DESKTOP,
    run: () => {
      const api = globalThis.inkbound;
      api.setColorblind(false);
      api.setTheme('dark');
      api.advance(0.25);
      return api.snapshot();
    },
  },
  {
    file: 'title-light.png',
    viewport: DESKTOP,
    run: () => {
      const api = globalThis.inkbound;
      api.setColorblind(false);
      api.setTheme('light');
      api.advance(0);
      return api.snapshot();
    },
  },
  {
    file: 'l1-aim-dark.png',
    viewport: DESKTOP,
    run: () => {
      const api = globalThis.inkbound;
      api.setColorblind(false);
      api.setTheme('dark');
      api.goto(1, 42);
      api.advance(0.85);
      api.game.aimAt(420, 320);
      api.renderer.aimGuide = true;
      api.game.aimPreviewEnabled = true;
      api.advance(0.05);
      api.advance(0.05);
      api.advance(0.05);
      return api.snapshot();
    },
  },
  {
    file: 'l4-bouncy-light.png',
    viewport: DESKTOP,
    run: () => {
      const api = globalThis.inkbound;
      api.setColorblind(false);
      api.setTheme('light');
      api.goto(4, 42);
      api.advance(0.9);
      api.advance(0.1);
      return api.snapshot();
    },
  },
  {
    file: 'l10-well-light.png',
    viewport: DESKTOP,
    run: () => {
      const api = globalThis.inkbound;
      api.setColorblind(false);
      api.setTheme('light');
      api.goto(10, 42);
      api.advance(1.5);
      return api.snapshot();
    },
  },
  {
    file: 'l10-well-dark.png',
    viewport: DESKTOP,
    run: () => {
      const api = globalThis.inkbound;
      api.setColorblind(false);
      api.setTheme('dark');
      api.goto(10, 42);
      api.advance(1.5);
      return api.snapshot();
    },
  },
  {
    file: 'l11-island-cb-phone.png',
    viewport: PHONE,
    run: () => {
      const api = globalThis.inkbound;
      api.setTheme('light');
      api.setColorblind(true);
      api.goto(11, 42);
      api.advance(1.5);
      return api.snapshot();
    },
  },
  {
    file: 'daily-dark.png',
    viewport: DESKTOP,
    run: () => {
      const api = globalThis.inkbound;
      api.setColorblind(false);
      api.setTheme('dark');
      api.startDaily('2026-12-03');
      api.advance(1.5);
      return api.snapshot();
    },
  },
];

async function main() {
  const { chromium } = await loadPlaywright();
  mkdirSync(OUT_DIR, { recursive: true });

  let viteChild = null;
  let browser = null;

  try {
    let baseUrl = process.env.QA_URL?.trim();
    if (baseUrl) {
      await waitForUrl(baseUrl, null);
    } else {
      const started = await startViteServer();
      baseUrl = started.url;
      viteChild = started.child;
    }

    const targetUrl = buildTargetUrl(baseUrl);
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: DESKTOP });
    const page = await context.newPage();

    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err instanceof Error ? err.message : String(err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await page.goto(targetUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(globalThis.inkbound), { timeout: 15000 });
    await page.evaluate(() => globalThis.document?.fonts?.ready);

    let currentViewport = `${DESKTOP.width}x${DESKTOP.height}`;
    const results = [];

    for (const scenario of SCENARIOS) {
      const vpKey = `${scenario.viewport.width}x${scenario.viewport.height}`;
      if (vpKey !== currentViewport) {
        await page.setViewportSize(scenario.viewport);
        await page.evaluate(() => {
          const api = globalThis.inkbound;
          api.renderer.resize();
          api.hud.layout();
        });
        currentViewport = vpKey;
      }

      const prevPageErrs = pageErrors.length;
      const prevConsoleErrs = consoleErrors.length;
      const snap = await page.evaluate(scenario.run);

      const newPageErrs = pageErrors.slice(prevPageErrs);
      const newConsoleErrs = consoleErrors.slice(prevConsoleErrs);
      if (snap.glError !== 0) {
        throw new Error(`${scenario.file}: WebGL error ${snap.glError}`);
      }
      if (newPageErrs.length > 0 || newConsoleErrs.length > 0) {
        throw new Error(
          `${scenario.file}: runtime errors detected: ${JSON.stringify({ pageErrors: newPageErrs, consoleErrors: newConsoleErrs })}`,
        );
      }

      const outPath = join(OUT_DIR, scenario.file);
      await page.screenshot({ path: outPath });
      results.push({
        file: scenario.file,
        viewport: vpKey,
        theme: snap.theme,
        colorblind: snap.colorblind,
        phase: snap.phase,
        level: snap.level,
        daily: snap.daily,
        dailyDate: snap.dailyDate,
        wisps: snap.wisps.length,
        orbs: snap.orbs.length,
        glError: snap.glError,
      });
    }

    if (pageErrors.length > 0 || consoleErrors.length > 0) {
      throw new Error(`Runtime errors detected: ${JSON.stringify({ pageErrors, consoleErrors })}`);
    }

    console.log(
      JSON.stringify(
        {
          ok: true,
          url: targetUrl,
          outDir: 'qa-out',
          scenarios: results,
        },
        null,
        2,
      ),
    );
  } finally {
    if (browser) await browser.close();
    await stopViteServer(viteChild);
  }
}

await main();
