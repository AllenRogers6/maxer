<script lang="ts">
  import { onMount } from 'svelte';
  // Vite's ?url query exposes a default asset URL; the import resolver does not model this transform.
  // oxlint-disable-next-line import/default
  import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

  type Viewport = { width: number; height: number };
  type PdfPage = {
    getViewport(options: { scale: number }): Viewport;
    render(options: { canvasContext: CanvasRenderingContext2D; viewport: Viewport; background: string }): {
      promise: Promise<void>;
      cancel(): void;
    };
  };
  type PdfDocument = { getPage(page: number): Promise<PdfPage> };
  type LoadingTask = { promise: Promise<PdfDocument>; destroy(): Promise<void> };
  type PdfJs = {
    GlobalWorkerOptions: { workerSrc: string };
    getDocument(options: { data: Uint8Array }): LoadingTask;
  };

  export let src: string;
  let root: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  let status = 'Loading preview…';
  let observer: IntersectionObserver | null = null;
  let activeTask: LoadingTask | null = null;
  let activeRender: { cancel(): void } | null = null;
  let generation = 0;
  let disposed = false;
  const taskDestructions = new WeakMap<object, Promise<void>>();

  function destroyTask(task: LoadingTask | null): Promise<void> {
    if (!task) return Promise.resolve();
    const pending = taskDestructions.get(task);
    if (pending) return pending;
    const destruction = Promise.resolve().then(async () => {
      if (typeof task.destroy === 'function') await task.destroy();
      return undefined;
    }).catch(() => undefined);
    taskDestructions.set(task, destruction);
    return destruction;
  }

  onMount(() => {
    observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        observer?.disconnect();
        void renderPreview();
      }
    }, { rootMargin: '160px' });
    observer.observe(root);
    return () => {
      disposed = true;
      generation += 1;
      observer?.disconnect();
      try { activeRender?.cancel(); } catch { /* The render may already be complete. */ }
      const task = activeTask;
      activeTask = null;
      if (task) void destroyTask(task);
    };
  });

  async function renderPreview() {
    const current = ++generation;
    let task: LoadingTask | null = null;
    try {
      const response = await fetch(src, { headers: { accept: 'application/pdf' } });
      if (!response.ok) throw new Error('Preview unavailable');
      const bytes = new Uint8Array(await (await response.blob()).arrayBuffer());
      if (current !== generation || disposed) return;
      const module = await import('pdfjs-dist') as unknown as PdfJs;
      module.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      task = module.getDocument({ data: bytes });
      activeTask = task;
      const document = await task.promise;
      if (current !== generation || disposed) return;
      const page = await document.getPage(1);
      if (current !== generation || disposed || !canvas) return;
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(212 / base.width, 278 / base.height);
      const viewport = page.getViewport({ scale }) as Viewport;
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Canvas unavailable');
      const render = page.render({ canvasContext: context, viewport, background: '#ffffff' });
      activeRender = render;
      await render.promise;
      if (current === generation && !disposed) status = '';
      if (activeRender === render) activeRender = null;
    } catch {
      if (current === generation && !disposed) status = 'Preview unavailable';
    } finally {
      if (activeTask === task) {
        activeTask = null;
        if (task) await destroyTask(task);
      }
    }
  }
</script>

<div class="resume-thumbnail" bind:this={root}>
  <canvas bind:this={canvas} aria-label="First page resume preview"></canvas>
  {#if status}<span>{status}</span>{/if}
</div>

<style>
  .resume-thumbnail { position: relative; display: grid; place-items: center; width: 100%; min-height: 150px; aspect-ratio: .76; overflow: hidden; background: var(--mx-surface-muted); }
  canvas { display: block; width: 100%; height: auto; max-width: 100%; max-height: 100%; object-fit: contain; background: #fff; box-shadow: var(--mx-shadow-soft); }
  span { position: absolute; inset: auto 4px 7px; color: var(--mx-muted); font-size: .68rem; text-align: center; }
</style>
