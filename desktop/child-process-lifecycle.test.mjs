import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { stopChildProcesses, waitForHttpServer } from './child-process-lifecycle.mjs';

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

test('retries transient provider responses before resolving server readiness', async () => {
  const child = fakeChild();
  let requestCount = 0;
  const request = async () => {
    requestCount += 1;
    return requestCount === 1
      ? new Response('temporarily unavailable', { status: 503 })
      : new Response('ready', { status: 200 });
  };

  await waitForHttpServer('http://127.0.0.1:4173', child, {
    fetchImpl: request,
    timeoutMs: 1_000,
    requestTimeoutMs: 100,
    pollIntervalMs: 1
  });

  assert.equal(requestCount, 2);
});

test('treats a reachable client error response as a ready server', async () => {
  let requestCount = 0;
  const request = async () => {
    requestCount += 1;
    return new Response('not found', { status: 404 });
  };
  await waitForHttpServer('http://127.0.0.1:4173', undefined, {
    fetchImpl: request,
    timeoutMs: 100,
    pollIntervalMs: 1
  });
  assert.equal(requestCount, 1);
});

test('fails immediately when the server child exits before becoming ready', async () => {
  const child = fakeChild();
  child.exitCode = 1;
  let requestCount = 0;
  const request = async () => {
    requestCount += 1;
    return new Response('not found', { status: 404 });
  };

  await assert.rejects(
    waitForHttpServer('http://127.0.0.1:4173', child, { fetchImpl: request }),
    /server exited with code 1/
  );
  assert.equal(requestCount, 0);
});

test('reports a bounded readiness timeout after repeated server errors', async () => {
  let requestCount = 0;
  const request = async () => {
    requestCount += 1;
    return new Response('starting', { status: 503 });
  };
  await assert.rejects(
    waitForHttpServer('http://127.0.0.1:4173', undefined, {
      fetchImpl: request,
      timeoutMs: 12,
      requestTimeoutMs: 5,
      pollIntervalMs: 1
    }),
    /did not become ready within 12 milliseconds.*HTTP 503/
  );
  assert.ok(requestCount > 0);
});

test('stops polling immediately when application shutdown begins', async () => {
  let requestCount = 0;
  const request = async () => {
    requestCount += 1;
    return new Response('ready', { status: 200 });
  };
  await assert.rejects(
    waitForHttpServer('http://127.0.0.1:4173', undefined, {
      fetchImpl: request,
      shouldStop: () => true
    }),
    /Maxer is shutting down/
  );
  assert.equal(requestCount, 0);
});


test('settles shutdown when a spawned child emits an error without an exit event', async () => {
  const child = fakeChild();
  const shutdown = stopChildProcesses([child], { gracePeriodMs: 50 });
  queueMicrotask(() => child.emit('error', new Error('spawn failed')));
  await shutdown;
  assert.deepEqual(child.signals, ['SIGTERM']);
});
