import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { applyPluginCategories } from './categories.js';
import { PLUGIN_PERMISSION_IDS, type PluginPermission } from '#lib/plugins/types.js';
import { loadPluginRuntimeAssets, removeInstalledPluginPackage, syncInstalledPluginPackage } from './plugin-packages.js';
export { PLUGIN_PERMISSION_IDS } from '#lib/plugins/types.js';
export type { PluginPermission };

const now=()=>new Date().toISOString();
export interface PluginRules {
  matchTerms:string[];
  excludeTerms:string[];
  scoreAdjustment:number;
  badge:string;
  categorySlugs:string[];
}
export interface UserPlugin {
  id:string;name:string;version:string;description:string;enabled:boolean;rules:PluginRules;
  sourceCode:string;permissions:PluginPermission[];createdAt:string;updatedAt:string;
}
export interface PluginEffect { scoreAdjustment:number;badges:string[];matchedPlugins:string[];categorySlugs:string[]; }
const EMPTY_RULES:PluginRules={matchTerms:[],excludeTerms:[],scoreAdjustment:0,badge:'',categorySlugs:[]};
let enabledPluginCache:Array<{id:string;name:string;rules:PluginRules}>|null=null;
let enabledPluginRevision='';
let nextPluginRevisionCheck=0;
function enabledPlugins(){
  const client=getDatabase().sqlite;
  const nowMs=Date.now();
  if(enabledPluginCache&&nowMs<nextPluginRevisionCheck)return enabledPluginCache;
  const revision=String(client.pragma('data_version',{simple:true}));
  nextPluginRevisionCheck=nowMs+1000;
  if(enabledPluginCache&&revision===enabledPluginRevision)return enabledPluginCache;
  const rows=client.prepare("SELECT id,name,rules_json AS rulesJson FROM user_plugins WHERE enabled=1 ORDER BY created_at,id").all() as Array<{id:string;name:string;rulesJson:string}>;
  enabledPluginCache=rows.map(row=>({id:row.id,name:row.name,rules:parseRules(row.rulesJson)}));
  enabledPluginRevision=revision;
  return enabledPluginCache;
}
function invalidatePluginCache(){enabledPluginCache=null;enabledPluginRevision='';nextPluginRevisionCheck=0;}

function cleanTerms(value:unknown):string[] {
  if(!Array.isArray(value)) return [];
  return [...new Set(value.filter((entry):entry is string=>typeof entry==='string').map(entry=>entry.trim().toLowerCase()).filter(entry=>entry.length>=2&&entry.length<=60))].slice(0,20);
}
function parseRules(value:string):PluginRules {
  try {
    const parsed=JSON.parse(value) as Record<string,unknown>;
    return {
      matchTerms:cleanTerms(parsed.matchTerms),
      excludeTerms:cleanTerms(parsed.excludeTerms),
      scoreAdjustment:typeof parsed.scoreAdjustment==='number'&&Number.isFinite(parsed.scoreAdjustment)?Math.max(-20,Math.min(20,Math.round(parsed.scoreAdjustment))):0,
      badge:typeof parsed.badge==='string'?parsed.badge.trim().slice(0,32):'',
      categorySlugs:cleanTerms(parsed.categorySlugs).map(value=>value.replace(/[^a-z0-9-]/g,'')).filter(Boolean).slice(0,5)
    };
  } catch { return {...EMPTY_RULES}; }
}
function parsePermissions(value:string):PluginPermission[] {
  try {
    const parsed:unknown=JSON.parse(value);
    if(!Array.isArray(parsed))return [];
    return [...new Set(parsed.filter((entry):entry is PluginPermission=>typeof entry==='string'&&(PLUGIN_PERMISSION_IDS as readonly string[]).includes(entry)))];
  } catch { return []; }
}
function cleanPermissions(value:unknown):PluginPermission[] {
  if(!Array.isArray(value))return [];
  return [...new Set(value.filter((entry):entry is PluginPermission=>typeof entry==='string'&&(PLUGIN_PERMISSION_IDS as readonly string[]).includes(entry)))];
}
function mapPlugin(row:Record<string,unknown>):UserPlugin {
  return {
    id:String(row.id),name:String(row.name),version:String(row.version),description:String(row.description??''),
    enabled:Boolean(row.enabled),rules:parseRules(String(row.rulesJson??'{}')),
    sourceCode:String(row.sourceCode??''),permissions:parsePermissions(String(row.permissionsJson??'[]')),
    createdAt:String(row.createdAt),updatedAt:String(row.updatedAt)
  };
}

export function getUserPluginManifest(id:string):{manifestVersion:1;name:string;version:string;description:string;rules:PluginRules;sourceCode:string;permissions:PluginPermission[]}|null {
  const plugin=listUserPlugins().find(item=>item.id===id);
  return plugin?{
    manifestVersion:1,name:plugin.name,version:plugin.version,description:plugin.description,
    rules:plugin.rules,sourceCode:plugin.sourceCode,permissions:plugin.permissions
  }:null;
}

export function listUserPlugins():UserPlugin[] {
  const rows=getDatabase().sqlite.prepare(`SELECT id,name,version,description,enabled,rules_json AS rulesJson,source_code AS sourceCode,permissions_json AS permissionsJson,created_at AS createdAt,updated_at AS updatedAt
    FROM user_plugins ORDER BY created_at DESC`).all() as Array<Record<string,unknown>>;
  return rows.map(mapPlugin);
}
export function listEnabledCodePlugins():Array<UserPlugin & {assets:Record<string,string>}> {
  return listUserPlugins().filter(plugin=>plugin.enabled&&plugin.sourceCode.trim().length>0)
    .map(plugin=>({...plugin,assets:loadPluginRuntimeAssets(plugin.id)}));
}

export function createUserPlugin(input:{name:string;version:string;description:string;rules:PluginRules;sourceCode?:string;permissions?:PluginPermission[]}):{id:string} {
  const name=input.name.trim(),version=input.version.trim(),description=input.description.trim();
  if(name.length<1||name.length>80)throw new Error('Plugin name must be 1–80 characters.');
  if(!/^[0-9A-Za-z][0-9A-Za-z.+_-]{0,31}$/.test(version))throw new Error('Use a simple version such as 1.0.0.');
  if(description.length>500)throw new Error('Plugin description is too long.');
  const sourceCode=input.sourceCode??'';
  if(Buffer.byteLength(sourceCode,'utf8')>32768)throw new Error('Plugin code must be 32 KB or smaller.');
  const rules=parseRules(JSON.stringify(input.rules));
  const permissions=sourceCode.trim()?cleanPermissions(input.permissions):[];
  if(sourceCode.trim()&&permissions.length===0)throw new Error('Select at least one permission for a code plugin.');
  const id=randomUUID(),time=now();
  getDatabase().sqlite.prepare('INSERT INTO user_plugins(id,name,version,description,enabled,rules_json,source_code,permissions_json,created_at,updated_at) VALUES(?,?,?,?,0,?,?,?,?,?)')
    .run(id,name,version,description,JSON.stringify(rules),sourceCode,JSON.stringify(permissions),time,time);
  invalidatePluginCache();
  return {id};
}
export function updateUserPlugin(id:string,input:{name:string;version:string;description:string;rules:PluginRules;enabled?:boolean;sourceCode?:string;permissions?:PluginPermission[]}):boolean {
  const name=input.name.trim(),version=input.version.trim(),description=input.description.trim();
  if(name.length<1||name.length>80)throw new Error('Plugin name must be 1–80 characters.');
  if(!/^[0-9A-Za-z][0-9A-Za-z.+_-]{0,31}$/.test(version))throw new Error('Use a simple version such as 1.0.0.');
  if(description.length>500)throw new Error('Plugin description is too long.');
  const client=getDatabase().sqlite;
  const current=client.prepare('SELECT source_code AS sourceCode,permissions_json AS permissionsJson FROM user_plugins WHERE id=?').get(id) as {sourceCode:string;permissionsJson:string}|undefined;
  if(!current)return false;
  const sourceCode=input.sourceCode??current.sourceCode;
  if(Buffer.byteLength(sourceCode,'utf8')>32768)throw new Error('Plugin code must be 32 KB or smaller.');
  const currentPermissions=parsePermissions(current.permissionsJson);
  const permissions=sourceCode.trim()?cleanPermissions(input.permissions??currentPermissions):[];
  if(sourceCode.trim()&&permissions.length===0)throw new Error('Select at least one permission for a code plugin.');
  const capabilitiesChanged=JSON.stringify([...permissions].sort())!==JSON.stringify([...currentPermissions].sort());
  const rules=parseRules(JSON.stringify(input.rules)),time=now();
  const enabled=capabilitiesChanged?0:input.enabled===undefined?null:input.enabled?1:0;
  const result=client.prepare(`UPDATE user_plugins SET name=?,version=?,description=?,rules_json=?,source_code=?,permissions_json=?,enabled=COALESCE(?,enabled),updated_at=? WHERE id=?`)
    .run(name,version,description,JSON.stringify(rules),sourceCode,JSON.stringify(permissions),enabled,time,id);
  if(result.changes>0){
    invalidatePluginCache();
    try { syncInstalledPluginPackage(id,{name,version,description,rules,sourceCode,permissions}); }
    catch { /* SQLite remains authoritative if package files cannot be refreshed. */ }
  }
  return result.changes>0;
}
export function setUserPluginEnabled(id:string,enabled:boolean):boolean {
  const result=getDatabase().sqlite.prepare('UPDATE user_plugins SET enabled=?,updated_at=? WHERE id=?').run(enabled?1:0,now(),id);
  if(result.changes>0)invalidatePluginCache();
  return result.changes>0;
}
function assertPluginStorageAccess(pluginId:string):void {
  const row=getDatabase().sqlite.prepare('SELECT enabled,permissions_json AS permissionsJson FROM user_plugins WHERE id=?').get(pluginId) as {enabled:number;permissionsJson:string}|undefined;
  if(!row)throw new Error('Plugin was not found.');
  if(!row.enabled)throw new Error('Enable the plugin before accessing its storage.');
  if(!parsePermissions(row.permissionsJson).includes('storage'))throw new Error('The plugin does not have the storage permission.');
}
function validateStorageKey(key:string):string {
  if(typeof key!=='string'||!/^[A-Za-z0-9._-]{1,80}$/.test(key))throw new Error('Storage keys must use letters, numbers, dots, underscores, or hyphens.');
  return key;
}
export function getUserPluginStorage(pluginId:string,key:string):unknown|null {
  assertPluginStorageAccess(pluginId);
  const row=getDatabase().sqlite.prepare('SELECT value_json AS valueJson FROM user_plugin_storage WHERE plugin_id=? AND storage_key=?')
    .get(pluginId,validateStorageKey(key)) as {valueJson:string}|undefined;
  if(!row)return null;
  try{return JSON.parse(row.valueJson) as unknown;}catch{return null;}
}
export function setUserPluginStorage(pluginId:string,key:string,value:unknown):void {
  assertPluginStorageAccess(pluginId);
  const storageKey=validateStorageKey(key);
  let serialized:string|undefined;
  try{serialized=JSON.stringify(value);}catch{throw new Error('Plugin storage accepts JSON values only.');}
  if(serialized===undefined||Buffer.byteLength(serialized,'utf8')>16384)throw new Error('A stored value must be JSON data of 16 KB or less.');
  const client=getDatabase().sqlite;
  const save=client.transaction(()=>{
    const rows=client.prepare('SELECT value_json AS valueJson FROM user_plugin_storage WHERE plugin_id=? AND storage_key<>?')
      .all(pluginId,storageKey) as Array<{valueJson:string}>;
    const totalBytes=rows.reduce((total,row)=>total+Buffer.byteLength(row.valueJson,'utf8'),0);
    if(totalBytes+Buffer.byteLength(serialized!,'utf8')>65536)throw new Error('A plugin may store up to 64 KB in total.');
    client.prepare(`INSERT INTO user_plugin_storage(plugin_id,storage_key,value_json,updated_at) VALUES(?,?,?,?)
      ON CONFLICT(plugin_id,storage_key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at`)
      .run(pluginId,storageKey,serialized,now());
  });
  save.immediate();
}
export function removeUserPluginStorage(pluginId:string,key:string):boolean {
  assertPluginStorageAccess(pluginId);
  return getDatabase().sqlite.prepare('DELETE FROM user_plugin_storage WHERE plugin_id=? AND storage_key=?')
    .run(pluginId,validateStorageKey(key)).changes>0;
}

export function deleteUserPlugin(id:string):boolean {
  const result=getDatabase().sqlite.prepare('DELETE FROM user_plugins WHERE id=?').run(id);
  if(result.changes>0){
    invalidatePluginCache();
    try { removeInstalledPluginPackage(id); } catch { /* Database deletion must not be rolled back by stale package files. */ }
  }
  return result.changes>0;
}

export function evaluateJobPlugins(job:{id?:string;title:string;employerName:string;descriptionText?:string|null}):PluginEffect {
  const rows=enabledPlugins();
  const text=(job.title+' '+job.employerName+' '+(job.descriptionText??'')).toLowerCase();
  const effect:PluginEffect={scoreAdjustment:0,badges:[],matchedPlugins:[],categorySlugs:[]};
  for(const row of rows){
    const rules=row.rules;
    if(rules.matchTerms.length&&!rules.matchTerms.every(term=>text.includes(term)))continue;
    if(rules.excludeTerms.some(term=>text.includes(term)))continue;
    effect.scoreAdjustment=Math.max(-30,Math.min(30,effect.scoreAdjustment+rules.scoreAdjustment));
    if(rules.badge&&!effect.badges.includes(rules.badge))effect.badges.push(rules.badge);
    effect.matchedPlugins.push(row.name);
    for(const slug of rules.categorySlugs)if(!effect.categorySlugs.includes(slug))effect.categorySlugs.push(slug);
  }
  if(job.id&&effect.categorySlugs.length)applyPluginCategories(job.id,effect.categorySlugs);
  return effect;

}

export function applyPluginsToStoredJobs(limit=20000):void {
  const client=getDatabase().sqlite;
  client.prepare("DELETE FROM job_category_assignments WHERE source='plugin'").run();
  const plugins=enabledPlugins();
  if(!plugins.length)return;
  const rows=client.prepare('SELECT id,title,employer_name AS employerName,description_text AS descriptionText FROM job_postings ORDER BY first_seen_at DESC LIMIT ?')
    .all(Math.max(1,Math.min(limit,20000))) as Array<{id:string;title:string;employerName:string;descriptionText:string|null}>;
  for(const job of rows)evaluateJobPlugins(job);
}

export function pluginRulesTemplate():PluginRules{return {...EMPTY_RULES,matchTerms:[],excludeTerms:[],categorySlugs:[]};}
