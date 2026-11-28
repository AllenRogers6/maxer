import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { stopChildProcesses } from './child-process-lifecycle.mjs';

function fakeChild(onKill = () => undefined) {
  const child = new EventEmitter();
  child.exitCode = null;
  child.signals = [];
  child.kill = (signal) => {
    child.signals.push(signal);
    onKill(child, signal);
    return true;
  };
  return child;
}

test('gracefully stops running children and waits for their exit events', async () => {
  const child = fakeChild((process, signal) => {
    if (signal === 'SIGTERM') {
      queueMicrotask(() => {
        process.exitCode = 0;
        process.emit('exit', 0, null);
      });
    }
  });

  await stopChildProcesses([child], { gracePeriodMs: 50 });
  assert.deepEqual(child.signals, ['SIGTERM']);
  assert.equal(child.exitCode, 0);
});

test('force-kills a child that ignores SIGTERM after the grace period', async () => {
  const child = fakeChild((process, signal) => {
    if (signal === 'SIGKILL') {
      process.exitCode = 137;
      process.emit('exit', null, 'SIGKILL');
    }
  });

  await stopChildProcesses([child], { gracePeriodMs: 5 });
  assert.deepEqual(child.signals, ['SIGTERM', 'SIGKILL']);
  assert.equal(child.exitCode, 137);
});

test('does not signal exited children and continues when one child rejects SIGTERM', async () => {
  const exited = fakeChild();
  exited.exitCode = 0;

  const broken = fakeChild((_process, signal) => {
    if (signal === 'SIGTERM') throw new Error('signal delivery failed');
  });
  const healthy = fakeChild((process, signal) => {
    if (signal === 'SIGTERM') {
      queueMicrotask(() => {
        process.exitCode = 0;
        process.emit('exit', 0, null);
      });
    }
  });

  const shutdown = stopChildProcesses([exited, broken, healthy], { gracePeriodMs: 5 });
  await shutdown;
  assert.deepEqual(exited.signals, []);
  assert.deepEqual(broken.signals, ['SIGTERM', 'SIGKILL']);
  assert.deepEqual(healthy.signals, ['SIGTERM']);
});

test('deduplicates repeated child references during shutdown', async () => {
  const child = fakeChild((process, signal) => {
    if (signal === 'SIGTERM') {
      queueMicrotask(() => {
        process.exitCode = 0;
        process.emit('exit', 0, null);
      });
    }
  });

  await stopChildProcesses([child, child], { gracePeriodMs: 50 });
  assert.deepEqual(child.signals, ['SIGTERM']);
});
