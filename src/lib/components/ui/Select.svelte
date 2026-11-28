<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  interface SelectOption{value:string;label:string;disabled?:boolean}
  export let id='ui-select';
  export let label='';
  export let value='';
  export let options:SelectOption[]=[];
  export let placeholder='Select an option';
  export let disabled=false;
  export let onchange:((value:string)=>void)|undefined=undefined;
  let open=false,activeIndex=-1;
  let root:HTMLDivElement;
  $: selected=options.find(option=>option.value===value);
  function optionId(index:number){return id+'-option-'+index}
  function closeWhenOutside(event:PointerEvent){
    if(open&&root&&event.target instanceof Node&&!root.contains(event.target))open=false;
  }
  function closeWhenFocusLeaves(event:FocusEvent){
    const next=event.relatedTarget;
    if(next instanceof Node&&root?.contains(next))return;
    open=false;
  }
  function openMenu(){
    open=true;
    activeIndex=options.findIndex(option=>option.value===value&&!option.disabled);
    if(activeIndex<0)activeIndex=options.findIndex(option=>!option.disabled);
  }
  function choose(option:SelectOption){if(option.disabled)return;value=option.value;open=false;onchange?.(value)}
  function moveActive(direction:number){
    const enabled=options.map((option,index)=>option.disabled?-1:index).filter(index=>index>=0);
    if(!enabled.length)return;
    const current=enabled.indexOf(activeIndex);
    const next=current<0?(direction>0?0:enabled.length-1):(current+direction+enabled.length)%enabled.length;
    activeIndex=enabled[next]!;
  }
  function handleKeydown(event:KeyboardEvent){
    if(disabled)return;
    if(event.key==='ArrowDown'||event.key==='ArrowUp'){
      event.preventDefault();
      if(!open)openMenu()
      else moveActive(event.key==='ArrowDown'?1:-1);
    }else if((event.key==='Enter'||event.key===' ')&&open){event.preventDefault();const option=options[activeIndex];if(option)choose(option)}
    else if(event.key==='Escape'&&open){event.preventDefault();open=false}
    else if(event.key==='Home'&&open){event.preventDefault();activeIndex=options.findIndex(option=>!option.disabled)}
    else if(event.key==='End'&&open){event.preventDefault();const enabled=options.map((option,index)=>option.disabled?-1:index).filter(index=>index>=0);activeIndex=enabled.at(-1)??-1}
  }
  onMount(()=>{
    document.addEventListener('pointerdown',closeWhenOutside);
    return ()=>document.removeEventListener('pointerdown',closeWhenOutside);
  });
</script>
<div class="ui-select" bind:this={root} onfocusout={closeWhenFocusLeaves}>
  {#if label}<span class="ui-select-label" id={id+'-label'}>{label}</span>{/if}
  <button type="button" role="combobox" class="ui-select-trigger" {disabled} aria-haspopup="listbox" aria-expanded={open} aria-controls={id+'-listbox'} aria-labelledby={label?id+'-label':undefined} aria-label={label?undefined:placeholder} aria-activedescendant={open&&activeIndex>=0?optionId(activeIndex):undefined} onclick={()=>open?open=false:openMenu()} onkeydown={handleKeydown}>
    <span>{selected?.label??placeholder}</span><span class:rotated={open} class="ui-select-chevron" aria-hidden="true"><Icon name="expand_more" size={19} /></span>
  </button>
  {#if open}
    <ul class="ui-select-menu" id={id+'-listbox'} role="listbox" aria-label={label||placeholder}>
      {#each options as option,index (option.value)}
        <li role="presentation"><button id={optionId(index)} type="button" role="option" tabindex="-1" aria-selected={option.value===value} disabled={option.disabled} class:active={index===activeIndex} class:selected={option.value===value} onclick={()=>choose(option)} onmouseenter={()=>activeIndex=index}>{option.label}</button></li>
      {/each}
    </ul>
  {/if}
</div>
<style>
.ui-select{position:relative;display:grid;gap:7px;min-width:0}.ui-select-label{color:var(--mx-text);font-size:13px;font-weight:650}
.ui-select-trigger{display:flex;width:100%;min-height:44px;align-items:center;justify-content:space-between;gap:12px;padding:9px 12px;border:1px solid var(--mx-border);border-radius:var(--mx-radius-control);background:var(--mx-surface);color:var(--mx-text);text-align:left}
.ui-select-trigger:focus-visible{outline:3px solid color-mix(in srgb,var(--mx-focus) 32%,transparent);outline-offset:2px}.ui-select-chevron{display:inline-flex;width:19px;height:19px;flex:0 0 19px;align-items:center;justify-content:center;color:var(--mx-muted);transition:transform var(--mx-motion-fast) var(--mx-ease-standard)}.ui-select-chevron.rotated{transform:rotate(180deg)}
.ui-select-menu{position:absolute;z-index:80;top:calc(100% + 6px);right:0;left:0;max-height:260px;overflow:auto;margin:0;padding:5px;border:1px solid var(--mx-border);border-radius:12px;background:var(--mx-surface);color:var(--mx-text);box-shadow:var(--mx-shadow);list-style:none;animation:ui-menu-in .14s ease-out}
.ui-select-menu li{padding:0}.ui-select-menu li button{display:block;width:100%;padding:9px 10px;border:0;border-radius:7px;background:transparent;color:inherit;cursor:pointer;text-align:left;font:inherit;font-size:13px}.ui-select-menu li button.active,.ui-select-menu li button:hover{background:var(--mx-accent-soft)}.ui-select-menu li button.selected{color:var(--mx-accent);font-weight:750}.ui-select-menu li button:disabled{cursor:not-allowed;opacity:.5}
@keyframes ui-menu-in{from{opacity:0;transform:translateY(-5px)}to{opacity:1;transform:translateY(0)}}
</style>