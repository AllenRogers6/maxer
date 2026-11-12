export interface InterfacePreferences{animations:boolean;suggestedSearches:boolean}
export const INTERFACE_STORAGE_KEY='maxer-interface-preferences-v1';
export function defaultInterfacePreferences(reducedMotion=false):InterfacePreferences{return{animations:!reducedMotion,suggestedSearches:true}}
export function loadInterfacePreferences(storage?:Pick<Storage,'getItem'>,reducedMotion=false):InterfacePreferences{
 const fallback=defaultInterfacePreferences(reducedMotion);
 try{const raw=storage?.getItem(INTERFACE_STORAGE_KEY),legacy=storage?.getItem('maxer-animations');if(!raw)return{animations:legacy==null?fallback.animations:legacy==='on',suggestedSearches:true};const v=JSON.parse(raw)as Partial<InterfacePreferences>;return{animations:typeof v.animations==='boolean'?v.animations:legacy==null?fallback.animations:legacy==='on',suggestedSearches:typeof v.suggestedSearches==='boolean'?v.suggestedSearches:true}}catch{return fallback}
}
export function saveInterfacePreferences(v:InterfacePreferences,storage?:Pick<Storage,'setItem'>):void{try{storage?.setItem(INTERFACE_STORAGE_KEY,JSON.stringify(v));storage?.setItem('maxer-animations',v.animations?'on':'off')}catch{/* Keep the in-memory preference. */}}
export function applyMotionPreference(enabled:boolean,root?:HTMLElement):void{const el=root??(typeof document==='undefined'?undefined:document.documentElement);if(el)el.dataset.motion=enabled?'on':'off'}
