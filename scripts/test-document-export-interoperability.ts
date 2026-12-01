import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildResumeDocumentBlocks, renderDocumentDocx, renderDocumentPdf } from '../src/lib/server/document-rendering.js';

function run(command: string, args: string[], env: NodeJS.ProcessEnv, includeStderr = false): string {
  const result = spawnSync(command, args, { encoding: 'utf8', env, timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
  if (result.error) throw new Error(command + ' is unavailable: ' + result.error.message);
  if (result.status !== 0) throw new Error(command + ' failed (' + result.status + '): ' + (result.stderr || result.stdout).slice(0, 4000));
  return includeStderr ? [result.stdout, result.stderr].filter(Boolean).join('\n') : result.stdout ?? '';
}

const root = mkdtempSync(join(tmpdir(), 'maxer-document-interop-'));
const output = join(root, 'output');
const profile = join(root, 'libreoffice-profile');
mkdirSync(output, { recursive: true });
const env = { ...process.env, HOME: root, SAL_USE_VCLPLUGIN: 'gen' };
const resume = {
  fullName: 'Zoë Müller Яна Παπαδοπούλου 李雷 山田太郎 김민수 😀 😂 ❤️ 🚀 🎉 👩‍💻 👨‍👩‍👧‍👦 1️⃣ 🇺🇸 👍🏽 🫫 🫹 🫺 🫌 🫝 🛙 🪋 🪌 🪍',
  email: 'zoe@example.com',
  phone: '+1 612-555-0100',
  location: 'Minneapolis, MN',
  targetTitle: 'Customer Support Specialist',
  targetEmployer: 'Northstar Support',
  summary: 'Customer support specialist with experience resolving customer issues, documenting outcomes, and maintaining accurate records.',
  skills: 'Customer service\nMicrosoft Excel\nTicketing systems\nScheduling',
  experience: [
    'Customer Support Specialist - Northstar Support',
    '2023 - Present',
    ...Array.from({ length: 42 }, (_, index) =>
      '• Resolved support request ' + (index + 1) + ' and documented customer outcomes using ticketing workflows.'
    )
  ].join('\n'),
  education: 'Bachelor of Arts - Northstar University',
  certifications: 'Customer Service Certificate',
  projects: 'External ATS extraction marker: QZ-2036',
  volunteerExperience: '',
  awards: '',
  languages: ''
};

try {
  const blocks = buildResumeDocumentBlocks(resume);
  const pdfPath = join(root, 'resume.pdf');
  const docxPath = join(root, 'resume.docx');
  writeFileSync(pdfPath, renderDocumentPdf(blocks, 'Resume interoperability', 'ats'));
  writeFileSync(docxPath, renderDocumentDocx(blocks, 'Resume interoperability', 'ats'));
  const libreOfficeOutput = run('soffice', [
    '--headless',
    '-env:UserInstallation=' + pathToFileURL(profile).href,
    '--convert-to', 'pdf',
    '--outdir', output,
    docxPath
  ], env, true);
  const convertedPdf = join(output, 'resume.pdf');
  if (!existsSync(convertedPdf)) {
    throw new Error('LibreOffice did not produce a PDF from the generated DOCX. Output: ' +
      (libreOfficeOutput.slice(0, 4000) || 'No stdout or stderr was emitted.'));
  }
  if (libreOfficeOutput.trim()) process.stdout.write('LibreOffice: ' + libreOfficeOutput.trim() + '\\n');
  const emojiImages = run('pdfimages', ['-list', pdfPath], env);
  const imageRows = emojiImages.split(/\r?\n/).filter(line => /\bimage\s+128\s+128\s+rgb\b/i.test(line));
  const alphaRows = emojiImages.split(/\r?\n/).filter(line => /\bsmask\s+128\s+128\s+gray\b/i.test(line));
  if (imageRows.length < 19 || alphaRows.length < 19) {
    throw new Error('The direct PDF did not retain every Emoji 18 color tile and its 128-pixel alpha mask.');
  }
  const directText = run('pdftotext', ['-layout', pdfPath, '-'], env);
  const docxText = run('pdftotext', ['-layout', convertedPdf, '-'], env);
  for (const [format, text] of [['PDF', directText], ['DOCX via LibreOffice', docxText]] as const) {
    for (const marker of ['Zoë Müller', 'Яна', 'Παπαδοπούλου', '李雷', '山田太郎', '김민수', '😀', '🚀', '🎉', '👩‍💻', '👨‍👩‍👧‍👦', '🫫', '🪌', '🪍', '1️⃣', '🇺🇸', '👍🏽', 'Customer Support Specialist', 'QZ-2036', 'Resolved support request 42']) {
      if (!text.includes(marker)) throw new Error(format + ' text extraction missed required content: ' + marker);
    }
  }
  const directPages = Number(/Pages:\s+(\d+)/.exec(run('pdfinfo', [pdfPath], env))?.[1] ?? 0);
  const docxPages = Number(/Pages:\s+(\d+)/.exec(run('pdfinfo', [convertedPdf], env))?.[1] ?? 0);
  if (directPages < 2 || docxPages < 2) throw new Error('The long resume did not remain multi-page in both PDF renderers.');
  process.stdout.write('Document interoperability passed: Maxer PDF=' + directPages +
    ' page(s), LibreOffice DOCX conversion=' + docxPages + ' page(s), required text markers extracted.\n');
} finally {
  rmSync(root, { recursive: true, force: true });
}
