import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';

const now = () => new Date().toISOString();

export interface CategoryItem {
  id: string;
  slug: string;
  name: string;
  color: string;
  isBuiltin: boolean;
  jobCount: number;
  userAssignedCount: number;
}

const BUILTIN_CATEGORIES = [
  { slug: 'software-development', name: 'Software Development', color: '#2563EB', terms: ['software engineer','software developer','frontend','front-end','backend','back-end','full stack','full-stack','web developer','mobile developer','ios developer','android developer','qa engineer','test automation','devops','site reliability','sre'] },
  { slug: 'it-support', name: 'IT & Technical Support', color: '#0D9488', terms: ['help desk','helpdesk','it support','desktop support','technical support','systems administrator','system administrator','network administrator','it technician','service desk'] },
  { slug: 'cybersecurity', name: 'Cybersecurity', color: '#7C3AED', terms: ['cybersecurity','security analyst','security engineer','soc analyst','penetration tester','incident response','threat hunter','information security','vulnerability'] },
  { slug: 'data-analytics', name: 'Data & Analytics', color: '#0F766E', terms: ['data analyst','data scientist','data engineer','business intelligence','bi developer','analytics engineer','machine learning','artificial intelligence',' ai ','statistician'] },
  { slug: 'engineering', name: 'Engineering', color: '#475569', terms: ['mechanical engineer','electrical engineer','civil engineer','industrial engineer','manufacturing engineer','quality engineer','process engineer','systems engineer'] },
  { slug: 'healthcare', name: 'Healthcare', color: '#DC6478', terms: ['nurse','rn ','lpn','medical assistant','patient care','pharmacy','clinical','caregiver','dental assistant','radiology','physical therapist','occupational therapist'] },
  { slug: 'customer-support', name: 'Customer Support', color: '#0D9488', terms: ['customer service','customer support','client support','customer success','call center','contact center','support representative','help center'] },
  { slug: 'sales', name: 'Sales', color: '#B45309', terms: ['sales representative','account executive','sales associate','business development','sales development','sdr','bdr','account manager'] },
  { slug: 'marketing', name: 'Marketing & Communications', color: '#C24173', terms: ['marketing','communications','social media','seo','content strategist','brand manager','public relations','copywriter'] },
  { slug: 'finance-accounting', name: 'Finance & Accounting', color: '#15803D', terms: ['accountant','bookkeeper','accounts payable','accounts receivable','financial analyst','payroll','auditor','tax associate'] },
  { slug: 'operations-logistics', name: 'Operations & Logistics', color: '#64748B', terms: ['operations','logistics','supply chain','warehouse','inventory','dispatch','shipping','receiving','procurement','production coordinator'] },
  { slug: 'skilled-trades', name: 'Skilled Trades', color: '#A16207', terms: ['electrician','plumber','hvac','welder','machinist','maintenance technician','carpenter','mechanic','installer','industrial maintenance'] },
  { slug: 'education', name: 'Education', color: '#4F46E5', terms: ['teacher','tutor','instructor','educator','teaching assistant','school counselor','curriculum','trainer'] },
  { slug: 'administrative', name: 'Administrative', color: '#64748B', terms: ['administrative assistant','executive assistant','office manager','data entry','receptionist','coordinator','scheduler','clerical'] },
  { slug: 'design-creative', name: 'Design & Creative', color: '#A855F7', terms: ['graphic designer','ux designer','ui designer','product designer','visual designer','video editor','photographer','creative director'] },
  { slug: 'human-resources', name: 'Human Resources', color: '#DB2777', terms: ['human resources','hr generalist','recruiter','talent acquisition','people operations','benefits specialist','hr coordinator'] },
  { slug: 'retail-hospitality', name: 'Retail & Hospitality', color: '#EA580C', terms: ['retail associate','cashier','store manager','restaurant','server','bartender','hotel','front desk','food service','barista'] },
  { slug: 'other-emerging', name: 'Other & Emerging Roles', color: '#64748B', terms: [] }
] as const;

export function getCategorySlugsForText(value:string):string[] {
  const normalized=' '+value.toLowerCase().replace(/[^a-z0-9+#.]+/g,' ').trim()+' ';
  const matched=matchCategory(value,'').map(item=>item.slug).filter(slug=>slug!=='other-emerging');
  for(const category of BUILTIN_CATEGORIES){
    const aliases=[category.name,category.slug.replace(/-/g,' ')];
    if(aliases.some(alias=>{
      const term=' '+alias.toLowerCase().replace(/[^a-z0-9+#.]+/g,' ').trim()+' ';
      return term.length>5&&normalized.includes(term);
    })&&!matched.includes(category.slug))matched.push(category.slug);
  }
  return matched;
}

export function ensureBuiltinCategories(): void {
  const client = getDatabase().sqlite;
  const insert = client.prepare(`INSERT INTO job_categories (id,slug,name,color,is_builtin,created_at,updated_at)
    VALUES (?,?,?,?,1,?,?) ON CONFLICT(slug) DO UPDATE SET
    name=excluded.name,color=excluded.color,is_builtin=1,updated_at=excluded.updated_at`);
  const time = now();
  client.transaction(() => {
    for (const category of BUILTIN_CATEGORIES) {
      insert.run(randomUUID(), category.slug, category.name, category.color, time, time);
    }
  })();
}

function matchCategory(title: string, description: string): Array<{slug:string; confidence:number}> {
  const text = (' ' + (title + ' ' + description).toLowerCase().replace(/[^a-z0-9+#.]+/g, ' ') + ' ');
  const matches = BUILTIN_CATEGORIES.filter((category) => category.terms.length && category.terms.some((term) => text.includes(term.toLowerCase())))
    .map((category) => ({ slug: category.slug, confidence: category.slug === 'other-emerging' ? 25 : 80 }))
    .slice(0, 3);
  return matches.length ? matches : [{ slug: 'other-emerging', confidence: 35 }];
}

export function classifyStoredJobs(limit = 10000): void {
  ensureBuiltinCategories();
  const client = getDatabase().sqlite;
  const rows = client.prepare(`SELECT j.id,j.title,j.description_text AS descriptionText FROM job_postings j
    WHERE NOT EXISTS (SELECT 1 FROM job_category_assignments a WHERE a.job_posting_id=j.id AND a.source='system')
    ORDER BY j.first_seen_at DESC LIMIT ?`).all(Math.max(1, Math.min(limit, 20000))) as Array<{id:string;title:string;descriptionText:string|null}>;
  const findCategory = client.prepare('SELECT id FROM job_categories WHERE slug = ?');
  const insert = client.prepare(`INSERT INTO job_category_assignments (id,job_posting_id,category_id,source,confidence,created_at)
    VALUES (?,?,?,'system',?,?) ON CONFLICT(job_posting_id,category_id) DO UPDATE SET
    confidence=CASE WHEN job_category_assignments.source='system' THEN excluded.confidence ELSE job_category_assignments.confidence END`);
  const time = now();
  client.transaction(() => {
    for (const job of rows) {
      for (const match of matchCategory(job.title, job.descriptionText ?? '')) {
        const category = findCategory.get(match.slug) as {id:string}|undefined;
        if (category) insert.run(randomUUID(), job.id, category.id, match.confidence, time);
      }
    }
  })();
}

export function listCategories(): CategoryItem[] {
  ensureBuiltinCategories();
  classifyStoredJobs(20000);
  const rows = getDatabase().sqlite.prepare(`SELECT c.id,c.slug,c.name,c.color,c.is_builtin AS isBuiltin,
    COUNT(DISTINCT a.job_posting_id) AS jobCount,
    COUNT(DISTINCT CASE WHEN a.source='user' THEN a.job_posting_id END) AS userAssignedCount
    FROM job_categories c LEFT JOIN job_category_assignments a ON a.category_id=c.id
    GROUP BY c.id ORDER BY c.is_builtin DESC,c.name COLLATE NOCASE`).all() as CategoryItem[];
  return rows.map((row) => ({ ...row, isBuiltin: Boolean(row.isBuiltin), jobCount: Number(row.jobCount), userAssignedCount: Number(row.userAssignedCount) }));
}

export function createCategory(input: { name:string;color:string }): {id:string} {
  const name=input.name.trim();
  if (name.length < 1 || name.length > 60) throw new Error('Category names must be 1–60 characters.');
  if (!/^#[0-9a-f]{6}$/i.test(input.color)) throw new Error('Choose a valid six-digit color.');
  ensureBuiltinCategories();
  const base=name.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,48);
  if (!base) throw new Error('Category name must contain a letter or number.');
  const id=randomUUID(), time=now(), slug=base+'-'+id.slice(0,6);
  getDatabase().sqlite.prepare('INSERT INTO job_categories (id,slug,name,color,is_builtin,created_at,updated_at) VALUES (?,?,?,?,0,?,?)')
    .run(id,slug,name,input.color,time,time);
  return {id};
}

export function updateCategory(id:string,input:{name:string;color:string}):boolean {
  if (!/^#[0-9a-f]{6}$/i.test(input.color)) throw new Error('Choose a valid six-digit color.');
  const name=input.name.trim();
  if (name.length<1||name.length>60) throw new Error('Category names must be 1–60 characters.');
  const result=getDatabase().sqlite.prepare('UPDATE job_categories SET name=?,color=?,updated_at=? WHERE id=? AND is_builtin=0').run(name,input.color,now(),id);
  return result.changes>0;
}

export function deleteCategory(id:string):boolean {
  const result=getDatabase().sqlite.prepare('DELETE FROM job_categories WHERE id=? AND is_builtin=0').run(id);
  return result.changes>0;
}

export function getJobCategoryIds(jobId:string,customOnly=false):string[] {
  return (getDatabase().sqlite.prepare(`SELECT a.category_id AS categoryId FROM job_category_assignments a JOIN job_categories c ON c.id=a.category_id WHERE a.job_posting_id=? AND (?=0 OR c.is_builtin=0) ORDER BY a.source DESC`).all(jobId,customOnly?1:0) as Array<{categoryId:string}>).map(row=>row.categoryId);
}

export function setUserJobCategories(jobId:string,categoryIds:string[]):boolean {
  const client=getDatabase().sqlite;
  if (!client.prepare('SELECT 1 FROM job_postings WHERE id=?').get(jobId)) return false;
  const unique=[...new Set(categoryIds)].slice(0,12);
  if (unique.length) {
    const placeholders=unique.map(()=>'?').join(',');
    const found=client.prepare('SELECT COUNT(*) AS count FROM job_categories WHERE is_builtin=0 AND id IN ('+placeholders+')').get(...unique) as {count:number};
    if(found.count!==unique.length) throw new Error('Only custom categories can be manually assigned. Built-in categories are suggested automatically.');
  }
  const insert=client.prepare(`INSERT INTO job_category_assignments(id,job_posting_id,category_id,source,confidence,created_at)
    VALUES(?,?,?,'user',100,?) ON CONFLICT(job_posting_id,category_id) DO UPDATE SET source='user',confidence=100`);
  const time=now();
  client.transaction(()=>{
    client.prepare("DELETE FROM job_category_assignments WHERE job_posting_id=? AND source='user'").run(jobId);
    for(const id of unique) insert.run(randomUUID(),jobId,id,time);
  })();
  return true;
}

export function applyPluginCategories(jobId:string,slugs:string[]):void {
  if (!slugs.length) return;
  const client=getDatabase().sqlite;
  const insert=client.prepare(`INSERT INTO job_category_assignments(id,job_posting_id,category_id,source,confidence,created_at)
    SELECT ?,?,?, 'plugin',85,? WHERE 1
    ON CONFLICT(job_posting_id,category_id) DO NOTHING`);
  const find=client.prepare('SELECT id FROM job_categories WHERE slug=?');
  const time=now();
  client.transaction(()=>{
    for(const slug of [...new Set(slugs)].slice(0,5)){
      const category=find.get(slug) as {id:string}|undefined;
      if(category) insert.run(randomUUID(),jobId,category.id,time);
    }
  })();
}
