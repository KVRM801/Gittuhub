import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
} from 'docx';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type { CitationRef } from '../shared/types.js';

function sanitizeWinAnsi(input: string): string {
  // Standard PDF fonts (Helvetica/Times) only support WinAnsi characters safely
  return input
    .replace(/[₹]/g, 'INR ')
    .replace(/[–—]/g, '-')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, ' ');
}

function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if (!line) {
      line = w;
    } else if (line.length + 1 + w.length <= maxChars) {
      line += ` ${w}`;
    } else {
      lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function generatePdfReport(input: {
  title: string;
  caseTitle: string;
  body: string;
  citations: CitationRef[];
  generatedAt: string;
}): Promise<Buffer> {
  const pdf = await PDFDocument.create();
  const bodyFont = await pdf.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdf.embedFont(StandardFonts.HelveticaBold);
  const serifFont = await pdf.embedFont(StandardFonts.TimesRomanBold);

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const margin = 52;
  const maxLineWidthChars = 84;

  const forest = rgb(0.075, 0.17, 0.13);
  const gold = rgb(0.6, 0.45, 0.17);
  const ink = rgb(0.11, 0.14, 0.12);
  const muted = rgb(0.35, 0.4, 0.37);

  let page = pdf.addPage([pageWidth, pageHeight]);
  let y = pageHeight - margin;

  const ensureSpace = (needed: number) => {
    if (y - needed < margin) {
      page = pdf.addPage([pageWidth, pageHeight]);
      y = pageHeight - margin;
    }
  };

  // Header band
  page.drawText('CASELEAF AI - LEGAL RESEARCH MEMORANDUM', {
    x: margin,
    y,
    size: 8.5,
    font: boldFont,
    color: gold,
  });
  y -= 24;

  for (const line of wrapText(sanitizeWinAnsi(input.title), 52)) {
    page.drawText(line, { x: margin, y, size: 17, font: serifFont, color: forest });
    y -= 22;
  }

  y -= 4;
  page.drawText(sanitizeWinAnsi(`Matter: ${input.caseTitle}`), {
    x: margin,
    y,
    size: 10,
    font: boldFont,
    color: muted,
  });
  y -= 14;
  page.drawText(sanitizeWinAnsi(`Generated: ${input.generatedAt}  |  Citations: ${input.citations.length}`), {
    x: margin,
    y,
    size: 8.5,
    font: bodyFont,
    color: muted,
  });
  y -= 14;
  page.drawLine({
    start: { x: margin, y },
    end: { x: pageWidth - margin, y },
    thickness: 1,
    color: gold,
  });
  y -= 22;

  const paragraphs = input.body.replace(/\*\*/g, '').split(/\n{2,}/);
  for (const rawPara of paragraphs) {
    const clean = sanitizeWinAnsi(rawPara.replace(/^#+\s*/, '').trim());
    if (!clean) continue;
    const isHeading = /^#+\s*/.test(rawPara.trim());
    const wrapped = wrapText(clean, isHeading ? 68 : maxLineWidthChars);
    for (const line of wrapped) {
      ensureSpace(16);
      page.drawText(line, {
        x: margin,
        y,
        size: isHeading ? 12 : 9.8,
        font: isHeading ? boldFont : bodyFont,
        color: isHeading ? forest : ink,
      });
      y -= isHeading ? 18 : 14;
    }
    y -= 7;
  }

  if (input.citations.length > 0) {
    ensureSpace(48);
    y -= 8;
    page.drawLine({
      start: { x: margin, y },
      end: { x: pageWidth - margin, y },
      thickness: 0.75,
      color: rgb(0.84, 0.86, 0.84),
    });
    y -= 20;
    page.drawText('Verified Source References', {
      x: margin,
      y,
      size: 12,
      font: serifFont,
      color: forest,
    });
    y -= 18;

    input.citations.forEach((cit, idx) => {
      ensureSpace(42);
      const refTitle = sanitizeWinAnsi(
        `[${idx + 1}] ${cit.documentTitle} — Page ${cit.pageNumber}${cit.sectionRef ? ` (${cit.sectionRef})` : ''}${cit.timestampStart ? ` [${cit.timestampStart}]` : ''}`
      );
      for (const line of wrapText(refTitle, maxLineWidthChars)) {
        ensureSpace(14);
        page.drawText(line, { x: margin, y, size: 9, font: boldFont, color: forest });
        y -= 13;
      }
      if (cit.quote) {
        const quoteText = sanitizeWinAnsi(`"${cit.quote.slice(0, 320)}"`);
        for (const line of wrapText(quoteText, maxLineWidthChars - 2)) {
          ensureSpace(13);
          page.drawText(line, { x: margin + 10, y, size: 8.5, font: bodyFont, color: muted });
          y -= 12;
        }
      }
      y -= 6;
    });
  }

  ensureSpace(24);
  y -= 6;
  page.drawText(
    'Note: Verify all legal authorities, figures, and draft execution status against originals before filing.',
    { x: margin, y, size: 7.5, font: bodyFont, color: muted }
  );

  const bytes = await pdf.save();
  return Buffer.from(bytes);
}

export async function generateDocxReport(input: {
  title: string;
  caseTitle: string;
  body: string;
  citations: CitationRef[];
  generatedAt: string;
}): Promise<Buffer> {
  const children: Paragraph[] = [
    new Paragraph({
      children: [
        new TextRun({
          text: 'CASELEAF AI · LEGAL RESEARCH MEMORANDUM',
          bold: true,
          size: 18,
          color: '96732C',
        }),
      ],
      spacing: { after: 120 },
    }),
    new Paragraph({
      text: input.title,
      heading: HeadingLevel.HEADING_1,
      spacing: { after: 120 },
    }),
    new Paragraph({
      children: [
        new TextRun({ text: `Matter: ${input.caseTitle}`, bold: true, size: 20, color: '132B21' }),
      ],
      spacing: { after: 60 },
    }),
    new Paragraph({
      children: [
        new TextRun({
          text: `Generated: ${input.generatedAt} · ${input.citations.length} references`,
          size: 18,
          color: '526058',
        }),
      ],
      spacing: { after: 240 },
    }),
  ];

  for (const para of input.body.split(/\n{2,}/)) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    const isHeading = /^#+\s*/.test(trimmed);
    const plain = trimmed.replace(/^#+\s*/, '').replace(/\*\*/g, '');
    children.push(
      new Paragraph({
        text: plain,
        heading: isHeading ? HeadingLevel.HEADING_2 : undefined,
        spacing: { after: isHeading ? 100 : 140 },
        alignment: AlignmentType.LEFT,
      })
    );
  }

  if (input.citations.length > 0) {
    children.push(
      new Paragraph({
        text: 'Verified Source References',
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 280, after: 120 },
      })
    );
    input.citations.forEach((cit, idx) => {
      children.push(
        new Paragraph({
          children: [
            new TextRun({
              text: `[${idx + 1}] ${cit.documentTitle} — Page ${cit.pageNumber}${cit.sectionRef ? ` (${cit.sectionRef})` : ''}`,
              bold: true,
              size: 20,
              color: '132B21',
            }),
            new TextRun({
              text: cit.timestampStart ? ` [${cit.timestampStart}]` : '',
              size: 18,
              color: '96732C',
            }),
          ],
          spacing: { after: 40 },
        })
      );
      if (cit.quote) {
        children.push(
          new Paragraph({
            children: [
              new TextRun({
                text: `"${cit.quote}"`,
                italics: true,
                size: 18,
                color: '4A5851',
              }),
            ],
            spacing: { after: 140 },
            indent: { left: 320 },
          })
        );
      }
    });
  }

  children.push(
    new Paragraph({
      children: [
        new TextRun({
          text: 'Disclaimer: Confirm statutes, judicial precedents, monetary amounts, and original signatures before filing or relying on this memorandum.',
          italics: true,
          size: 16,
          color: '66736C',
        }),
      ],
      spacing: { before: 240 },
    })
  );

  const doc = new Document({
    sections: [{ properties: {}, children }],
  });

  return Packer.toBuffer(doc);
}
