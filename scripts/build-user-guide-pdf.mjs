/**
 * Generates docs/USER_GUIDE.pdf from docs/USER_GUIDE.md with a clickable Table of Contents
 * using headless Chrome/Edge (--print-to-pdf).
 *
 * Usage: npm run docs:pdf
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const mdPath = join(root, 'docs', 'USER_GUIDE.md');
const pdfPath = join(root, 'docs', 'USER_GUIDE.pdf');

function findBrowserExecutable() {
  const candidates = [
    process.env['CHROME_PATH'],
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

function slugifyHeading(text) {
  return text
    .toLowerCase()
    .replace(/[`*_~]/g, '')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderInline(text) {
  let out = escapeHtml(text);
  // Inline code
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  // Markdown links [label](href)
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  // Bold
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Italic
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return out;
}

function markdownToHtml(md) {
  const lines = md.split(/\r?\n/);
  const html = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i += 1;
      continue;
    }

    if (/^---+$/.test(line.trim())) {
      html.push('<hr />');
      i += 1;
      continue;
    }

    // Headings
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const rawText = headingMatch[2].trim();
      const id = slugifyHeading(rawText);
      html.push(`<h${level} id="${id}">${renderInline(rawText)}</h${level}>`);
      i += 1;
      continue;
    }

    // Blockquote
    if (line.startsWith('>')) {
      const quoteLines = [];
      while (i < lines.length && lines[i].startsWith('>')) {
        quoteLines.push(lines[i].replace(/^>\s?/, ''));
        i += 1;
      }
      html.push(`<blockquote class="callout">${quoteLines.map((l) => `<p>${renderInline(l)}</p>`).join('')}</blockquote>`);
      continue;
    }

    // Table
    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|/.test(lines[i + 1])) {
      const parseRow = (rowLine) =>
        rowLine
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((cell) => cell.trim());

      const headers = parseRow(line);
      i += 2; // skip header + separator
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(parseRow(lines[i]));
        i += 1;
      }
      html.push('<table><thead><tr>');
      for (const h of headers) html.push(`<th>${renderInline(h)}</th>`);
      html.push('</tr></thead><tbody>');
      for (const r of rows) {
        html.push('<tr>');
        for (const cell of r) html.push(`<td>${renderInline(cell)}</td>`);
        html.push('</tr>');
      }
      html.push('</tbody></table>');
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(line)) {
      const isToc = html.length > 0 && html[html.length - 1].includes('id="table-of-contents"');
      html.push(isToc ? '<ol class="toc-list">' : '<ol>');
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        const itemText = lines[i].replace(/^\d+\.\s+/, '');
        html.push(`<li>${renderInline(itemText)}</li>`);
        i += 1;
      }
      html.push('</ol>');
      continue;
    }

    // Unordered list
    if (/^[-*]\s+/.test(line)) {
      html.push('<ul>');
      while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
        const itemText = lines[i].replace(/^[-*]\s+/, '');
        html.push(`<li>${renderInline(itemText)}</li>`);
        i += 1;
      }
      html.push('</ul>');
      continue;
    }

    // Paragraph
    const paraLines = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,3}\s|>|---+$|\d+\.\s|[-*]\s)/.test(lines[i]) &&
      !(lines[i].includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|/.test(lines[i + 1]))
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    html.push(`<p>${renderInline(paraLines.join(' '))}</p>`);
  }

  return html.join('\n');
}

const browser = findBrowserExecutable();
if (!browser) {
  console.error('Could not find Chrome or Edge executable to render PDF.');
  process.exit(1);
}

const md = readFileSync(mdPath, 'utf8');
const bodyHtml = markdownToHtml(md);

const fullHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>World Weaver — Complete User Guide &amp; Tutorial</title>
<style>
  @page {
    size: letter;
    margin: 0.65in 0.7in 0.7in 0.7in;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    font-size: 10.5pt;
    line-height: 1.55;
    color: #2c241b;
    background: #ffffff;
  }
  h1 {
    font-family: Georgia, "Times New Roman", serif;
    font-size: 22pt;
    color: #2c241b;
    margin: 0 0 8pt 0;
    padding-bottom: 8pt;
    border-bottom: 2px solid #8c6239;
  }
  h2 {
    font-family: Georgia, "Times New Roman", serif;
    font-size: 14pt;
    color: #2c241b;
    margin: 18pt 0 6pt 0;
    padding-top: 4pt;
    page-break-after: avoid;
  }
  h3 {
    font-family: Georgia, "Times New Roman", serif;
    font-size: 11.5pt;
    color: #5a422b;
    margin: 12pt 0 4pt 0;
    page-break-after: avoid;
  }
  p { margin: 0 0 7pt 0; }
  hr {
    border: none;
    border-top: 1px solid #ded4c3;
    margin: 12pt 0;
  }
  a {
    color: #7a522c;
    text-decoration: none;
  }
  a:hover { text-decoration: underline; }
  .callout {
    margin: 10pt 0;
    padding: 9pt 12pt;
    background: #fbf8f1;
    border-left: 3.5px solid #8c6239;
    border-radius: 0 6pt 6pt 0;
    page-break-inside: avoid;
  }
  .callout p:last-child { margin-bottom: 0; }
  .toc-list {
    margin: 6pt 0 12pt 0;
    padding: 10pt 14pt 10pt 28pt;
    background: #fbf8f1;
    border: 1px solid #ded4c3;
    border-radius: 6pt;
    page-break-inside: avoid;
  }
  .toc-list li {
    margin: 3pt 0;
    font-weight: 500;
  }
  .toc-list a {
    color: #2c241b;
    border-bottom: 1px dotted #b9a78e;
  }
  ul, ol {
    margin: 4pt 0 8pt 0;
    padding-left: 18pt;
  }
  li { margin: 3pt 0; }
  code {
    font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
    font-size: 9pt;
    background: #f4efe6;
    border: 1px solid #e2d8c8;
    padding: 1pt 4pt;
    border-radius: 3pt;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 8pt 0 10pt 0;
    font-size: 9.5pt;
    page-break-inside: avoid;
  }
  th, td {
    text-align: left;
    padding: 6pt 8pt;
    border-bottom: 1px solid #ded4c3;
    vertical-align: top;
  }
  th {
    background: #f4efe6;
    font-weight: 600;
    color: #4a3723;
  }
</style>
</head>
<body>
${bodyHtml}
</body>
</html>`;

const tempDir = join(tmpdir(), `ww-guide-${Date.now()}`);
mkdirSync(tempDir, { recursive: true });
const htmlPath = join(tempDir, 'user-guide.html');
writeFileSync(htmlPath, fullHtml, 'utf8');

const res = spawnSync(
  browser,
  [
    '--headless=new',
    '--disable-gpu',
    '--no-pdf-header-footer',
    `--print-to-pdf=${pdfPath}`,
    pathToFileURL(htmlPath).href,
  ],
  { stdio: 'inherit' },
);

rmSync(tempDir, { recursive: true, force: true });

if (res.status !== 0 || !existsSync(pdfPath)) {
  console.error('Failed to generate docs/USER_GUIDE.pdf');
  process.exit(res.status ?? 1);
}

console.log(`Generated ${pdfPath}`);
