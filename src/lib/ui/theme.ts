export type ThemeMode='system'|'light'|'dark';
export type ThemePreset='teal'|'ocean'|'forest'|'violet'|'rose'|'custom';
export interface ThemeColors{accent:string;background:string;surface:string;surfaceMuted:string;text:string;muted:string;border:string}
export interface ThemePreferences{mode:ThemeMode;preset:ThemePreset;custom:ThemeColors}
export const THEME_STORAGE_KEY='maxer-theme-v1';
export const THEME_PRESETS:Record<Exclude<ThemePreset,'custom'>,{name:string;accent:string}>={
 teal:{name:'Teal',accent:'#0D9488'},ocean:{name:'Ocean',accent:'#2563EB'},forest:{name:'Forest',accent:'#23835B'},violet:{name:'Violet',accent:'#7656C8'},rose:{name:'Rose',accent:'#C34F74'}
};
export function defaultThemePreferences():ThemePreferences{return{mode:'system',preset:'teal',custom:{accent:'#0D9488',background:'#F4F7F8',surface:'#FFFFFF',surfaceMuted:'#EDF3F3',text:'#152428',muted:'#52666A',border:'#D9E4E3'}}}
const validHex=(v:unknown):v is string=>typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v);
export function loadThemePreferences(storage?:Pick<Storage,'getItem'>):ThemePreferences{
 const fallback=defaultThemePreferences();
 try{
  const raw=storage?.getItem(THEME_STORAGE_KEY);if(!raw)return fallback;
  const parsed=JSON.parse(raw) as Partial<ThemePreferences>;
  const custom:Partial<ThemeColors>=parsed.custom??{};
  return{mode:parsed.mode==='light'||parsed.mode==='dark'?parsed.mode:'system',preset:parsed.preset&&[...Object.keys(THEME_PRESETS),'custom'].includes(parsed.preset)?parsed.preset:'teal',custom:{
   accent:validHex(custom.accent)?custom.accent:fallback.custom.accent,
   background:validHex(custom.background)?custom.background:fallback.custom.background,
   surface:validHex(custom.surface)?custom.surface:fallback.custom.surface,
   surfaceMuted:validHex(custom.surfaceMuted)?custom.surfaceMuted:fallback.custom.surfaceMuted,
   text:validHex(custom.text)?custom.text:fallback.custom.text,
   muted:validHex(custom.muted)?custom.muted:fallback.custom.muted,
   border:validHex(custom.border)?custom.border:fallback.custom.border
  }};
 }catch{return fallback}
}
export function saveThemePreferences(value:ThemePreferences,storage?:Pick<Storage,'setItem'>):void{try{storage?.setItem(THEME_STORAGE_KEY,JSON.stringify(value))}catch{/* Browser storage can be unavailable. */}}
function accentForeground(hex:string):string{
 const ch=hex.slice(1).match(/.{2}/g)?.map(v=>parseInt(v,16)/255)??[0,0,0];
 const l=ch.map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 return .2126*l[0]!+.7152*l[1]!+.0722*l[2]!>.42?'#102326':'#FFFFFF';
}
export function applyThemePreferences(value:ThemePreferences,systemDark=false,root?:HTMLElement):void{
 const el=root??(typeof document==='undefined'?undefined:document.documentElement);if(!el)return;
 const dark=value.mode==='dark'||(value.mode==='system'&&systemDark);
 const preset=value.preset==='custom'?null:THEME_PRESETS[value.preset];
 const c:ThemeColors=value.preset==='custom'?value.custom:{accent:preset!.accent,background:dark?'#10191D':'#F4F7F8',surface:dark?'#182428':'#FFFFFF',surfaceMuted:dark?'#202F34':'#EDF3F3',text:dark?'#EAF2F2':'#152428',muted:dark?'#B1C1C3':'#52666A',border:dark?'#33454A':'#D9E4E3'};
 const vars:Record<string,string>={'--mx-accent':c.accent,'--mx-accent-foreground':accentForeground(c.accent),'--mx-accent-soft':'color-mix(in srgb,'+c.accent+' 12%,'+c.surface+')','--mx-background':c.background,'--mx-surface':c.surface,'--mx-surface-muted':c.surfaceMuted,'--mx-text':c.text,'--mx-muted':c.muted,'--mx-border':c.border,'--mx-focus':c.accent,'--mx-shadow':dark?'0 12px 36px rgb(0 0 0 / 22%)':'0 10px 32px rgb(25 48 52 / 7%)','--ink':c.text,'--canvas':c.background,'--accent':c.accent,'--line':c.border,'--shadow-card':dark?'0 8px 28px rgb(0 0 0 / 18%)':'0 8px 28px rgb(21 55 51 / 5%)'};
 for(const[key,color]of Object.entries(vars))el.style.setProperty(key,color);
 el.dataset.theme=dark?'dark':'light';el.dataset.themePreset=value.preset;el.style.colorScheme=dark?'dark':'light';
}
