<script lang="ts">
  import { onDestroy } from 'svelte';
  import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

  type PdfViewport = { width: number; height: number };
  type PdfPage = {
    getViewport(options: { scale: number }): PdfViewport;
    render(options: {
      canvasContext: CanvasRenderingContext2D;
      viewport: PdfViewport;
      background: string;
    }): { promise: Promise<void> };
  };
  type PdfDocument = {
    numPages: number;
    getPage(pageNumber: number): Promise<PdfPage>;
    destroy(): Promise<void>;
  };
  type PdfJsModule = {
    GlobalWorkerOptions: { workerSrc: string };
    getDocument(options: { data: Uint8Array }): { promise: Promise<PdfDocument> };
  };

  export let pdf: Blob | null = null;

  let container: HTMLDivElement;
  let pagesRoot: HTMLDivElement;
  let pageNodes: HTMLElement[] = [];
  let pdfDocument: PdfDocument | null = null;
  let loadingTask: { destroy: () => Promise<void> } | null = null;
  let pdfModule: PdfJsModule | null = null;
  let previousPdf: Blob | null = null;
  let pageCount = 0;
  let currentPage = 1;
  let zoom = 0.82;
  let loading = false;
  let error = '';
  let documentGeneration = 0;
  let renderGeneration = 0;

  $: if (pdf !== previousPdf) {
    previousPdf = pdf;
    if (pdf) void loadPdf(pdf);
  }

  async function getPdfJs(): Promise<PdfJsModule> {
    if (!pdfModule) {
      const module = await import('pdfjs-dist') as unknown as PdfJsModule;
      module.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
      pdfModule = module;
    }
    return pdfModule;
  }

  async function loadPdf(blob: Blob) {
    const generation = ++documentGeneration;
    loading = true;
    error = '';
    try {
      const module = await getPdfJs();
      const task = module.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
      const taskHandle = task as unknown as { destroy: () => Promise<void> };
      loadingTask = taskHandle;
      const nextDocument = await task.promise;
      if (loadingTask === taskHandle) loadingTask = null;
      if (generation !== documentGeneration) {
        await nextDocument.destroy();
        return;
      }
      const previousDocument = pdfDocument;
      pdfDocument = nextDocument;
      pageCount = nextDocument.numPages;
      currentPage = Math.min(Math.max(1, currentPage), pageCount);
      try {
        await renderPages();
      } finally {
        if (previousDocument) await previousDocument.destroy();
      }
    } catch (cause) {
      if (generation === documentGeneration) {
        error = cause instanceof Error ? cause.message : 'The PDF preview could not be displayed.';
      }
    } finally {
      if (generation === documentGeneration) loading = false;
    }
  }

  async function renderPages() {
    const document = pdfDocument;
    if (!document || !pagesRoot) return;
    const generation = ++renderGeneration;
    const restorePage = currentPage;
    const fragment = window.document.createDocumentFragment();
    const nextPageNodes: HTMLElement[] = [];

    for (let number = 1; number <= document.numPages; number += 1) {
      const wrapper = window.document.createElement('article');
      wrapper.className = 'pdf-page';
      wrapper.setAttribute('aria-label', 'Page ' + number);
      const canvas = window.document.createElement('canvas');
      canvas.className = 'pdf-page-canvas';
      wrapper.append(canvas);
      fragment.append(wrapper);
      nextPageNodes.push(wrapper);
    }

    const outputScale = Math.max(1, window.devicePixelRatio || 1);
    await Promise.all(nextPageNodes.map(async (wrapper, index) => {
      const page = await document.getPage(index + 1);
      if (generation !== renderGeneration) return;
      const canvas = wrapper.querySelector('canvas');
      const context = canvas?.getContext('2d', { alpha: false });
      if (!canvas || !context) throw new Error('The browser could not create a PDF preview canvas.');
      const viewport = page.getViewport({ scale: zoom });
      const outputViewport = page.getViewport({ scale: zoom * outputScale });
      canvas.width = Math.ceil(outputViewport.width);
      canvas.height = Math.ceil(outputViewport.height);
      canvas.style.width = Math.ceil(viewport.width) + 'px';
      canvas.style.height = Math.ceil(viewport.height) + 'px';
      await page.render({
        canvasContext: context,
        viewport: outputViewport,
        background: '#FFFFFF'
      }).promise;
    }));

    if (generation !== renderGeneration) return;
    pagesRoot.replaceChildren(fragment);
    pageNodes = nextPageNodes;
    pageCount = document.numPages;
    currentPage = Math.min(restorePage, pageCount);
    const activePage = pageNodes[currentPage - 1];
    if (activePage) {
      container.scrollTop = getScrollTop(activePage) - 12;
    }
  }

  function getScrollTop(element: HTMLElement): number {
    return element.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop;
  }

  function updatePageFromScroll() {
    if (!container || !pageNodes.length) return;
    const marker = container.scrollTop + container.clientHeight * 0.36;
    let visiblePage = 1;
    for (let index = 0; index < pageNodes.length; index += 1) {
      const top = getScrollTop(pageNodes[index]!);
      if (top <= marker) visiblePage = index + 1;
      else break;
    }
    currentPage = visiblePage;
  }

  function goToPage(page: number) {
    const target = pageNodes[page - 1];
    if (!target || !container) return;
    currentPage = page;
    container.scrollTo({ top: getScrollTop(target) - 12, behavior: 'smooth' });
  }

  function changeZoom(amount: number) {
    zoom = Math.max(0.5, Math.min(1.8, Math.round((zoom + amount) * 100) / 100));
    void renderPages();
  }

  function fitWidth() {
    const canvas = pageNodes[0]?.querySelector('canvas');
    if (!canvas || !container) return;
    const outputScale = Math.max(1, window.devicePixelRatio || 1);
    const intrinsicWidth = canvas.width / outputScale / zoom;
    const availableWidth = Math.max(280, container.clientWidth - 44);
    zoom = Math.max(0.5, Math.min(1.8, availableWidth / intrinsicWidth));
    void renderPages();
  }

  onDestroy(() => {
    documentGeneration += 1;
    renderGeneration += 1;
    if (pdfDocument) void pdfDocument.destroy();
    if (loadingTask) void loadingTask.destroy();
  });
</script>

<div class="pdf-viewer">
  <div class="pdf-viewer-toolbar">
    <div class="pdf-page-controls">
      <button type="button" aria-label="Previous page" title="Previous page" onclick={() => goToPage(currentPage - 1)} disabled={currentPage <= 1}>‹</button>
      <span>Page <strong>{currentPage}</strong> / {pageCount || '—'}</span>
      <button type="button" aria-label="Next page" title="Next page" onclick={() => goToPage(currentPage + 1)} disabled={currentPage >= pageCount}>›</button>
    </div>
    <div class="pdf-zoom-controls">
      <button type="button" aria-label="Zoom out" title="Zoom out" onclick={() => changeZoom(-0.1)} disabled={zoom <= 0.5}>−</button>
      <span>{Math.round(zoom * 100)}%</span>
      <button type="button" aria-label="Zoom in" title="Zoom in" onclick={() => changeZoom(0.1)} disabled={zoom >= 1.8}>+</button>
      <button class="fit-width" type="button" onclick={fitWidth}>Fit width</button>
    </div>
  </div>
  <div class="pdf-scroll-region" bind:this={container} onscroll={updatePageFromScroll}>
    <div class="pdf-pages" bind:this={pagesRoot}></div>
    {#if !pdf && !loading}
      <div class="pdf-viewer-placeholder">Your resume preview will appear here.</div>
    {/if}
    {#if loading}
      <div class="pdf-refresh-indicator" role="status">Updating preview…</div>
    {/if}
    {#if error}
      <div class="pdf-viewer-error" role="alert">{error}</div>
    {/if}
  </div>
</div>

<style>
  .pdf-viewer { min-width: 0; }
  .pdf-viewer-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 0.6rem; padding: 0.55rem 0.7rem; border-bottom: 1px solid var(--border, #d8dee5); background: var(--panel, #fff); }
  .pdf-page-controls, .pdf-zoom-controls { display: flex; align-items: center; gap: 0.35rem; color: var(--muted, #667085); font-size: 0.8rem; white-space: nowrap; }
  .pdf-page-controls button, .pdf-zoom-controls button { display: grid; place-items: center; min-width: 30px; height: 30px; border: 1px solid var(--border, #d8dee5); border-radius: 7px; background: transparent; color: var(--text, #344054); cursor: pointer; font-size: 1rem; }
  .pdf-page-controls button:disabled, .pdf-zoom-controls button:disabled { opacity: 0.35; cursor: not-allowed; }
  .pdf-zoom-controls > span { min-width: 42px; text-align: center; font-variant-numeric: tabular-nums; }
  .pdf-zoom-controls .fit-width { width: auto; padding: 0 0.55rem; font-size: 0.75rem; }
  .pdf-scroll-region { position: relative; height: min(1180px, calc(100vh - 205px)); min-height: 640px; overflow: auto; padding: 1rem 0.65rem; background: #e8eaed; overscroll-behavior: contain; }
  .pdf-pages { display: grid; justify-items: center; gap: 1rem; min-width: max-content; }
  :global(.pdf-page) { display: grid; justify-items: center; padding: 0; margin: 0; background: #fff; box-shadow: 0 2px 9px rgba(15,23,42,.18); }
  :global(.pdf-page-canvas) { display: block; max-width: none; }
  .pdf-viewer-placeholder { display: grid; place-items: center; min-height: 560px; color: #667085; text-align: center; }
  .pdf-refresh-indicator { position: sticky; top: 0.5rem; z-index: 2; width: max-content; max-width: 100%; margin: 0 auto 0.6rem; padding: 0.35rem 0.7rem; border: 1px solid #d0d5dd; border-radius: 20px; background: rgba(255,255,255,.94); color: #475467; font-size: 0.75rem; box-shadow: 0 2px 8px rgba(15,23,42,.08); }
  .pdf-viewer-error { position: sticky; bottom: 0; margin: 0.5rem auto 0; padding: 0.65rem; border: 1px solid #fecdca; border-radius: 8px; background: #fff4f2; color: #b42318; font-size: 0.85rem; }
  @media (max-width: 680px) {
    .pdf-viewer-toolbar { align-items: flex-start; flex-direction: column; }
    .pdf-scroll-region { min-height: 520px; height: 70vh; }
  }
</style>
