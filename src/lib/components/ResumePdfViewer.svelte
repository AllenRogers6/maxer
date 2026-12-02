<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  // Vite's ?url query exposes a default asset URL; the import resolver does not model this transform.
  // oxlint-disable-next-line import/default
  import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

  type Viewport = { width:number; height:number; scale:number; transform:number[] };
  type TextItem = { str:string; width:number; transform:number[] };
  type Page = {
    getViewport(options:{scale:number}):Viewport;
    getTextContent():Promise<{items:Array<TextItem|{type:string}>}>;
    render(options:{canvasContext:CanvasRenderingContext2D;viewport:Viewport;background:string}):{promise:Promise<void>;cancel():void};
  };
  type DocumentProxy = {numPages:number;getPage(page:number):Promise<Page>};
  type LoadingTask = {promise:Promise<DocumentProxy>;destroy():Promise<void>};
  type PdfJs = {GlobalWorkerOptions:{workerSrc:string};getDocument(options:{data:Uint8Array}):LoadingTask};

  export let pdf:Blob|null=null;
  export let onTextClick:((text:string)=>void)|undefined=undefined;

  let container:HTMLDivElement;
  let pagesRoot:HTMLDivElement;
  let pdfDocument:DocumentProxy|null=null;
  let activeTask:LoadingTask|null=null;
  let pendingTask:LoadingTask|null=null;
  let pdfModule:PdfJs|null=null;
  let previousPdf:Blob|null=null;
  let isMounted=false;
  let pages:HTMLElement[]=[];
  let currentPage=1;
  let pageCount=0;
  let zoom=0.82;
  let loading=false;
  let error='';
  let editMode=false;
  let generation=0;
  let renderGeneration=0;
  let isDestroyed=false;
  let renderTasks:Array<{cancel():void}>=[];
  const taskDestructions=new WeakMap<object,Promise<void>>();
  let taskTeardownQueue:Promise<void>=Promise.resolve();

  $: if(pdf!==previousPdf){
    previousPdf=pdf;
    if(isMounted){
      if(pdf) void loadPdf(pdf);
      else void clearDocument();
    }
  }

  onMount(()=>{
    isMounted=true;
    if(pdf) void loadPdf(pdf);
  });

  function destroyTask(task:LoadingTask|null):Promise<void>{
    if(!task)return Promise.resolve();
    const pending=taskDestructions.get(task);
    if(pending)return pending;
    const destruction=Promise.resolve().then(async()=>{
      if(typeof task.destroy==='function')await task.destroy();
      return undefined;
    }).catch(()=>undefined);
    taskDestructions.set(task,destruction);
    return destruction;
  }

  function destroyTasks(tasks:LoadingTask[]):Promise<void>{
    const unique=[...new Set(tasks)];
    const next=taskTeardownQueue.then(async()=>{await Promise.all(unique.map(destroyTask));return undefined;});
    taskTeardownQueue=next.catch(()=>undefined);
    return taskTeardownQueue;
  }

  function cancelRenders(){
    for(const task of renderTasks){try{task.cancel();}catch{continue;}}
    renderTasks=[];
  }

  async function clearDocument(){
    const clearGeneration=++generation;
    renderGeneration+=1;
    cancelRenders();
    pdfDocument=null;
    pages=[];
    pageCount=0;
    pagesRoot?.replaceChildren();
    const tasks=[...new Set([pendingTask,activeTask].filter((task):task is LoadingTask=>Boolean(task)))];
    pendingTask=null;
    activeTask=null;
    await destroyTasks(tasks);
    if(clearGeneration===generation)loading=false;
  }

  async function getPdfJs():Promise<PdfJs>{
    if(!pdfModule){
      const module=await import('pdfjs-dist') as unknown as PdfJs;
      module.GlobalWorkerOptions.workerSrc=pdfWorkerUrl;
      pdfModule=module;
    }
    return pdfModule;
  }

  async function loadPdf(blob:Blob){
    const requestGeneration=++generation;
    loading=true;
    error='';
    try{
      const staleTasks=[...new Set([pendingTask,activeTask].filter((task):task is LoadingTask=>Boolean(task)))];
      pendingTask=null;
      activeTask=null;
      pdfDocument=null;
      renderGeneration+=1;
      cancelRenders();
      await destroyTasks(staleTasks);
      if(requestGeneration!==generation||isDestroyed)return;
      const module=await getPdfJs();
      if(requestGeneration!==generation||isDestroyed)return;
      const data=new Uint8Array(await blob.arrayBuffer());
      if(requestGeneration!==generation||isDestroyed)return;
      const task=module.getDocument({data});
      pendingTask=task;
      let nextDocument:DocumentProxy;
      try{nextDocument=await task.promise;}
      catch(cause){
        if(pendingTask===task)pendingTask=null;
        await destroyTask(task);
        throw cause;
      }
      if(requestGeneration!==generation||isDestroyed){
        if(pendingTask===task)pendingTask=null;
        await destroyTask(task);
        return;
      }
      activeTask=task;
      pendingTask=null;
      pdfDocument=nextDocument;
      pageCount=nextDocument.numPages;
      currentPage=Math.min(Math.max(1,currentPage),pageCount||1);
      await renderPages();
    }catch(cause){
      if(requestGeneration===generation&&!isDestroyed)error=cause instanceof Error?cause.message:'The PDF preview could not be displayed.';
    }finally{
      if(requestGeneration===generation)loading=false;
    }
  }

  function addTextHits(wrapper:HTMLElement,viewport:Viewport,items:Array<TextItem|{type:string}>){
    for(const item of items){
      if(!('str'in item)||!item.str.trim()||item.transform.length<6)continue;
      const m=viewport.transform,t=item.transform;
      const [m0,m1,m2,m3,m4,m5]=m;
      const [t0,t1,t2,t3,t4,t5]=t;
      if (m0===undefined || m1===undefined || m2===undefined || m3===undefined || m4===undefined || m5===undefined ||
          t0===undefined || t1===undefined || t2===undefined || t3===undefined || t4===undefined || t5===undefined) continue;
      const a=m0*t0+m2*t1;
      const b=m1*t0+m3*t1;
      const c=m0*t2+m2*t3;
      const d=m1*t2+m3*t3;
      const x=m0*t4+m2*t5+m4;
      const baseline=m1*t4+m3*t5+m5;
      const fontHeight=Math.max(7,Math.hypot(c,d));
      const width=Math.max(item.width*viewport.scale,item.str.length*fontHeight*.25);
      const hit=window.document.createElement('button');
      hit.type='button';
      hit.className='pdf-text-hit';
      hit.textContent=item.str;
      hit.title='Edit: '+item.str;
      hit.setAttribute('aria-label','Edit PDF text: '+item.str);
      hit.style.left=x.toFixed(2)+'px';
      hit.style.top=(baseline-fontHeight*.92).toFixed(2)+'px';
      hit.style.width=Math.max(8,width).toFixed(2)+'px';
      hit.style.height=Math.max(9,fontHeight*1.25).toFixed(2)+'px';
      hit.style.transformOrigin='left top';
      const angle=Math.atan2(b,a);
      if(Math.abs(angle)>.01)hit.style.transform='rotate('+angle+'rad)';
      hit.addEventListener('click',()=>onTextClick?.(item.str));
      wrapper.append(hit);
    }
  }

  async function renderPages(){
    const doc=pdfDocument;
    if(!doc||!pagesRoot||isDestroyed)return;
    cancelRenders();
    const activeRender=++renderGeneration;
    const restorePage=currentPage;
    const fragment=window.document.createDocumentFragment();
    const nextPages=Array.from({length:doc.numPages},(_unused,index)=>{
      const wrapper=window.document.createElement('article');
      wrapper.className='pdf-page';
      wrapper.setAttribute('aria-label','Page '+(index+1));
      const canvas=window.document.createElement('canvas');
      canvas.className='pdf-page-canvas';
      wrapper.append(canvas);
      fragment.append(wrapper);
      return wrapper;
    });
    const outputScale=Math.max(1,window.devicePixelRatio||1);
    const tasks:Array<{cancel():void}>=[];
    try{
      await Promise.all(nextPages.map(async(wrapper,index)=>{
        const page=await doc.getPage(index+1);
        if(activeRender!==renderGeneration||isDestroyed)return;
        const canvas=wrapper.querySelector('canvas');
        if(!canvas)throw new Error('The browser could not create a PDF preview canvas.');
        const viewport=page.getViewport({scale:zoom});
        const outputViewport=page.getViewport({scale:zoom*outputScale});
        canvas.width=Math.ceil(outputViewport.width);
        canvas.height=Math.ceil(outputViewport.height);
        canvas.style.width=Math.ceil(viewport.width)+'px';
        canvas.style.height=Math.ceil(viewport.height)+'px';
        const context=canvas.getContext('2d',{alpha:false});
        if(!context)throw new Error('The browser could not create a PDF preview canvas.');
        const task=page.render({canvasContext:context,viewport:outputViewport,background:'#FFFFFF'});
        tasks.push(task);
        renderTasks=tasks;
        const [,_text]=await Promise.all([task.promise,page.getTextContent()]);
        if(activeRender===renderGeneration&&!isDestroyed)addTextHits(wrapper,viewport,_text.items);
      }));
      if(activeRender!==renderGeneration||isDestroyed)return;
      pagesRoot.replaceChildren(fragment);
      pages=nextPages;
      pageCount=doc.numPages;
      currentPage=Math.min(restorePage,pageCount||1);
      const selected=pages[currentPage-1];
      if(selected&&container)container.scrollTop=getScrollTop(selected)-12;
    }catch(cause){
      if(activeRender!==renderGeneration||isDestroyed)return;
      throw cause;
    }finally{
      if(activeRender===renderGeneration)renderTasks=[];
    }
  }

  function getScrollTop(element:HTMLElement){
    return element.getBoundingClientRect().top-container.getBoundingClientRect().top+container.scrollTop;
  }

  function updatePageFromScroll(){
    if(!container||!pages.length)return;
    const marker=container.scrollTop+container.clientHeight*.36;
    let visible=1;
    for(let i=0;i<pages.length;i++){
      const page=pages[i];
      if(page && getScrollTop(page)<=marker)visible=i+1;
      else break;
    }
    currentPage=visible;
  }

  function goToPage(page:number){
    const target=pages[page-1];
    if(!target||!container)return;
    currentPage=page;
    container.scrollTo({top:getScrollTop(target)-12,behavior:'smooth'});
  }

  function changeZoom(amount:number){
    zoom=Math.max(.5,Math.min(1.8,Math.round((zoom+amount)*100)/100));
    void renderPages().catch(cause=>{error=cause instanceof Error?cause.message:'The PDF preview could not be rendered.';});
  }

  function fitWidth(){
    const canvas=pages[0]?.querySelector('canvas');
    if(!canvas||!container)return;
    const outputScale=Math.max(1,window.devicePixelRatio||1);
    const intrinsicWidth=canvas.width/outputScale/zoom;
    zoom=Math.max(.5,Math.min(1.8,Math.max(280,container.clientWidth-44)/intrinsicWidth));
    void renderPages().catch(cause=>{error=cause instanceof Error?cause.message:'The PDF preview could not be rendered.';});
  }

  onDestroy(()=>{
    isMounted=false;
    isDestroyed=true;
    generation+=1;
    renderGeneration+=1;
    cancelRenders();
    const pending=pendingTask,active=activeTask;
    pendingTask=null;
    activeTask=null;
    void Promise.all([destroyTask(pending),destroyTask(active)]);
    pdfDocument=null;
    pages=[];
  });
</script>

<div class="pdf-viewer" class:editing={editMode}>
  <div class="pdf-viewer-toolbar">
    <div class="pdf-page-controls">
      <button type="button" aria-label="Previous page" title="Previous page" onclick={()=>goToPage(currentPage-1)} disabled={currentPage<=1}>‹</button>
      <span>Page <strong>{currentPage}</strong> / {pageCount||'—'}</span>
      <button type="button" aria-label="Next page" title="Next page" onclick={()=>goToPage(currentPage+1)} disabled={currentPage>=pageCount}>›</button>
    </div>
    <div class="pdf-zoom-controls">
      <button type="button" aria-label="Zoom out" title="Zoom out" onclick={()=>changeZoom(-.1)} disabled={zoom<=.5}>−</button>
      <span>{Math.round(zoom*100)}%</span>
      <button type="button" aria-label="Zoom in" title="Zoom in" onclick={()=>changeZoom(.1)} disabled={zoom>=1.8}>+</button>
      <button class="fit-width" type="button" onclick={fitWidth}>Fit width</button>
      <button class:edit-active={editMode} class="edit-pdf" type="button" aria-pressed={editMode} onclick={()=>editMode=!editMode}>Edit PDF</button>
    </div>
  </div>
  {#if editMode}<p class="pdf-edit-hint">Select text on the page to edit or delete it. Edits update the resume and exports.</p>{/if}
  <div class="pdf-scroll-region" bind:this={container} onscroll={updatePageFromScroll}>
    <div class="pdf-pages" bind:this={pagesRoot}></div>
    {#if !pdf&&!loading}<div class="pdf-viewer-placeholder">Your resume preview will appear here.</div>{/if}
    {#if loading}<div class="pdf-refresh-indicator" role="status">Updating preview…</div>{/if}
    {#if error}<div class="pdf-viewer-error" role="alert">{error}</div>{/if}
  </div>
</div>

<style>
  .pdf-viewer { min-width: 0; color: var(--mx-text); }
  .pdf-viewer-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: .6rem;
    padding: .55rem .7rem;
    border-bottom: 1px solid var(--mx-border);
    background: var(--mx-surface);
  }
  .pdf-page-controls, .pdf-zoom-controls {
    display: flex;
    align-items: center;
    gap: .35rem;
    color: var(--mx-muted);
    font-size: .8rem;
    white-space: nowrap;
  }
  .pdf-page-controls button, .pdf-zoom-controls button {
    display: grid;
    place-items: center;
    min-width: 44px;
    min-height: 44px;
    border: 1px solid var(--mx-border);
    border-radius: 7px;
    background: var(--mx-surface);
    color: var(--mx-text);
    cursor: pointer;
    font-size: 1rem;
  }
  .pdf-page-controls button:not(:disabled):hover,
  .pdf-zoom-controls button:not(:disabled):hover {
    border-color: var(--mx-accent);
    background: var(--mx-accent-soft);
  }
  .pdf-page-controls button:disabled, .pdf-zoom-controls button:disabled {
    opacity: .35;
    cursor: not-allowed;
  }
  .pdf-zoom-controls > span {
    min-width: 42px;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .pdf-zoom-controls .fit-width, .pdf-zoom-controls .edit-pdf {
    width: auto;
    padding: 0 .55rem;
    font-size: .75rem;
  }
  .pdf-zoom-controls .edit-pdf.edit-active {
    border-color: var(--mx-accent);
    background: var(--mx-accent-soft);
    color: var(--mx-accent-strong);
  }
  .pdf-edit-hint {
    margin: 0;
    padding: .45rem .75rem;
    background: color-mix(in srgb, var(--mx-accent) 8%, var(--mx-surface));
    color: var(--mx-text);
    font-size: .76rem;
  }
  .pdf-scroll-region {
    position: relative;
    height: min(1180px, calc(100vh - 205px));
    min-height: 640px;
    overflow: auto;
    padding: 1rem .65rem;
    background: var(--mx-surface-muted);
    overscroll-behavior: contain;
  }
  .pdf-pages { display: grid; justify-items: center; gap: 1rem; min-width: max-content; }
  :global(.pdf-page) {
    position: relative;
    display: grid;
    justify-items: center;
    padding: 0;
    margin: 0;
    background: #fff;
    box-shadow: var(--mx-shadow);
  }
  :global(.pdf-page-canvas) { display: block; max-width: none; }
  :global(.pdf-text-hit) {
    position: absolute;
    z-index: 1;
    display: block;
    overflow: hidden;
    padding: 0;
    border: 1px solid transparent;
    border-radius: 2px;
    background: transparent;
    color: transparent;
    cursor: default;
    font-size: 0;
    line-height: 1;
    white-space: nowrap;
    opacity: 0;
    pointer-events: none;
  }
  .editing :global(.pdf-text-hit) { cursor: text; opacity: 1; pointer-events: auto; }
  .editing :global(.pdf-text-hit:hover), .editing :global(.pdf-text-hit:focus-visible) {
    border-color: color-mix(in srgb, var(--mx-accent) 75%, transparent);
    background: color-mix(in srgb, var(--mx-accent) 16%, transparent);
    outline: none;
  }
  .pdf-viewer-placeholder {
    display: grid;
    place-items: center;
    min-height: 560px;
    color: var(--mx-muted);
    text-align: center;
  }
  .pdf-refresh-indicator {
    position: sticky;
    top: .5rem;
    z-index: 2;
    width: max-content;
    max-width: 100%;
    margin: 0 auto .6rem;
    padding: .35rem .7rem;
    border: 1px solid var(--mx-border);
    border-radius: 20px;
    background: var(--mx-surface);
    color: var(--mx-text);
    font-size: .75rem;
    box-shadow: var(--mx-shadow-soft);
  }
  .pdf-viewer-error {
    position: sticky;
    bottom: 0;
    margin: .5rem auto 0;
    padding: .65rem;
    border: 1px solid color-mix(in srgb, var(--mx-danger) 30%, var(--mx-border));
    border-radius: 8px;
    background: var(--mx-danger-soft);
    color: var(--mx-danger);
    font-size: .85rem;
  }
  @media (max-width: 680px) {
    .pdf-viewer-toolbar { align-items: flex-start; flex-direction: column; }
    .pdf-scroll-region { min-height: 520px; height: 70vh; }
    .pdf-zoom-controls { flex-wrap: wrap; }
  }
</style>
