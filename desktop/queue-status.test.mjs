import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { getQueueAttentionChanges } from './queue-status.mjs';

test('does not notify for the initial queue-status snapshot', () => {
  assert.deepEqual(
    getQueueAttentionChanges(
      { pausedCount: 0, uncertainCount: 0 },
      { pausedCount: 3, uncertainCount: 2 },
      false
    ),
    []
  );
});

test('notifies when paused items increase independently', () => {
  assert.deepEqual(
    getQueueAttentionChanges(
      { pausedCount: 2, uncertainCount: 1 },
      { pausedCount: 4, uncertainCount: 1 }
    ),
    ['2 newly paused']
  );
});

test('notifies when uncertain items increase independently', () => {
  assert.deepEqual(
    getQueueAttentionChanges(
      { pausedCount: 2, uncertainCount: 1 },
      { pausedCount: 1, uncertainCount: 3 }
    ),
    ['2 uncertain']
  );
});

test('reports both new paused and uncertain items without reporting decreases', () => {
  assert.deepEqual(
    getQueueAttentionChanges(
      { pausedCount: 3, uncertainCount: 2 },
      { pausedCount: 1, uncertainCount: 4 }
    ),
    ['2 uncertain']
  );
  assert.deepEqual(
    getQueueAttentionChanges(
      { pausedCount: 1, uncertainCount: 1 },
      { pausedCount: 2, uncertainCount: 3 }
    ),
    ['1 newly paused', '2 uncertain']
  );
});

test('ships a valid PNG tray icon', () => {
  const icon = readFileSync(new URL('./maxer-tray.png', import.meta.url));
  assert.deepEqual([...icon.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(icon.length > 100);
});
