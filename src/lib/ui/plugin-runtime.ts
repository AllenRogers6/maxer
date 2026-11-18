import { writable } from 'svelte/store';
import type { PluginJobDecoration, PluginPageContribution } from '#lib/plugins/types.js';

export const pluginPages = writable<PluginPageContribution[]>([]);

interface PluginRuntimeBridge {
  emitEvent(name: string, payload: unknown): void;
  runHook(name: string, payload: unknown): Promise<PluginJobDecoration>;
}

let bridge: PluginRuntimeBridge | null = null;
const queuedEvents: Array<{ name: string; payload: unknown }> = [];
const queuedHooks: Array<{ name: string; payload: unknown; resolve: (value: PluginJobDecoration) => void }> = [];
const emptyDecoration = (): PluginJobDecoration => ({ badges: [], scoreAdjustment: 0 });

export function setPluginRuntimeBridge(next: PluginRuntimeBridge | null): void {
  bridge = next;
  if (!next) return;
  for (const event of queuedEvents.splice(0)) next.emitEvent(event.name, event.payload);
  for (const hook of queuedHooks.splice(0)) {
    void next.runHook(hook.name, hook.payload).then(hook.resolve).catch(() => hook.resolve(emptyDecoration()));
  }
}

export function emitPluginEvent(name: string, payload: unknown): void {
  if (bridge) {
    bridge.emitEvent(name, payload);
    return;
  }
  if (queuedEvents.length < 50) queuedEvents.push({ name, payload });
}

export function runPluginHook(name: string, payload: unknown): Promise<PluginJobDecoration> {
  if (typeof window === 'undefined') return Promise.resolve(emptyDecoration());
  if (bridge) return bridge.runHook(name, payload).catch(() => emptyDecoration());
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      const index = queuedHooks.findIndex((item) => item.resolve === wrappedResolve);
      if (index >= 0) queuedHooks.splice(index, 1);
      resolve(emptyDecoration());
    }, 1500);
    const wrappedResolve = (value: PluginJobDecoration) => {
      window.clearTimeout(timer);
      resolve(value);
    };
    queuedHooks.push({ name, payload, resolve: wrappedResolve });
  });
}
