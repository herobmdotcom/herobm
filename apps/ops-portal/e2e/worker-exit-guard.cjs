'use strict';

/**
 * Playwright Worker Exit Guard
 *
 * Preloaded into forked Playwright worker processes via NODE_OPTIONS (--require).
 *
 * Root cause on macOS with branded Google Chrome (`channel: 'chrome'`):
 * 1. Chrome initializes `chrome_crashpad_handler` inside `ChromeMain` before CLI flags
 *    are parsed, inside the detached process group (`-pid`) created by Playwright.
 * 2. On worker teardown (`__stop__`), Playwright's `gracefullyClose()` sends `Browser.close`
 *    over CDP. Chrome exits cleanly (so Playwright skips `process.kill(-pid, 'SIGKILL')`),
 *    but `chrome_crashpad_handler` stays alive holding Chrome's piped stdout/stderr fds.
 * 3. Playwright awaits `spawnedProcess.once('close')` with no timeout (`forceExit = false`
 *    on `__stop__`), hanging worker teardown indefinitely and leaking temp profile dirs.
 *
 * Fix:
 * - Track detached child PGIDs spawned by this worker before `playwright-core` loads.
 * - When the runner sends `{ method: '__stop__' }`, allow 1.5s for graceful CDP close,
 *   then SIGKILL any still-unclosed detached browser process group (`-pid`) so pipes close
 *   and Playwright runs its normal temp-dir cleanup and exit.
 * - Enforce a 3s hard `process.exit(0)` backstop in case any other handle lingers.
 */
if (typeof process.send === 'function') {
  const childProcess = require('node:child_process');
  const originalSpawn = childProcess.spawn;
  const unclosedDetachedPids = new Set();

  childProcess.spawn = function patchedSpawn(command, args, options) {
    const actualOptions =
      args && !Array.isArray(args) && typeof args === 'object' ? args : options;
    const child = originalSpawn.apply(this, arguments);

    if (process.platform !== 'win32' && actualOptions && actualOptions.detached && child.pid) {
      const pid = child.pid;
      unclosedDetachedPids.add(pid);
      child.once('close', () => {
        unclosedDetachedPids.delete(pid);
      });
    }

    return child;
  };

  let stopHandled = false;
  process.on('message', (message) => {
    if (stopHandled || !message || message.method !== '__stop__') {
      return;
    }
    stopHandled = true;

    setTimeout(() => {
      for (const pid of unclosedDetachedPids) {
        try {
          process.kill(-pid, 'SIGKILL');
        } catch {
          // Process group already exited
        }
      }
    }, 1500).unref();

    setTimeout(() => {
      process.exit(0);
    }, 3000).unref();
  });
}
