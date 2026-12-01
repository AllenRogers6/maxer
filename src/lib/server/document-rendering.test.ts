import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inflateRawSync } from 'node:zlib';
import { createDocumentDownload } from './document-export.js';
import { buildResumeDocumentBlocks, CV_TEMPLATES, isPdfCjkLocale, renderDocumentDocx, renderDocumentPdf, renderDocumentText, type DocumentBlock } from './document-rendering.js';
import { extractResumeText } from './resume-parsing.js';

function readDocxEntry(archive: Buffer, wanted: string): string {
  let offset = 0;
  while (offset + 30 < archive.length && archive.readUInt32LE(offset) === 0x04034b50) {
    const method = archive.readUInt16LE(offset + 8);
    const compressedSize = archive.readUInt32LE(offset + 18);
    const nameLength = archive.readUInt16LE(offset + 26);
    const extraLength = archive.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const name = archive.subarray(nameStart, nameStart + nameLength).toString('utf8');
    const dataStart = nameStart + nameLength + extraLength;
    const compressed = archive.subarray(dataStart, dataStart + compressedSize);
    if (name === wanted) {
      if (method === 0) return compressed.toString('utf8');
      if (method === 8) return inflateRawSync(compressed).toString('utf8');
    }
    offset = dataStart + compressedSize;
  }
  throw new Error('DOCX entry not found: ' + wanted);
}

const exportGolden = JSON.parse(readFileSync(
  new URL('./fixtures/resume-export.golden.json', import.meta.url),
  'utf8'
)) as {
  title: string;
  template: 'ats';
  requiredSummary: string;
  requiredExperience: string;
  expectedText: string;
  blocks: DocumentBlock[];
};

describe('shared document rendering and export', () => {
  it('renders saved section and contact icons into every resume export format', () => {
    const content = {
      fullName: 'Jordan Taylor', email: 'jordan@example.com', phone: '612-555-0100', location: 'Minneapolis, MN',
      targetTitle: '', targetEmployer: '', summary: 'Customer support professional.',
      skills: 'Customer service', experience: '', education: 'High School Diploma',
      certifications: '', projects: '', volunteerExperience: '', awards: '', languages: '',
      linkedinUrl: '', portfolioUrl: '', githubUrl: '', otherLinks: ''
    };
    const design = {
      sectionIcons: { summary: 'insights' },
      contactIcons: { email: 'mail', phone: 'call', location: 'location_on' }
    };
    const blocks = buildResumeDocumentBlocks(content, [
      { id: 'summary', title: 'Professional Summary', visible: true },
      { id: 'skills', title: 'Skills', visible: false }
    ], design);
    expect(blocks).toContainEqual({ type: 'heading', text: '📈  Professional Summary' });
    expect(blocks.some((block) => block.type === 'link' && block.text.startsWith('✉️  Email:'))).toBe(true);
    expect(blocks.some((block) => block.type === 'link' && block.text.startsWith('📞  Phone:'))).toBe(true);
    expect(blocks.some((block) => block.type === 'subtitle' && block.text.startsWith('📍  '))).toBe(true);
    const plainText = renderDocumentText(blocks);
    expect(plainText).toContain('📈  PROFESSIONAL SUMMARY');
    expect(plainText).toContain('✉️  Email: jordan@example.com');
    const docx = renderDocumentDocx(blocks, 'Icon resume');
    expect(readDocxEntry(docx, 'word/document.xml')).toContain('📈');
    expect(renderDocumentPdf(blocks, 'Icon resume').toString('latin1')).toContain('/Subtype /Type0');
  });

  it('renders every first-class academic CV template for PDF and DOCX', () => {
    const blocks: DocumentBlock[] = [
      { type: 'title', text: 'Jordan Taylor, Ph.D.' },
      { type: 'subtitle', text: 'Department of History · Example University · ORCID' },
      { type: 'heading', text: 'Education and Academic Qualifications' },
      { type: 'paragraph', text: 'Ph.D. in History · Example University · 2025' },
      { type: 'heading', text: 'Selected Publications' },
      { type: 'paragraph', text: 'Taylor, J. (2025). A documented research contribution.' }
    ];

    for (const template of CV_TEMPLATES) {
      const pdf = renderDocumentPdf(blocks, 'Academic curriculum vitae', template.id).toString('latin1');
      expect(pdf).toContain('%PDF-1.7');
      expect(pdf).toContain(template.id === 'international'
        ? '/MediaBox [0 0 595.28 841.89]'
        : '/MediaBox [0 0 612 792]');

      const docx = renderDocumentDocx(blocks, 'Academic curriculum vitae', template.id);
      const documentXml = readDocxEntry(docx, 'word/document.xml');
      expect(documentXml).toContain('Jordan Taylor');
      expect(documentXml).toContain('Selected Publications');
      const requiredMarkers = ['Jordan Taylor', 'Selected Publications'];
      if (template.id === 'international') requiredMarkers.push('<w:pgSz w:w="11906" w:h="16838"/>');
      if (template.id === 'comprehensive') requiredMarkers.push(
        '01  Education and Academic Qualifications',
        '02  Selected Publications'
      );
      for (const marker of requiredMarkers) expect(documentXml).toContain(marker);
    }
  });

  it('renders TXT from document blocks and omits empty sections', async () => {
    const blocks: DocumentBlock[] = [
      { type: 'title', text: 'Jordan Taylor' },
      { type: 'heading', text: 'Professional Summary' },
      { type: 'paragraph', text: 'Customer service professional.' },
      { type: 'heading', text: '' },
      { type: 'paragraph', text: '' },
      { type: 'bullet', text: 'Scheduling' }
    ];
    expect(renderDocumentText(blocks)).toBe(
      'Jordan Taylor\n\nPROFESSIONAL SUMMARY\n\nCustomer service professional.\n\n•  Scheduling\n'
    );
    const response = createDocumentDownload('txt', 'Müller-Łukasz-Resume', 'Resume', 'stale independent text', blocks);
    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain('Customer service professional.');
    expect(text).not.toContain('stale independent text');
    expect(response.headers.get('content-length')).toBe(String(Buffer.byteLength(text, 'utf8')));
    expect(response.headers.get('content-disposition')).toContain('filename="Muller-Lukasz-Resume.txt"');
    expect(response.headers.get('content-disposition')).toContain("filename*=UTF-8''M%C3%BCller-%C5%81ukasz-Resume.txt");
  });

  it('preserves every block across PDF pagination with embedded Unicode fonts', async () => {
    const blocks: DocumentBlock[] = Array.from({ length: 70 }, (_, index) => ({
      type: 'paragraph' as const,
      text: 'ENTRY-' + index + ' ' + 'Relevant work and customer support experience '.repeat(6)
    }));
    blocks.push({ type: 'paragraph', text: 'TAIL-SENTINEL-LAST-BLOCK' });
    blocks.push({ type: 'paragraph', text: 'Unicode extraction also keeps both lines.\nThis is the second line.' });
    const pdf = renderDocumentPdf(blocks, 'Pagination test');
    const source = pdf.toString('latin1');
    expect(source).toContain('%PDF-1.7');
    expect(source).toContain(' rg');
    expect(source).toContain('/Subtype /Type0');
    expect(source).toContain('/FontFile2');
    expect(source).toContain('/ToUnicode');
    expect((source.match(/\/Type \/Page \/Parent/g) ?? []).length).toBeGreaterThan(1);
    const extracted = await extractResumeText('application/pdf', pdf);
    expect(extracted.characterCount).toBeGreaterThan(15000);
  }, 30000);

  it('writes real DOCX numbering and clickable web, email, and phone links', () => {
    const blocks: DocumentBlock[] = [
      { type: 'bullet', text: 'Reviewed customer records.' },
      { type: 'link', text: 'Portfolio: https://example.com', url: 'https://example.com' },
      { type: 'link', text: 'Email: jordan@example.com', url: 'mailto:jordan@example.com' },
      { type: 'link', text: 'Phone: +1 612-555-0100', url: 'tel:+1 612-555-0100' },
      { type: 'link', text: 'Unsafe: javascript:alert(1)', url: 'javascript:alert(1)' }
    ];
    const pdf = renderDocumentPdf(blocks, 'Link test').toString('latin1');
    expect(pdf).toContain('/Subtype /Link');
    expect(pdf).toContain('https://example.com');
    expect(pdf).toContain('mailto:jordan@example.com');
    expect(pdf).toContain('tel:+16125550100');
    expect(pdf).not.toContain('javascript:alert');
    const docx = renderDocumentDocx(blocks, 'Link test');
    const documentXml = readDocxEntry(docx, 'word/document.xml');
    const relsXml = readDocxEntry(docx, 'word/_rels/document.xml.rels');
    const numberingXml = readDocxEntry(docx, 'word/numbering.xml');
    expect(documentXml).toContain('<w:numPr>');
    expect(documentXml).toContain('<w:hyperlink r:id=');
    expect(relsXml).toContain('Target="https://example.com/"');
    expect(relsXml).toContain('Target="mailto:jordan@example.com"');
    expect(relsXml).toContain('Target="tel:+16125550100"');
    expect(relsXml).not.toContain('javascript:alert');
    expect(numberingXml).toContain('<w:numFmt w:val="bullet"/>');
  });

  it('keeps roles and dates structured and centered in the executive template', () => {
    const blocks = buildResumeDocumentBlocks({
      fullName: 'Jordan Taylor', email: 'jordan@example.com', phone: '612-555-0100', location: 'Minneapolis, MN',
      targetTitle: 'Customer Support Associate', targetEmployer: 'Example Co',
      summary: 'Customer service professional with retail experience.',
      skills: 'Customer service\nMicrosoft Excel',
      experience: 'Retail Associate - Northstar Market\n2022 - Present\n• Assisted customers and processed transactions.',
      education: 'High School Diploma', certifications: 'CPR and First Aid',
      projects: '', volunteerExperience: '', awards: '', languages: ''
    });
    expect(blocks.some((block) => block.type === 'role' && block.text.includes('Retail Associate'))).toBe(true);
    expect(blocks.some((block) => block.type === 'date' && block.text === '2022 - Present')).toBe(true);
    const executive = renderDocumentDocx(blocks, 'Executive resume', 'executive');
    expect(readDocxEntry(executive, 'word/styles.xml')).toContain('<w:jc w:val="center"/>');
    const pdf = renderDocumentPdf(blocks, 'Executive resume', 'executive').toString('latin1');
    expect(pdf).toContain('BT /F2 26 Tf');
  });

  it('orders, hides, renames, and adds resume sections in the selected configuration', () => {
    const content = {
      fullName: 'Jordan Taylor', email: 'jordan@example.com', phone: '612-555-0100', location: 'Minneapolis, MN',
      targetTitle: '', targetEmployer: '', summary: 'A concise professional summary.',
      skills: 'Customer service\nMicrosoft Excel',
      experience: 'Retail Associate - Northstar Market\n2022 - Present\n• Assisted customers.',
      education: 'High School Diploma', certifications: 'CPR and First Aid',
      projects: 'Built a customer tracking spreadsheet.', volunteerExperience: '',
      awards: '', languages: '', linkedinUrl: '', portfolioUrl: '', githubUrl: '', otherLinks: ''
    };
    const blocks = buildResumeDocumentBlocks(content, [
      { id: 'projects', title: 'Selected Projects', visible: true },
      { id: 'skills', title: 'Core Skills', visible: false },
      { id: 'custom-community', title: 'Community Work', visible: true, content: 'Organized a neighborhood donation drive.' },
      { id: 'summary', title: 'Profile', visible: true },
      { id: 'experience', title: 'Experience', visible: true }
    ]);
    const headings = blocks.filter((block) => block.type === 'heading').map((block) => block.text);
    expect(headings).toEqual(['Selected Projects', 'Community Work', 'Profile', 'Experience']);
    expect(blocks.some((block) => block.text.includes('Microsoft Excel'))).toBe(false);
    expect(blocks.some((block) => block.text.includes('neighborhood donation drive'))).toBe(true);
  });

  it('applies custom typography, spacing, alignment, margins, and colors to PDF and DOCX', () => {
    const blocks = buildResumeDocumentBlocks({
      fullName: 'Jordan Taylor', email: 'jordan@example.com', phone: '612-555-0100', location: 'Minneapolis, MN',
      targetTitle: '', targetEmployer: '', summary: 'Customer service professional.',
      skills: 'Customer service\nMicrosoft Excel', experience: '', education: 'High School Diploma',
      certifications: '', projects: '', volunteerExperience: '', awards: '', languages: '',
      linkedinUrl: '', portfolioUrl: '', githubUrl: '', otherLinks: ''
    });
    blocks.push({ type: 'date', text: '2022 - Present' }, { type: 'bullet', text: 'Maintained accurate inventory records.' });
    const design = {
      accentColor: '#123456', titleColor: '#654321', bodyColor: '#112233',
      bodySize: 11, headingSize: 13, margin: 60, spacing: 'relaxed' as const,
      titleAlignment: 'center' as const, headingAlignment: 'right' as const,
      dateAlignment: 'left' as const, bulletStyle: 'arrow' as const,
      bulletIndent: 14, sectionSpacing: 16, headingRule: true
    };
    const pdf = renderDocumentPdf(blocks, 'Custom design', 'ats', undefined, design).toString('latin1');
    expect(pdf).toContain('0.071 0.204 0.337 rg');
    expect(pdf).toContain('0.396 0.263 0.129 rg');
    expect(pdf).toContain('BT /F2 13 Tf');
    const docx = renderDocumentDocx(blocks, 'Custom design', 'ats', design);
    const styles = readDocxEntry(docx, 'word/styles.xml');
    const documentXml = readDocxEntry(docx, 'word/document.xml');
    expect(styles).toContain('w:color w:val="123456"');
    expect(styles).toContain('w:color w:val="654321"');
    expect(styles).toContain('w:sz w:val="22"');
    expect(documentXml).toContain('<w:pgMar w:top="1200"');
    expect(styles).toContain('<w:jc w:val="center"/>');
    expect(styles).toContain('<w:jc w:val="right"/>');
    expect(styles).toContain('<w:jc w:val="left"/>');
    expect(styles).toContain('w:before="320"');
    expect(readDocxEntry(docx, 'word/numbering.xml')).toContain('<w:lvlText w:val="›"/>');
    expect(documentXml).toContain('<w:ind w:left="560" w:hanging="280"/>');
  });

  it('applies page size, header treatments, heading case, and optional page numbering', () => {
    const blocks: DocumentBlock[] = [
      { type: 'title', text: 'Jordan Taylor' },
      { type: 'heading', text: 'Professional Summary' },
      { type: 'paragraph', text: 'A concise professional summary.' }
    ];
    const design = {
      titleSize: 30,
      subtitleSize: 10,
      pageSize: 'a4' as const,
      headerStyle: 'banner' as const,
      headingCase: 'title' as const,
      lineSpacing: 1.7,
      paragraphSpacing: 8,
      showPageNumbers: false
    };
    const pdf = renderDocumentPdf(blocks, 'Custom layout', 'ats', undefined, design).toString('latin1');
    expect(pdf).toContain('/MediaBox [0 0 595.28 841.89]');
    expect(pdf).toContain(' re f');
    expect(pdf).not.toContain('Page 1');
    const docx = renderDocumentDocx(blocks, 'Custom layout', 'ats', design);
    const documentXml = readDocxEntry(docx, 'word/document.xml');
    const stylesXml = readDocxEntry(docx, 'word/styles.xml');
    expect(documentXml).toContain('<w:pgSz w:w="11906" w:h="16838"/>');
    expect(documentXml).toContain('Professional Summary');
    expect(stylesXml).toContain('w:sz w:val="60"');
    expect(stylesXml).toContain('w:fill="');
  });

  it('round-trips essential resume text through generated PDF and DOCX extraction', async () => {
    const blocks = buildResumeDocumentBlocks({
      fullName: 'Zoë Müller Яна 李雷 김민수', email: 'jordan@example.com', phone: '612-555-0100', location: 'Minneapolis, MN',
      targetTitle: 'Customer Support Associate', targetEmployer: 'Example Co',
      summary: 'Customer service professional with retail experience. Παπαδοπούλου 山田太郎 😀 🚀 🎉 👩‍💻 1️⃣ 🇺🇸 👍🏽',
      skills: 'Customer service\nMicrosoft Excel',
      experience: 'Retail Associate - Northstar Market\n2022 - Present\n• Assisted customers and processed transactions.',
      education: 'High School Diploma - Northstar High School', certifications: 'CPR and First Aid',
      projects: 'Built a stock-tracking spreadsheet for weekly counts.',
      volunteerExperience: 'Organized monthly community food drives.',
      awards: 'Recognized for reliable customer service.',
      languages: 'English and Spanish',
      linkedinUrl: 'https://www.linkedin.com/in/jordan-taylor',
      portfolioUrl: 'https://jordan.example.com',
      githubUrl: 'https://github.com/jordantaylor',
      otherLinks: 'Blog — https://blog.example.com'
    });
    const pdf = await extractResumeText('application/pdf', renderDocumentPdf(blocks, 'Round-trip resume', 'ats'));
    const docx = await extractResumeText('application/vnd.openxmlformats-officedocument.wordprocessingml.document', renderDocumentDocx(blocks, 'Round-trip resume', 'ats'));
    expect(pdf.profile.fullName).toContain('Яна');
    expect(pdf.profile.fullName).toContain('李雷');
    expect(pdf.profile.fullName).toContain('김민수');
    for (const marker of ['Παπαδοπούλου', '山田太郎', '😀', '🚀', '🎉', '👩‍💻', '1️⃣', '🇺🇸', '👍🏽']) {
      expect(pdf.profile.summary).toContain(marker);
    }
    expect(pdf.profile.summary).toContain('Customer service professional');
    expect(pdf.profile.experience).toContain('Assisted customers');
    expect(pdf.profile.projects).toContain('stock-tracking spreadsheet');
    expect(pdf.profile.volunteerExperience).toContain('community food drives');
    expect(pdf.profile.awards).toContain('reliable customer service');
    expect(pdf.profile.languages).toContain('English and Spanish');
    expect(pdf.profile.linkedinUrl).toContain('linkedin.com/in/jordan-taylor');
    expect(pdf.profile.portfolioUrl).toContain('jordan.example.com');
    expect(pdf.profile.githubUrl).toContain('github.com/jordantaylor');
    expect(pdf.profile.otherLinks).toContain('blog.example.com');
    expect(docx.profile.fullName).toContain('Яна');
    expect(docx.profile.fullName).toContain('李雷');
    expect(docx.profile.fullName).toContain('김민수');
    for (const marker of ['Παπαδοπούλου', '山田太郎', '😀', '🚀', '🎉', '👩‍💻', '1️⃣', '🇺🇸', '👍🏽']) {
      expect(docx.profile.summary).toContain(marker);
    }
    expect(docx.profile.summary).toContain('Customer service professional');
    expect(docx.profile.experience).toContain('Assisted customers');
    expect(docx.profile.projects).toContain('stock-tracking spreadsheet');
    expect(docx.profile.volunteerExperience).toContain('community food drives');
    expect(docx.profile.awards).toContain('reliable customer service');
    expect(docx.profile.languages).toContain('English and Spanish');
    expect(docx.profile.linkedinUrl).toContain('linkedin.com/in/jordan-taylor');
    expect(docx.profile.portfolioUrl).toContain('jordan.example.com');
    expect(docx.profile.githubUrl).toContain('github.com/jordantaylor');
    expect(docx.profile.otherLinks).toContain('blog.example.com');
  }, 30000);

  it('embeds regional CJK fonts and shaped color emoji images with extractable Unicode text', async () => {
    const name = 'Яна Παπαδοπούλου 李雷 山田太郎 김민수 𠀋 😀 😂 ❤️ 🚀 🎉 👩‍💻 👨‍👩‍👧‍👦 1️⃣ 🇺🇸 👍🏽 🫫 🫹 🫺 🫌 🫝 🛙 🪋 🪌 🪍';
    const pdf = renderDocumentPdf([
      { type: 'title', text: 'Müller' },
      { type: 'heading', text: 'Professional Summary' },
      { type: 'paragraph', text: name }
    ], 'Unicode résumé title');
    const source = pdf.toString('latin1');
    expect(source).toContain('/Subtype /Type0');
    expect(source).toContain('/FontFile2');
    expect(source).toContain('/ToUnicode');
    expect(source).toContain('D83DDC69200DD83DDCBB');
    expect(source).toContain('D83DDC68200DD83DDC69200DD83DDC67200DD83DDC66');
    expect(source).toContain('NotoSansCJKSC-Regular');
    expect(source).toContain('NotoSansCJKKR-Regular');
    expect(source).toContain('NotoEmoji-Regular');
    expect(source).toContain('/Subtype /Image');
    expect(source).toContain('/ColorSpace /DeviceRGB');
    expect(source).toContain('/SMask');
    expect(source).toContain('/XObject <<');
    expect((source.match(/\/Subtype \/Image/g) ?? []).length).toBeGreaterThanOrEqual(38);
    const extracted = await extractResumeText('application/pdf', pdf);
    expect(extracted.profile.fullName).toContain('Müller');
    for (const marker of ['Яна', 'Παπαδοπούλου', '李雷', '山田太郎', '김민수', '𠀋', '😀', '😂', '🚀', '🎉', '👩‍💻', '👨‍👩‍👧‍👦', '1️⃣', '🫫', '🫹', '🫺', '🫌', '🫝', '🛙', '🪋', '🪌', '🪍', '🇺🇸', '👍🏽']) {
      expect(extracted.profile.summary).toContain(marker);
    }
    expect(() => renderDocumentPdf([{ type: 'title', text: String.fromCodePoint(0x10ffff) }], 'Unsupported Unicode')).toThrow(/cannot represent/);
  }, 30000);

  it('embeds Box Drawing glyphs in PDF exports and preserves their Unicode text', async () => {
    const boxDrawing = '╔══════════╦══════════╗\n║ Experience ║ Education ║\n╚══════════╩══════════╝';
    const pdf = renderDocumentPdf([
      { type: 'heading', text: 'Professional Summary' },
      { type: 'paragraph', text: boxDrawing }
    ], 'Box drawing export');
    const source = pdf.toString('latin1');
    expect(source).toContain('/BaseFont /NotoSansCJKSC-Regular');
    const extracted = await extractResumeText('application/pdf', pdf);
    expect(extracted.profile.summary).toContain(boxDrawing);
  }, 30000);

  it('accepts only supported explicit CJK locale overrides', () => {
    for (const locale of ['ja', 'ko', 'zh-Hans', 'zh-Hant']) {
      expect(isPdfCjkLocale(locale)).toBe(true);
    }
    for (const locale of ['auto', 'zh', 'jp', 'en', '']) {
      expect(isPdfCjkLocale(locale)).toBe(false);
    }
  });

  it('selects Japanese, Simplified Chinese, Traditional Chinese, and Korean CJK forms', () => {
    const cases = [
      { text: '日本語の履歴書', locale: 'ja', face: 'NotoSansCJKJP-Regular' },
      { text: '简体中文简历', locale: 'zh-Hans', face: 'NotoSansCJKSC-Regular' },
      { text: '繁體中文與臺灣', locale: 'zh-Hant', face: 'NotoSansCJKTC-Regular' },
      { text: '한국어 이력서', locale: 'ko', face: 'NotoSansCJKKR-Regular' }
    ] as const;
    for (const item of cases) {
      const explicit = renderDocumentPdf([{ type: 'title', text: item.text }], 'Regional CJK', 'ats', item.locale).toString('latin1');
      const inferred = renderDocumentPdf([{ type: 'title', text: item.text }], 'Regional CJK', 'ats').toString('latin1');
      expect(explicit).toContain('/BaseFont /' + item.face);
      expect(inferred).toContain('/BaseFont /' + item.face);
    }
    const ambiguousHan = '中文简历';
    const simplified = renderDocumentPdf([{ type: 'title', text: ambiguousHan }], 'Regional CJK', 'ats', 'zh-Hans').toString('latin1');
    const traditional = renderDocumentPdf([{ type: 'title', text: ambiguousHan }], 'Regional CJK', 'ats', 'zh-Hant').toString('latin1');
    expect(simplified).toContain('/BaseFont /NotoSansCJKSC-Regular');
    expect(traditional).toContain('/BaseFont /NotoSansCJKTC-Regular');
  }, 60000);

  it('keeps Unicode in DOCX XML and configures a common font and language', () => {
    const docx = renderDocumentDocx([{ type: 'title', text: 'Müller 李' }], 'Unicode document');
    const documentXml = readDocxEntry(docx, 'word/document.xml');
    const stylesXml = readDocxEntry(docx, 'word/styles.xml');
    expect(documentXml).toContain('Müller 李');
    expect(stylesXml).toContain('w:ascii="Arial"');
    expect(stylesXml).toContain('w:lang w:val="en-US"');
  });
  it('matches the checked-in resume export golden file across PDF and DOCX', async () => {
    expect(renderDocumentText(exportGolden.blocks)).toBe(exportGolden.expectedText);

    const pdfBytes = renderDocumentPdf(exportGolden.blocks, exportGolden.title, exportGolden.template);
    const docxBytes = renderDocumentDocx(exportGolden.blocks, exportGolden.title, exportGolden.template);
    const [pdf, docx] = await Promise.all([
      extractResumeText('application/pdf', pdfBytes),
      extractResumeText('application/vnd.openxmlformats-officedocument.wordprocessingml.document', docxBytes)
    ]);

    for (const [format, parsed] of [['PDF', pdf], ['DOCX', docx]] as const) {
      expect(parsed.profile.summary).toContain(exportGolden.requiredSummary);
      expect(parsed.profile.experience).toContain(exportGolden.requiredExperience);
    }

    const pdfSource = pdfBytes.toString('latin1');
    expect(pdfSource).toContain('/Subtype /Link');
    expect(pdfSource).toContain('https://example.com');
    const documentXml = readDocxEntry(docxBytes, 'word/document.xml');
    expect(documentXml).toContain('<w:numPr>');
    expect(documentXml).toContain('<w:hyperlink r:id=');
    expect(readDocxEntry(docxBytes, 'word/_rels/document.xml.rels')).toContain('Target="https://example.com/"');
  }, 30000);

  it('renders the five additional Resume Studio designs distinctly in PDF and DOCX', () => {
    const blocks = [
      { type: 'title' as const, text: 'Jordan Taylor' },
      { type: 'subtitle' as const, text: 'Minneapolis, MN · jordan@example.com' },
      { type: 'heading' as const, text: 'Professional Summary' },
      { type: 'paragraph' as const, text: 'Customer support professional with documented service experience.' },
      { type: 'heading' as const, text: 'Work Experience' },
      { type: 'role' as const, text: 'Support Associate — Example Company' },
      { type: 'date' as const, text: '2022 - Present' },
      { type: 'bullet' as const, text: 'Resolved customer requests and maintained accurate records.' }
    ];
    const templates = ['sidebar', 'minimal', 'serif', 'bold', 'timeline'] as const;
    const pdfOutputs = templates.map((template) => renderDocumentPdf(blocks, 'Jordan Taylor Resume', template));
    const docxOutputs = templates.map((template) => renderDocumentDocx(blocks, 'Jordan Taylor Resume', template));
    expect(new Set(pdfOutputs.map((value) => value.toString('base64'))).size).toBe(5);
    expect(new Set(docxOutputs.map((value) => value.toString('base64'))).size).toBe(5);
    expect(pdfOutputs[0]!.toString('latin1')).toContain('0 0 14 792.00 re f');
    expect(pdfOutputs[4]!.toString('latin1')).toContain(' RG 1 w ');
    expect(readDocxEntry(docxOutputs[1]!, 'word/styles.xml')).toContain('w:before="');
    expect(readDocxEntry(docxOutputs[2]!, 'word/styles.xml')).toContain('w:ascii="Georgia"');
    expect(readDocxEntry(docxOutputs[3]!, 'word/styles.xml')).toContain('<w:shd');
    expect(readDocxEntry(docxOutputs[4]!, 'word/styles.xml')).toContain('w:sz="18"');
  });


  it('renders custom canvas page patterns, structures, frames, and section styles in PDF and DOCX', () => {
    const blocks: DocumentBlock[] = [
      { type: 'title', text: 'Jordan Taylor' },
      { type: 'subtitle', text: 'Minneapolis · jordan@example.com' },
      { type: 'heading', text: 'Professional Summary' },
      { type: 'paragraph', text: 'A concise professional summary.' },
      { type: 'heading', text: 'Work Experience' },
      { type: 'paragraph', text: 'Customer support associate.' }
    ];
    const design = {
      accentColor: '#3147A8',
      titleColor: '#17172E',
      bodyColor: '#292A3D',
      pageBackgroundColor: '#FCFCFF',
      pagePattern: 'crosshatch' as const,
      patternColor: '#DCE2F5',
      pageFrame: 'double' as const,
      frameColor: '#7282BD',
      frameWidth: 2,
      structure: 'right-rail' as const,
      sectionStyle: 'filled' as const,
      sectionBackgroundColor: '#3730A3'
    };
    const pdf = renderDocumentPdf(blocks, 'Custom canvas', 'custom', undefined, design).toString('latin1');
    expect(pdf).toContain('/MediaBox [0 0 612 792]');
    expect(pdf).toContain('0.863 0.886 0.961 RG 0.35 w');
    expect(pdf).toContain('594.00 0 18 792.00 re f');
    expect(pdf).toContain(' re S');
    expect(pdf).toContain('0.216 0.188 0.639 rg');

    const docx = renderDocumentDocx(blocks, 'Custom canvas', 'custom', design);
    const documentXml = readDocxEntry(docx, 'word/document.xml');
    const stylesXml = readDocxEntry(docx, 'word/styles.xml');
    expect(documentXml).toContain('<w:background w:color="FCFCFF"/>');
    expect(documentXml).toContain('<w:pgBorders');
    expect(documentXml).toContain('w:val="double"');
    expect(stylesXml).toContain('w:val="cross"');
    expect(stylesXml).toContain('w:fill="3730A3"');
  });

});
