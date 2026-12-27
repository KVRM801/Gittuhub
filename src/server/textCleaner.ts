import type { DocCategory, ReviewFlag, SignatureStatus } from '../shared/types.js';

const WATERMARK_PATTERNS = [
  /\[watermark:[^\]]*\]/gi,
  /\[scan noise:[^\]]*\]/gi,
  /\bDRAFT\s*-\s*FOR\s*DISCUSSION\s*ONLY\b/gi,
  /\bCONFIDENTIAL\s+Page\s+\d+\s+of\s+\d+\b/gi,
  /\bPage\s+\d+\s+of\s+\d+\b/gi,
  /\bCONFIDENTIAL\b/g,
  /x\|{2,}[- ]*/gi,
];

export interface CleanedPageResult {
  cleanText: string;
  ocrQualityScore: number;
  uncertainTerms: string[];
  reviewFlags: ReviewFlag[];
}

export function cleanExtractedPageText(
  rawText: string,
  pageNumber: number
): CleanedPageResult {
  const lines = rawText.replace(/\r\n/g, '\n').split('\n');
  const freq = new Map<string, number>();
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length >= 6 && trimmed.length <= 90) {
      freq.set(trimmed, (freq.get(trimmed) || 0) + 1);
    }
  }

  const cleanedLines: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      cleanedLines.push('');
      continue;
    }
    // Suppress repeated boilerplate header/footer lines appearing >2 times on a page
    if ((freq.get(trimmed) || 0) > 2 && !/\d{4}|INR|Rs\.|₹|Clause|Section/i.test(trimmed)) {
      continue;
    }
    let out = line;
    for (const pat of WATERMARK_PATTERNS) {
      out = out.replace(pat, '');
    }
    // Remove isolated broken punctuation-only fragments
    if (/^[\s|/_~`—–-]{3,}$/.test(out.trim())) {
      continue;
    }
    out = out.replace(/[ \t]{2,}/g, ' ').trim();
    if (out) cleanedLines.push(out);
  }

  const cleanText = cleanedLines.join('\n').replace(/\n{3,}/g, '\n\n').trim();

  // Compute heuristic OCR quality score
  const rawLen = Math.max(rawText.length, 1);
  const weirdChars = (rawText.match(/[|~`^¤§¦]|_{4,}/g) || []).length;
  const noiseRatio = weirdChars / rawLen;
  let score = Math.max(0.25, Math.min(0.99, 1 - noiseRatio * 8));
  if (/illegible|blurred|smudged|uncertain/i.test(rawText)) {
    score = Math.min(score, 0.65);
  }
  if (cleanText.length < 40 && rawLen > 20) {
    score = Math.min(score, 0.45);
  }

  const uncertainTerms: string[] = [];
  const reviewFlags: ReviewFlag[] = [];

  // Flag blank or missing prices (never guess a price!)
  if (/(?:INR|Rs\.?|₹)\s*\[?\s*_{2,}|\bTBD\b|\bto be finalised\b|\bto be finalized\b/i.test(rawText)) {
    uncertainTerms.push('Missing/blank price');
    reviewFlags.push({
      pageNumber,
      reason: 'A monetary figure or tariff rate appears blank or pending finalisation.',
      term: 'Missing price',
    });
  }

  // Flag uncertain handwritten/ambiguous figures e.g. "1,450 or 1,850"
  const altNums = rawText.match(/\[uncertain[^\]]*\]|\b\d[\d,.]*\s*(?:or|vs\.?)\s*\d[\d,.]*\s*\?/gi);
  if (altNums) {
    for (const m of altNums) {
      uncertainTerms.push(m.trim());
      reviewFlags.push({
        pageNumber,
        reason: 'Ambiguous or handwritten figure detected; please verify against the original page.',
        term: m.trim(),
      });
    }
  }

  if (/illegible|blurred|smudged/i.test(rawText)) {
    reviewFlags.push({
      pageNumber,
      reason: 'Low scan clarity or smudged mark detected on this page.',
    });
  }

  return {
    cleanText: cleanText || rawText.trim(),
    ocrQualityScore: Number(score.toFixed(2)),
    uncertainTerms: Array.from(new Set(uncertainTerms)).slice(0, 8),
    reviewFlags,
  };
}

export function classifyDocument(title: string, text: string): DocCategory {
  const hay = `${title}\n${text.slice(0, 1800)}`.toLowerCase();
  if (/transcript|\[\d{2}:\d{2}:\d{2}\]/.test(hay)) return 'media_transcript';
  if (/\bact,\s*\d{4}\b|\bsection\s+\d+\b.*compensation|\bsanhita\b|\bconstitution of india\b|\bgazette\b|\brule\s+\d+\b/.test(hay)) {
    if (/supreme court|high court|petitioner|respondent|held that|judgment|appeal no/i.test(hay)) {
      return 'judgment';
    }
    return 'legislation';
  }
  if (/supreme court|high court|coram:|hon'ble|judgment|precedent|kailash nath|scc|air\s+\d{4}/.test(hay)) {
    return 'judgment';
  }
  if (/agreement|memorandum of understanding|lease deed|clause\s+\d+\.\d+|indemnity|force majeure|annexure/.test(hay)) {
    return 'agreement';
  }
  if (/web snapshot|https?:\/\//.test(hay) && /advisory|guideline|policy/.test(hay)) {
    return 'web_source';
  }
  return 'case_record';
}

export function detectSignatureStatus(text: string): SignatureStatus {
  const lower = text.toLowerCase();
  if (
    /unexecuted draft|neither party has affixed.*signature|not for execution|signature absent|formal signature absent|draft copy/.test(
      lower
    )
  ) {
    return 'unsigned';
  }
  if (/_{5,}\s*\(date:\s*_{2,}\)/.test(lower)) {
    return 'unsigned';
  }
  if (/digitally signed by|docusign envelope|sd\/-|executed and signed on/.test(lower)) {
    return 'signed';
  }
  return 'unknown';
}

export function detectClauseType(text: string): string {
  const lower = text.toLowerCase();
  if (/alleges|allegation|respondent denies|asserts that|unsubstantiated/.test(lower)) return 'allegation';
  if (/held that|key principle|court ruled|finding/.test(lower)) return 'finding';
  if (/optional|may be requested separately|voluntary best practice|not mandatory/.test(lower)) return 'optional_service';
  if (/target rate|target amount|proposal only|proposed base fee|to be finalised/.test(lower)) return 'proposal';
  if (/provided however|except where|shall not be liable|subject to clause/.test(lower)) return 'obligation_exception';
  if (/shall maintain|must|obligated to|shall have exclusive jurisdiction/.test(lower)) return 'obligation';
  if (/section \d+.*—|indian contract act|act, \d{4}/.test(lower)) return 'statute';
  return 'general';
}

export function inferSectionRef(pageText: string, pageNumber: number): string {
  const firstLines = pageText.split('\n').slice(0, 6).map((l) => l.trim()).filter(Boolean);
  for (const line of firstLines) {
    if (/^(clause|section|article|annexure|schedule|agenda|advocate notice|reply notice|\[\d{2}:\d{2}:\d{2}\])/i.test(line)) {
      return line.slice(0, 90);
    }
  }
  return `Page ${pageNumber}`;
}

export function splitPageIntoChunks(
  rawText: string,
  pageNumber: number,
  maxChars = 1100
): Array<{ rawText: string; startOffset: number; endOffset: number; sectionRef: string }> {
  const cleanedRaw = rawText.trim();
  if (!cleanedRaw) return [];
  if (cleanedRaw.length <= maxChars) {
    return [
      {
        rawText: cleanedRaw,
        startOffset: 0,
        endOffset: cleanedRaw.length,
        sectionRef: inferSectionRef(cleanedRaw, pageNumber),
      },
    ];
  }

  const results: Array<{ rawText: string; startOffset: number; endOffset: number; sectionRef: string }> = [];
  const paragraphs = cleanedRaw.split(/\n{2,}/);
  let cursor = 0;
  let buffer = '';
  let bufStart = 0;

  for (const para of paragraphs) {
    const idx = cleanedRaw.indexOf(para, cursor);
    const paraStart = idx >= 0 ? idx : cursor;
    const paraEnd = paraStart + para.length;
    cursor = paraEnd;

    if (buffer && buffer.length + para.length + 2 > maxChars) {
      results.push({
        rawText: buffer.trim(),
        startOffset: bufStart,
        endOffset: paraStart,
        sectionRef: inferSectionRef(buffer, pageNumber),
      });
      // Keep brief overlap to preserve provisos & adjacent context
      const tail = buffer.slice(Math.max(0, buffer.length - 140));
      buffer = `${tail}\n\n${para}`;
      bufStart = Math.max(0, paraStart - tail.length);
    } else {
      if (!buffer) bufStart = paraStart;
      buffer = buffer ? `${buffer}\n\n${para}` : para;
    }
  }

  if (buffer.trim()) {
    results.push({
      rawText: buffer.trim(),
      startOffset: bufStart,
      endOffset: cleanedRaw.length,
      sectionRef: inferSectionRef(buffer, pageNumber),
    });
  }

  return results;
}
