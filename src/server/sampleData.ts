import type { DocCategory, SignatureStatus } from '../shared/types.js';

export interface SampleDocSeed {
  key: string;
  title: string;
  originalFilename: string;
  mimeType: string;
  docCategory: DocCategory;
  jurisdiction: string;
  docDate: string;
  signatureStatus: SignatureStatus;
  tags: string[];
  sourceUrl?: string;
  collectionName: string;
  pages: Array<{
    pageNumber: number;
    sectionRef: string;
    clauseType: string;
    rawText: string;
    ocrQualityScore: number;
    timestampStart?: string;
    timestampEnd?: string;
  }>;
}

export const SAMPLE_CASE_META = {
  title: 'Kaveri Textiles Ltd. v. Orion Cold Chain Pvt. Ltd.',
  matterNumber: 'COM.O.S. 412/2025 (Sample)',
  jurisdiction: 'Karnataka / India',
  court: 'Commercial Court, Bengaluru',
  clientRole: 'Claimant Counsel (Fictional Training File)',
  summary:
    'Fictional Indian commercial dispute involving an unsigned cold-storage draft agreement, disputed storage tariff (missing price in Annexure B), conflicting handwritten rate notes, alleged ₹48,60,000 perishable consignment damage, power-grid exception defence, and call transcript evidence.',
};

export const SAMPLE_DOCUMENTS: SampleDocSeed[] = [
  {
    key: 'agreement',
    title: 'Cold Storage Service Agreement (Draft 2025)',
    originalFilename: 'Cold_Storage_Service_Agreement_2025_Draft.txt',
    mimeType: 'text/plain',
    docCategory: 'agreement',
    jurisdiction: 'Karnataka / India',
    docDate: '2025-08-18',
    signatureStatus: 'unsigned',
    tags: ['Contract', 'Unsigned Draft', 'Missing Price', 'Liability Cap'],
    collectionName: 'Agreements & Drafts',
    pages: [
      {
        pageNumber: 1,
        sectionRef: 'Title & Preamble',
        clauseType: 'preamble',
        ocrQualityScore: 0.72,
        rawText: `DRAFT - FOR DISCUSSION ONLY   Page 1 of 3   CONFIDENTIAL
MASTER COLD STORAGE AND TEMPERATURE LOGISTICS AGREEMENT
Dated: 18 August 2025 (Unexecuted Draft)
Between: M/s Kaveri Textiles Ltd., having its registered office at Peenya Industrial Area, Bengaluru ("Client")
AND
M/s Orion Cold Chain Pvt. Ltd., having its facility at Hoskote Logistics Park, Bengaluru Rural ("Operator").

Note: This draft replaces prior term-sheet proposals circulated on 02 August 2025. Neither party has affixed a digital or wet signature to this document.
[watermark: DRAFT COPY - NOT FOR EXECUTION]`,
      },
      {
        pageNumber: 2,
        sectionRef: 'Clause 7.2 & 11.3 — Indemnity, Liability Cap & Exceptions',
        clauseType: 'obligation_exception',
        ocrQualityScore: 0.84,
        rawText: `DRAFT - FOR DISCUSSION ONLY   Page 2 of 3   CONFIDENTIAL
Clause 7.2 (Temperature Maintenance Obligation): The Operator shall maintain Chamber B at a continuous temperature between 4°C and 8°C for specialty dyed silk reels and biological dye emulsions. Optional express blast-chilling services may be requested separately in writing and are not mandatory under the base scope.

Clause 11.1 (Limitation of Liability): Subject to Clause 11.3, the Operator's aggregate liability for direct documented loss to stored goods shall not exceed INR 25,00,000 (Rupees Twenty-Five Lakhs only) per contract year.

Clause 11.3 (Force Majeure & Grid Exception): Provided however that the Operator shall NOT be liable for spoilage arising solely from municipal grid failures exceeding four (4) consecutive hours, except where the Operator fails to operate its standby diesel generator within thirty (30) minutes of outage notification. Nothing in this clause excuses wilful neglect or failure to maintain minimum fuel reserves of 48 hours.

Clause 14.1 (Dispute Resolution): Courts at Bengaluru, Karnataka shall have exclusive jurisdiction. Governed by Indian law, including the Indian Contract Act, 1872.`,
      },
      {
        pageNumber: 3,
        sectionRef: 'Annexure B — Tariff Schedule & Signature Block',
        clauseType: 'pricing_signature',
        ocrQualityScore: 0.65,
        rawText: `DRAFT - FOR DISCUSSION ONLY   Page 3 of 3   CONFIDENTIAL
ANNEXURE B — STORAGE TARIFF AND FEES
Standard Chamber B Storage Fee: INR [________] per Metric Tonne (MT) per month (exact rate to be finalised prior to execution).
Optional Express Chilling Add-on: Target rate INR 1,850 per MT (proposal only, subject to client written approval).
Security Deposit: Target amount INR 6,00,000 refundable within 30 days of exit.

SIGNATURE BLOCK
For Kaveri Textiles Ltd.: _____________________ (Date: ________)
For Orion Cold Chain Pvt. Ltd.: _____________________ (Date: ________)
[scan noise: x|||--- blurred stamp mark illegible ---]`,
      },
    ],
  },
  {
    key: 'board_scan',
    title: 'Board Minutes & Handwritten Rate Offer (Scan)',
    originalFilename: 'Board_Minutes_and_Rate_Offer_Scan.txt',
    mimeType: 'text/plain',
    docCategory: 'case_record',
    jurisdiction: 'Karnataka / India',
    docDate: '2025-08-29',
    signatureStatus: 'unknown',
    tags: ['Scanned OCR', 'Contradictory Rate', 'Handwritten Note'],
    collectionName: 'Correspondence & Scans',
    pages: [
      {
        pageNumber: 1,
        sectionRef: 'Meeting Record — 29 Aug 2025',
        clauseType: 'proposal',
        ocrQualityScore: 0.56,
        rawText: `KAVERI INTERNAL BOARD EXTRACT   CONFIDENTIAL   Page 1 of 1
Date: 29 August 2025
Agenda: Storage tariff approval for Hoskote facility.
Recorded observation: CFO noted Orion verbally indicated INR 1,400 per MT inclusive of standard backup power during the 20 August meeting. However, Orion's emailed spreadsheet dated 25 August 2025 lists INR 1,850 per MT as the proposed base fee.
Handwritten margin note (low scan clarity): "confirm 1,450 or 1,850?? inclusive of DG?" [uncertain digit: 1,450 vs 1,850]
Sign-off: Minutes circulated for confirmation. Initials partially smudged; formal signature absent.`,
      },
    ],
  },
  {
    key: 'termination_notice',
    title: 'Legal Notice & Reply — Alleged Spoilage Claim',
    originalFilename: 'Termination_Notice_and_Allegations_Dec2025.txt',
    mimeType: 'text/plain',
    docCategory: 'case_record',
    jurisdiction: 'Karnataka / India',
    docDate: '2025-12-03',
    signatureStatus: 'signed',
    tags: ['Legal Notice', 'Allegation', 'Contradiction'],
    collectionName: 'Pleadings & Notices',
    pages: [
      {
        pageNumber: 1,
        sectionRef: 'Claimant Legal Notice dated 03 Dec 2025',
        clauseType: 'allegation',
        ocrQualityScore: 0.94,
        rawText: `ADVOCATE NOTICE — 03 DECEMBER 2025
From: Counsel for Kaveri Textiles Ltd.
To: Orion Cold Chain Pvt. Ltd.
1. Kaveri alleges that between 13 November 2025 and 14 November 2025, Chamber B temperature rose to 19°C for over six hours, spoiling 1,240 kg of organic dye emulsions valued at INR 48,60,000.
2. Kaveri further alleges that the agreed tariff was INR 1,400 per MT and that Orion breached Clause 7.2 by failing to start standby generators in time.
3. Kaveri demands payment of INR 48,60,000 within 15 days. (Note: These figures are Claimant allegations and have not been adjudicated by a court.)`,
      },
      {
        pageNumber: 2,
        sectionRef: 'Respondent Reply dated 16 Dec 2025',
        clauseType: 'allegation',
        ocrQualityScore: 0.93,
        rawText: `REPLY NOTICE — 16 DECEMBER 2025
From: Counsel for Orion Cold Chain Pvt. Ltd.
1. Orion denies liability in full and asserts that the August 2025 draft agreement was never executed.
2. Without prejudice, Orion asserts that any outage on 14 November 2025 was caused solely by a five-hour BESCOM regional grid failure, which falls under the Clause 11.3 Force Majeure exception.
3. Orion denies that any generator fuel shortage occurred and disputes the alleged loss valuation of INR 48,60,000 as unsubstantiated market estimates. Orion maintains any recovery, if proved, would be capped at INR 25,00,000.`,
      },
    ],
  },
  {
    key: 'contract_act',
    title: 'Indian Contract Act, 1872 — Sections 73 & 74',
    originalFilename: 'Indian_Contract_Act_1872_Sec73_74_Excerpt.txt',
    mimeType: 'text/plain',
    docCategory: 'legislation',
    jurisdiction: 'India',
    docDate: '1872-09-01',
    signatureStatus: 'not_applicable',
    tags: ['Statute', 'Damages', 'Section 73', 'Section 74'],
    collectionName: 'Statutes & Precedents',
    pages: [
      {
        pageNumber: 1,
        sectionRef: 'Section 73 — Compensation for loss or damage caused by breach of contract',
        clauseType: 'statute',
        ocrQualityScore: 0.98,
        rawText: `Indian Contract Act, 1872 — Section 73 (Excerpt for educational and research reference):
When a contract has been broken, the party who suffers by such breach is entitled to receive, from the party who has broken the contract, compensation for any loss or damage caused to him thereby, which naturally arose in the usual course of things from such breach, or which the parties knew, when they made the contract, to be likely to result from the breach of it.
Such compensation is not to be given for any remote and indirect loss or damage sustained by reason of the breach.
Explanation: In estimating the loss or damage arising from a breach of contract, the means which existed of remedying the inconvenience caused by the non-performance of the contract must be taken into account.`,
      },
      {
        pageNumber: 2,
        sectionRef: 'Section 74 — Compensation for breach where penalty stipulated',
        clauseType: 'statute',
        ocrQualityScore: 0.98,
        rawText: `Indian Contract Act, 1872 — Section 74 (Excerpt):
When a contract has been broken, if a sum is named in the contract as the amount to be paid in case of such breach, or if the contract contains any other stipulation by way of penalty, the party complaining of the breach is entitled, whether or not actual damage or loss is proved to have been caused thereby, to receive from the party who has broken the contract reasonable compensation not exceeding the amount so named or, as the case may be, the penalty stipulated for.`,
      },
    ],
  },
  {
    key: 'precedent',
    title: 'Key Precedent Note — Kailash Nath Principles (Summary)',
    originalFilename: 'Kailash_Nath_Precedent_Study_Note.txt',
    mimeType: 'text/plain',
    docCategory: 'judgment',
    jurisdiction: 'India',
    docDate: '2015-01-09',
    signatureStatus: 'not_applicable',
    tags: ['Supreme Court', 'Section 74', 'Student Study Note'],
    collectionName: 'Statutes & Precedents',
    pages: [
      {
        pageNumber: 1,
        sectionRef: 'Educational Summary — Kailash Nath Associates v. DDA (2015)',
        clauseType: 'finding',
        ocrQualityScore: 0.96,
        rawText: `Case Summary Note (Verify full judgment text before court filing):
Kailash Nath Associates v. Delhi Development Authority & Anr. (Supreme Court of India, 2015).
Key principle distilled in standard Indian contract law instruction:
1. Where a sum is named in a contract as liquidated damages or penalty, only reasonable compensation not exceeding the named sum may be awarded under Section 74.
2. Damage or loss caused is a sine qua non for the applicability of Section 74; where loss can be proved in terms of money, the party claiming compensation should prove actual loss.
3. The expression "whether or not actual damage or loss is proved to have been caused thereby" dispenses with proof only where it is impossible for the court to assess the compensation in money.`,
      },
    ],
  },
  {
    key: 'call_transcript',
    title: 'Dispatch Supervisor Phone Call Transcript (14 Nov 2025)',
    originalFilename: 'Dispatch_Supervisor_Call_Transcript.txt',
    mimeType: 'text/plain',
    docCategory: 'media_transcript',
    jurisdiction: 'Karnataka / India',
    docDate: '2025-11-14',
    signatureStatus: 'not_applicable',
    tags: ['Audio Transcript', 'Timestamps', 'Contrary Evidence'],
    collectionName: 'Evidence & Transcripts',
    pages: [
      {
        pageNumber: 1,
        sectionRef: 'Audio Segment 00:00:00 – 00:02:10',
        clauseType: 'evidence',
        ocrQualityScore: 0.92,
        timestampStart: '00:00:45',
        timestampEnd: '00:02:10',
        rawText: `[00:00:45] Shift Operator (Ramesh): Sir, the BESCOM feeder tripped around 01:40 AM on 14 November.
[00:01:12] Duty Manager (Vikram): Did the standby DG unit switch over within 30 minutes?
[00:01:28] Shift Operator (Ramesh): No sir, the auto-start failed because the diesel reserve tank was nearly empty. We had only about 6 hours of diesel left yesterday and it ran out during testing.`,
      },
      {
        pageNumber: 2,
        sectionRef: 'Audio Segment 00:02:11 – 00:04:40',
        clauseType: 'evidence',
        ocrQualityScore: 0.92,
        timestampStart: '00:02:45',
        timestampEnd: '00:04:18',
        rawText: `[00:02:45] Duty Manager (Vikram): How long before the refill tanker arrived?
[00:03:09] Shift Operator (Ramesh): The tanker reached at 04:55 AM — over three hours after the grid outage. The Chamber B temperature alarm sounded at 02:15 AM and stayed above 16°C until 05:20 AM.
[00:04:18] Duty Manager (Vikram): Please preserve the alarm log. Do not mention the fuel shortage in the preliminary email until management reviews it.`,
      },
    ],
  },
  {
    key: 'web_snapshot',
    title: 'Cold Chain Temperature Logging Advisory (Snapshot)',
    originalFilename: 'ColdChain_Advisory_Snapshot.txt',
    mimeType: 'text/plain',
    docCategory: 'web_source',
    jurisdiction: 'India',
    docDate: '2025-05-10',
    signatureStatus: 'not_applicable',
    tags: ['Web Snapshot', 'Industry Practice', 'Compliance'],
    sourceUrl: 'https://example.org/advisory/cold-chain-logging-india',
    collectionName: 'Web Sources',
    pages: [
      {
        pageNumber: 1,
        sectionRef: 'Section 3 — Continuous Logging & Alert Thresholds',
        clauseType: 'optional_service',
        ocrQualityScore: 0.95,
        rawText: `Illustrative Web Snapshot (captured for sample research demonstration):
Cold-chain facilities handling temperature-sensitive goods are advised as a voluntary best practice (non-mandatory target) to maintain automated 15-minute temperature logs with dual SMS/email escalation alerts if excursions persist beyond 20 minutes. Retaining 48-hour standby generator fuel is recommended where service-level agreements specify continuous climate control.`,
      },
    ],
  },
];
