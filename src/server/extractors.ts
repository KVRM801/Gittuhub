import * as cheerio from 'cheerio';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { isGeminiConfigured } from './env.js';
import { transcribeImageWithGeminiVision, transcribeMediaWithGemini } from './gemini.js';

export interface ExtractedPage {
  pageNumber: number;
  rawText: string;
  sectionRef?: string;
  timestampStart?: string;
  timestampEnd?: string;
  usedVisionOcr?: boolean;
}

export async function extractDocumentPages(params: {
  buffer: Buffer;
  mimeType: string;
  filename: string;
  modelId?: string;
}): Promise<ExtractedPage[]> {
  const { buffer, mimeType, filename, modelId } = params;
  const lower = filename.toLowerCase();

  // Plain text / Markdown
  if (mimeType === 'text/plain' || mimeType === 'text/markdown' || lower.endsWith('.txt') || lower.endsWith('.md')) {
    const text = buffer.toString('utf8');
    return splitPlainTextIntoPages(text);
  }

  // DOCX
  if (
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    lower.endsWith('.docx')
  ) {
    const res = await mammoth.extractRawText({ buffer });
    return splitPlainTextIntoPages(res.value || '');
  }

  // Spreadsheets (XLSX / XLS / CSV)
  if (
    mimeType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    mimeType === 'application/vnd.ms-excel' ||
    mimeType === 'text/csv' ||
    lower.endsWith('.xlsx') ||
    lower.endsWith('.xls') ||
    lower.endsWith('.csv')
  ) {
    const wb = XLSX.read(buffer, { type: 'buffer' });
    const pages: ExtractedPage[] = [];
    wb.SheetNames.forEach((sheetName, idx) => {
      const sheet = wb.Sheets[sheetName];
      const csv = XLSX.utils.sheet_to_csv(sheet);
      if (csv.trim()) {
        pages.push({
          pageNumber: idx + 1,
          sectionRef: `Sheet: ${sheetName}`,
          rawText: csv.trim(),
        });
      }
    });
    return pages.length ? pages : [{ pageNumber: 1, rawText: '(Empty spreadsheet)' }];
  }

  // PDF — extract native text per page via pdfjs-dist legacy build
  if (mimeType === 'application/pdf' || lower.endsWith('.pdf')) {
    try {
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const loadingTask = pdfjs.getDocument({
        data: new Uint8Array(buffer),
        useSystemFonts: true,
      });
      const pdf = await loadingTask.promise;
      const pages: ExtractedPage[] = [];
      for (let p = 1; p <= Math.min(pdf.numPages, 120); p++) {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        const textItems = content.items as Array<{ str?: string; hasEOL?: boolean }>;
        let text = '';
        for (const item of textItems) {
          if (item.str) text += item.str + (item.hasEOL ? '\n' : ' ');
        }
        pages.push({
          pageNumber: p,
          rawText: text.trim() || `[Scanned or image-only PDF page ${p}: no embedded text layer detected. Review visually or run Gemini Vision OCR when connected.]`,
        });
      }
      return pages.length ? pages : [{ pageNumber: 1, rawText: '(Empty PDF)' }];
    } catch (err) {
      return [
        {
          pageNumber: 1,
          rawText: `[PDF text extraction warning: ${err instanceof Error ? err.message : 'Unable to parse text layer'}. Original file saved for visual review.]`,
        },
      ];
    }
  }

  // Images (PNG / JPEG / WEBP) — use authorised Gemini Vision OCR when connected
  if (mimeType.startsWith('image/')) {
    if (isGeminiConfigured()) {
      try {
        const text = await transcribeImageWithGeminiVision(
          buffer.toString('base64'),
          mimeType,
          modelId
        );
        return [
          {
            pageNumber: 1,
            rawText: text || '(No readable text detected on image.)',
            usedVisionOcr: true,
          },
        ];
      } catch (err) {
        return [
          {
            pageNumber: 1,
            rawText: `[Vision OCR pending — Gemini returned an error: ${err instanceof Error ? err.message : 'Unavailable'}. Original image saved securely.]`,
          },
        ];
      }
    }
    return [
      {
        pageNumber: 1,
        rawText: '[Image saved securely. Connect Gemini in Settings to extract scanned text automatically, or paste/correct text in the Source Viewer.]',
      },
    ];
  }

  // Audio / Video transcription
  if (mimeType.startsWith('audio/') || mimeType.startsWith('video/')) {
    if (isGeminiConfigured() && buffer.byteLength <= 15 * 1024 * 1024) {
      try {
        const transcript = await transcribeMediaWithGemini(buffer.toString('base64'), mimeType);
        const match = transcript.match(/\[(\d{2}:\d{2}:\d{2})\]/);
        return [
          {
            pageNumber: 1,
            sectionRef: 'Media Transcript',
            rawText: transcript || '(Empty transcript)',
            timestampStart: match?.[1] || '00:00:00',
          },
        ];
      } catch (err) {
        return [
          {
            pageNumber: 1,
            sectionRef: 'Media File',
            rawText: `[Audio/video saved securely. Transcription unavailable: ${err instanceof Error ? err.message : 'Check Gemini connection'}. You can paste a transcript manually.]`,
            timestampStart: '00:00:00',
          },
        ];
      }
    }
    return [
      {
        pageNumber: 1,
        sectionRef: 'Media File',
        rawText: '[Audio/video file saved securely. Connect Gemini in Settings to generate timestamped transcripts, or paste a transcript text.]',
        timestampStart: '00:00:00',
      },
    ];
  }

  return [{ pageNumber: 1, rawText: buffer.toString('utf8').slice(0, 50000) }];
}

function splitPlainTextIntoPages(text: string): ExtractedPage[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [{ pageNumber: 1, rawText: '' }];
  const explicitPages = normalized.split(/\f+/);
  if (explicitPages.length > 1) {
    return explicitPages.map((p, i) => ({ pageNumber: i + 1, rawText: p.trim() }));
  }
  const maxPerPage = 3200;
  if (normalized.length <= maxPerPage) {
    return [{ pageNumber: 1, rawText: normalized }];
  }
  const pages: ExtractedPage[] = [];
  let idx = 0;
  let pageNum = 1;
  while (idx < normalized.length) {
    let end = Math.min(idx + maxPerPage, normalized.length);
    if (end < normalized.length) {
      const nl = normalized.lastIndexOf('\n\n', end);
      if (nl > idx + 1200) end = nl;
    }
    pages.push({ pageNumber: pageNum++, rawText: normalized.slice(idx, end).trim() });
    idx = end;
  }
  return pages;
}

export function extractCleanTextFromHtml(html: string): { title: string; text: string; links: string[] } {
  const $ = cheerio.load(html);
  $('script, style, noscript, nav, footer, aside, iframe, svg').remove();
  const title = ($('title').first().text() || $('h1').first().text() || 'Web Snapshot').trim().slice(0, 140);
  const text = $('body')
    .text()
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  const links: string[] = [];
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (href && /^https?:\/\//i.test(href)) links.push(href);
  });
  return { title, text: text.slice(0, 60000), links: Array.from(new Set(links)).slice(0, 40) };
}

export function extractUrlsFromSitemap(xml: string): string[] {
  const $ = cheerio.load(xml, { xmlMode: true });
  const urls: string[] = [];
  $('loc').each((_, el) => {
    const u = $(el).text().trim();
    if (/^https?:\/\//i.test(u)) urls.push(u);
  });
  return Array.from(new Set(urls)).slice(0, 25);
}
