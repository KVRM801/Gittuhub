import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  CaseDocument,
  CaseMatter,
  ChatMessage,
  ChatThread,
  Collection,
  DocumentChunk,
  ExportReport,
  IndexingJob,
  LanguageOption,
  ResearchMode,
  ResearchTemplate,
  SavedAnswer,
  UserProfile,
  WebSourceRecord,
} from '../shared/types.js';
import { isGeminiConfigured } from './env.js';
import { extractDocumentPages } from './extractors.js';
import { generateEmbedding, type EvidenceCandidate } from './gemini.js';
import { SAMPLE_CASE_META, SAMPLE_DOCUMENTS } from './sampleData.js';
import {
  hashPassword,
  hashToken,
  resolveSafeStoragePath,
  sanitizeFilename,
  sha256Hex,
  verifyPassword,
} from './security.js';
import {
  classifyDocument,
  cleanExtractedPageText,
  detectClauseType,
  detectSignatureStatus,
  splitPageIntoChunks,
} from './textCleaner.js';

interface StoredUser extends UserProfile {
  passwordHash: string;
  confirmToken?: string;
  resetToken?: string;
  resetExpiresAt?: number;
}

interface StoredSession {
  tokenHash: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
}

interface StoreData {
  users: StoredUser[];
  sessions: StoredSession[];
  cases: CaseMatter[];
  collections: Collection[];
  documents: CaseDocument[];
  chunks: DocumentChunk[];
  jobs: IndexingJob[];
  threads: ChatThread[];
  messages: ChatMessage[];
  savedAnswers: SavedAnswer[];
  webSources: WebSourceRecord[];
  templates: ResearchTemplate[];
  reports: Array<ExportReport & { storagePath: string }>;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_FILE = path.join(DATA_DIR, 'caseleaf-store.json');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');

function emptyStore(): StoreData {
  return {
    users: [],
    sessions: [],
    cases: [],
    collections: [],
    documents: [],
    chunks: [],
    jobs: [],
    threads: [],
    messages: [],
    savedAnswers: [],
    webSources: [],
    templates: [],
    reports: [],
  };
}

let memoryStore: StoreData | null = null;

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export function loadStore(): StoreData {
  if (memoryStore) return memoryStore;
  ensureDirs();
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      memoryStore = { ...emptyStore(), ...JSON.parse(raw) };
      return memoryStore!;
    }
  } catch {
    // Re-initialize cleanly if file is unreadable
  }
  memoryStore = emptyStore();
  return memoryStore;
}

export function saveStore(): void {
  if (!memoryStore) return;
  ensureDirs();
  const tmp = `${STORE_FILE}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(memoryStore, null, 2), 'utf8');
  fs.renameSync(tmp, STORE_FILE);
}

export function publicUser(u: StoredUser): UserProfile {
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    role: u.role,
    preferredLanguage: u.preferredLanguage,
    selectedModel: u.selectedModel,
    emailConfirmed: u.emailConfirmed,
    isDemo: u.isDemo,
    createdAt: u.createdAt,
  };
}

export function registerLocalUser(params: {
  email: string;
  password: string;
  fullName: string;
  role: 'lawyer' | 'student' | 'researcher';
}): { user: UserProfile; confirmToken: string } {
  const store = loadStore();
  const email = params.email.trim().toLowerCase();
  if (store.users.some((u) => u.email === email)) {
    throw new Error('An account with this email already exists. Please sign in instead.');
  }
  const confirmToken = crypto.randomBytes(18).toString('base64url');
  const user: StoredUser = {
    id: crypto.randomUUID(),
    email,
    fullName: params.fullName.trim() || email.split('@')[0],
    role: params.role || 'lawyer',
    preferredLanguage: 'english',
    selectedModel: 'gemini-helium',
    emailConfirmed: false,
    passwordHash: hashPassword(params.password),
    confirmToken,
    createdAt: new Date().toISOString(),
  };
  store.users.push(user);
  seedDefaultTemplatesForUser(store, user.id);
  saveStore();
  return { user: publicUser(user), confirmToken };
}

export function confirmLocalEmail(token: string): boolean {
  const store = loadStore();
  const u = store.users.find((x) => x.confirmToken === token);
  if (!u) return false;
  u.emailConfirmed = true;
  u.confirmToken = undefined;
  saveStore();
  return true;
}

export function authenticateLocalUser(emailInput: string, password: string): { user: UserProfile; token: string } {
  const store = loadStore();
  const email = emailInput.trim().toLowerCase();
  const u = store.users.find((x) => x.email === email);
  if (!u || !verifyPassword(password, u.passwordHash)) {
    throw new Error('Invalid email or password.');
  }
  const token = crypto.randomBytes(32).toString('base64url');
  store.sessions.push({
    tokenHash: hashToken(token),
    userId: u.id,
    createdAt: Date.now(),
    expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
  });
  // Prune expired sessions
  store.sessions = store.sessions.filter((s) => s.expiresAt > Date.now());
  saveStore();
  return { user: publicUser(u), token };
}

export function createIsolatedDemoSession(): { user: UserProfile; token: string; caseId: string } {
  const store = loadStore();
  const id = crypto.randomUUID();
  const randomSecret = crypto.randomBytes(24).toString('hex');
  const user: StoredUser = {
    id,
    email: `workspace-${id.slice(0, 8)}@caseleaf.local`,
    fullName: 'Guest Counsel',
    role: 'lawyer',
    preferredLanguage: 'english',
    selectedModel: 'gemini-helium',
    emailConfirmed: true,
    isDemo: true,
    passwordHash: hashPassword(randomSecret),
    createdAt: new Date().toISOString(),
  };
  store.users.push(user);
  seedDefaultTemplatesForUser(store, user.id);
  const sampleCase = seedSampleCaseForUser(user.id);
  const token = crypto.randomBytes(32).toString('base64url');
  store.sessions.push({
    tokenHash: hashToken(token),
    userId: user.id,
    createdAt: Date.now(),
    expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000,
  });
  saveStore();
  return { user: publicUser(user), token, caseId: sampleCase.id };
}

export function requestPasswordResetLocal(emailInput: string): { resetToken?: string } {
  const store = loadStore();
  const email = emailInput.trim().toLowerCase();
  const u = store.users.find((x) => x.email === email);
  if (!u) return {};
  const resetToken = crypto.randomBytes(20).toString('base64url');
  u.resetToken = resetToken;
  u.resetExpiresAt = Date.now() + 60 * 60 * 1000;
  saveStore();
  return { resetToken };
}

export function resetPasswordLocal(token: string, newPassword: string): boolean {
  const store = loadStore();
  const u = store.users.find(
    (x) => x.resetToken === token && x.resetExpiresAt && x.resetExpiresAt > Date.now()
  );
  if (!u) return false;
  u.passwordHash = hashPassword(newPassword);
  u.resetToken = undefined;
  u.resetExpiresAt = undefined;
  saveStore();
  return true;
}

export function getUserBySessionToken(token: string): UserProfile | null {
  if (!token) return null;
  const store = loadStore();
  const hashed = hashToken(token);
  const session = store.sessions.find((s) => s.tokenHash === hashed && s.expiresAt > Date.now());
  if (!session) return null;
  const u = store.users.find((x) => x.id === session.userId);
  return u ? publicUser(u) : null;
}

export function revokeSessionToken(token: string): void {
  const store = loadStore();
  const hashed = hashToken(token);
  store.sessions = store.sessions.filter((s) => s.tokenHash !== hashed);
  saveStore();
}

export function updateUserPreferences(
  userId: string,
  updates: { fullName?: string; preferredLanguage?: LanguageOption; selectedModel?: string }
): UserProfile | null {
  const store = loadStore();
  const u = store.users.find((x) => x.id === userId);
  if (!u) return null;
  if (updates.fullName !== undefined) u.fullName = updates.fullName.trim().slice(0, 100);
  if (updates.preferredLanguage) u.preferredLanguage = updates.preferredLanguage;
  if (updates.selectedModel) u.selectedModel = updates.selectedModel;
  saveStore();
  return publicUser(u);
}

function seedDefaultTemplatesForUser(store: StoreData, userId: string) {
  const defaults = [
    {
      name: 'Indian Contract Red-Flag Checklist',
      description: 'Checks execution status, blank pricing, indemnity caps, force majeure provisos, and jurisdiction.',
      promptTemplate:
        'Review the selected agreement(s) for Indian commercial litigation readiness. Present a table covering: Execution/Signature Status, Consideration & Blank Prices, Indemnity & Liability Cap, Force Majeure Exceptions, Termination Notice, and Governing Law/Jurisdiction.',
    },
    {
      name: 'Case Brief (IRAC for Law Students)',
      description: 'Generates Issue, Rule, Application, and Evidentiary Gaps from statutes and judgments.',
      promptTemplate:
        'Prepare an IRAC legal study brief using only the selected case documents and statutory excerpts. Highlight contested allegations versus undisputed facts, and explain missing proof required for court.',
    },
    {
      name: 'Contradiction & Impeachment Audit',
      description: 'Compares notices, transcripts, and draft terms for direct factual contradictions.',
      promptTemplate:
        'Find every contradiction across the selected documents, call transcripts, and legal notices. Compare each party statement against contrary evidence in a side-by-side table with exact quotes.',
    },
  ];
  for (const d of defaults) {
    store.templates.push({
      id: crypto.randomUUID(),
      userId,
      name: d.name,
      description: d.description,
      promptTemplate: d.promptTemplate,
      createdAt: new Date().toISOString(),
    });
  }
}

export function assertCaseMember(userId: string, caseId: string): CaseMatter {
  const store = loadStore();
  const c = store.cases.find((x) => x.id === caseId);
  if (!c || (c.ownerId !== userId && !c.memberIds.includes(userId))) {
    throw new Error('FORBIDDEN_CASE_ACCESS');
  }
  return c;
}

export function listUserCases(userId: string): CaseMatter[] {
  const store = loadStore();
  return store.cases
    .filter((c) => c.ownerId === userId || c.memberIds.includes(userId))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function createCase(
  userId: string,
  input: {
    title: string;
    matterNumber?: string;
    jurisdiction?: string;
    court?: string;
    clientRole?: string;
    summary?: string;
  }
): CaseMatter {
  const store = loadStore();
  const now = new Date().toISOString();
  const c: CaseMatter = {
    id: crypto.randomUUID(),
    ownerId: userId,
    title: input.title.trim(),
    matterNumber: input.matterNumber?.trim() || '',
    jurisdiction: input.jurisdiction?.trim() || 'India',
    court: input.court?.trim() || '',
    clientRole: input.clientRole?.trim() || '',
    summary: input.summary?.trim() || '',
    isSample: false,
    memberIds: [userId],
    createdAt: now,
    updatedAt: now,
  };
  store.cases.push(c);
  saveStore();
  return c;
}

export function seedSampleCaseForUser(userId: string): CaseMatter {
  const store = loadStore();
  const existing = store.cases.find((c) => c.ownerId === userId && c.isSample);
  if (existing) return existing;

  const now = new Date().toISOString();
  const caseRecord: CaseMatter = {
    id: crypto.randomUUID(),
    ownerId: userId,
    title: SAMPLE_CASE_META.title,
    matterNumber: SAMPLE_CASE_META.matterNumber,
    jurisdiction: SAMPLE_CASE_META.jurisdiction,
    court: SAMPLE_CASE_META.court,
    clientRole: SAMPLE_CASE_META.clientRole,
    summary: SAMPLE_CASE_META.summary,
    isSample: true,
    memberIds: [userId],
    createdAt: now,
    updatedAt: now,
  };
  store.cases.push(caseRecord);

  const collectionMap = new Map<string, string>();
  for (const sDoc of SAMPLE_DOCUMENTS) {
    if (!collectionMap.has(sDoc.collectionName)) {
      const col: Collection = {
        id: crypto.randomUUID(),
        caseId: caseRecord.id,
        name: sDoc.collectionName,
        description: '',
        createdAt: now,
      };
      store.collections.push(col);
      collectionMap.set(sDoc.collectionName, col.id);
    }

    const docId = crypto.randomUUID();
    const fullText = sDoc.pages.map((p) => `--- Page ${p.pageNumber} ---\n${p.rawText}`).join('\n\n');
    const storageRel = `${caseRecord.id}/${docId}/${sanitizeFilename(sDoc.originalFilename)}`;
    const absPath = resolveSafeStoragePath(UPLOADS_DIR, storageRel);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, fullText, 'utf8');

    const reviewFlags = [];
    let chunkIndex = 0;

    for (const p of sDoc.pages) {
      const cleaned = cleanExtractedPageText(p.rawText, p.pageNumber);
      reviewFlags.push(...cleaned.reviewFlags);
      store.chunks.push({
        id: crypto.randomUUID(),
        documentId: docId,
        caseId: caseRecord.id,
        versionNumber: 1,
        chunkIndex: chunkIndex++,
        pageNumber: p.pageNumber,
        sectionRef: p.sectionRef,
        clauseType: p.clauseType,
        rawText: p.rawText,
        cleanText: cleaned.cleanText,
        startOffset: 0,
        endOffset: p.rawText.length,
        bbox: p.ocrQualityScore < 0.78 ? { x: 0.08, y: 0.22, width: 0.84, height: 0.34 } : null,
        timestampStart: p.timestampStart || null,
        timestampEnd: p.timestampEnd || null,
        ocrQualityScore: cleaned.ocrQualityScore,
        uncertainTerms: cleaned.uncertainTerms,
      });
    }

    const doc: CaseDocument = {
      id: docId,
      caseId: caseRecord.id,
      collectionId: collectionMap.get(sDoc.collectionName) || null,
      uploadedBy: userId,
      title: sDoc.title,
      originalFilename: sDoc.originalFilename,
      storagePath: storageRel,
      mimeType: sDoc.mimeType,
      sizeBytes: Buffer.byteLength(fullText, 'utf8'),
      sha256Hash: sha256Hex(fullText),
      docCategory: sDoc.docCategory,
      jurisdiction: sDoc.jurisdiction,
      docDate: sDoc.docDate,
      signatureStatus: sDoc.signatureStatus,
      tags: sDoc.tags,
      pageCount: sDoc.pages.length,
      versionNumber: 1,
      versions: [
        {
          versionNumber: 1,
          changeNote: 'Initial sample case import',
          approved: true,
          createdAt: now,
          createdBy: userId,
        },
      ],
      status: 'ready',
      selectedForChat: true,
      reviewFlags,
      sourceUrl: sDoc.sourceUrl || null,
      createdAt: now,
      updatedAt: now,
    };
    store.documents.push(doc);

    if (sDoc.sourceUrl) {
      store.webSources.push({
        id: crypto.randomUUID(),
        caseId: caseRecord.id,
        documentId: docId,
        url: sDoc.sourceUrl,
        title: sDoc.title,
        refreshIntervalHours: 168,
        approved: true,
        lastCheckedAt: now,
        lastHash: sha256Hex(fullText),
        previousSnapshot: null,
        latestSnapshot: fullText.slice(0, 1200),
        status: 'active',
        createdAt: now,
      });
    }
  }

  saveStore();
  return caseRecord;
}

export async function createDocumentAndQueueJob(params: {
  userId: string;
  caseId: string;
  title: string;
  filename: string;
  mimeType: string;
  buffer: Buffer;
  collectionId?: string | null;
  tags?: string[];
  jurisdiction?: string;
  docDate?: string | null;
  sourceUrl?: string | null;
  modelId?: string;
}): Promise<{ document: CaseDocument; job: IndexingJob; duplicateOf?: CaseDocument | null }> {
  assertCaseMember(params.userId, params.caseId);
  const store = loadStore();
  const hash = sha256Hex(params.buffer);
  const existingDup = store.documents.find(
    (d) => d.caseId === params.caseId && d.status !== 'deleted' && d.sha256Hash === hash
  );

  const docId = crypto.randomUUID();
  const safeName = sanitizeFilename(params.filename);
  const storageRel = `${params.caseId}/${docId}/${safeName}`;
  const absPath = resolveSafeStoragePath(UPLOADS_DIR, storageRel);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  fs.writeFileSync(absPath, params.buffer);

  const now = new Date().toISOString();
  const doc: CaseDocument = {
    id: docId,
    caseId: params.caseId,
    collectionId: params.collectionId || null,
    uploadedBy: params.userId,
    title: params.title.trim() || safeName,
    originalFilename: safeName,
    storagePath: storageRel,
    mimeType: params.mimeType,
    sizeBytes: params.buffer.byteLength,
    sha256Hash: hash,
    docCategory: 'case_record',
    jurisdiction: params.jurisdiction || 'India',
    docDate: params.docDate || null,
    signatureStatus: 'unknown',
    tags: params.tags || [],
    pageCount: 1,
    versionNumber: 1,
    versions: [
      {
        versionNumber: 1,
        changeNote: 'Initial upload',
        approved: false,
        createdAt: now,
        createdBy: params.userId,
      },
    ],
    status: 'queued',
    selectedForChat: true,
    reviewFlags: [],
    sourceUrl: params.sourceUrl || null,
    isDuplicateOf: existingDup ? existingDup.id : null,
    createdAt: now,
    updatedAt: now,
  };
  store.documents.push(doc);

  const job: IndexingJob = {
    id: crypto.randomUUID(),
    caseId: params.caseId,
    documentId: docId,
    documentTitle: doc.title,
    stage: 'Queued for extraction',
    status: 'queued',
    progressPercent: 5,
    processedBatches: 0,
    totalBatches: 1,
    attempts: 0,
    maxAttempts: 3,
    createdAt: now,
    updatedAt: now,
  };
  store.jobs.push(job);
  saveStore();

  // Execute indexing job asynchronously in bounded batches (persisting progress)
  void processIndexingJob(job.id, params.modelId).catch(() => {
    // Error is recorded cleanly inside job & document status
  });

  return { document: doc, job, duplicateOf: existingDup || null };
}

export async function processIndexingJob(jobId: string, modelId?: string): Promise<void> {
  const store = loadStore();
  const job = store.jobs.find((j) => j.id === jobId);
  if (!job) return;
  const doc = store.documents.find((d) => d.id === job.documentId);
  if (!doc || doc.status === 'deleted' || doc.status === 'disabled') {
    job.status = 'cancelled';
    job.stage = 'Document removed or disabled';
    saveStore();
    return;
  }

  job.attempts += 1;
  job.status = 'running';
  job.stage = 'Reading pages and checking scan quality';
  job.progressPercent = 18;
  job.updatedAt = new Date().toISOString();
  doc.status = 'processing';
  saveStore();

  try {
    const absPath = resolveSafeStoragePath(UPLOADS_DIR, doc.storagePath);
    const buffer = fs.readFileSync(absPath);

    const pages = await extractDocumentPages({
      buffer,
      mimeType: doc.mimeType,
      filename: doc.originalFilename,
      modelId,
    });

    const latestDoc = store.documents.find((d) => d.id === job.documentId);
    if (!latestDoc || latestDoc.status === 'deleted' || latestDoc.status === 'disabled') {
      job.status = 'cancelled';
      saveStore();
      return;
    }

    const fullCombined = pages.map((p) => p.rawText).join('\n\n');
    doc.pageCount = pages.length;
    doc.docCategory = doc.sourceUrl ? 'web_source' : classifyDocument(doc.title, fullCombined);
    doc.signatureStatus =
      doc.docCategory === 'legislation' || doc.docCategory === 'judgment' || doc.docCategory === 'media_transcript'
        ? 'not_applicable'
        : detectSignatureStatus(fullCombined);

    const allFlags = [];
    const newChunks: DocumentChunk[] = [];
    let chunkIdx = 0;

    for (const p of pages) {
      const cleaned = cleanExtractedPageText(p.rawText, p.pageNumber);
      allFlags.push(...cleaned.reviewFlags);
      const subChunks = splitPageIntoChunks(p.rawText, p.pageNumber);
      for (const sc of subChunks) {
        const subCleaned = cleanExtractedPageText(sc.rawText, p.pageNumber);
        newChunks.push({
          id: crypto.randomUUID(),
          documentId: doc.id,
          caseId: doc.caseId,
          versionNumber: doc.versionNumber,
          chunkIndex: chunkIdx++,
          pageNumber: p.pageNumber,
          sectionRef: p.sectionRef || sc.sectionRef,
          clauseType: detectClauseType(subCleaned.cleanText),
          rawText: sc.rawText,
          cleanText: subCleaned.cleanText,
          startOffset: sc.startOffset,
          endOffset: sc.endOffset,
          bbox: p.usedVisionOcr || cleaned.ocrQualityScore < 0.72 ? { x: 0.08, y: 0.18, width: 0.84, height: 0.35 } : null,
          timestampStart: p.timestampStart || null,
          timestampEnd: p.timestampEnd || null,
          ocrQualityScore: subCleaned.ocrQualityScore,
          uncertainTerms: subCleaned.uncertainTerms,
        });
      }
    }

    // Bounded batch embedding step (never blocks Ready if embeddings API is unavailable)
    const batchSize = 5;
    job.totalBatches = Math.max(1, Math.ceil(newChunks.length / batchSize));
    job.stage = isGeminiConfigured() ? 'Indexing embeddings and full-text evidence' : 'Indexing full-text evidence';
    doc.status = 'indexing';
    saveStore();

    for (let i = 0; i < newChunks.length; i += batchSize) {
      const slice = newChunks.slice(i, i + batchSize);
      if (isGeminiConfigured()) {
        for (const ch of slice) {
          const emb = await generateEmbedding(`${ch.sectionRef}\n${ch.cleanText}`);
          if (emb) ch.embedding = emb;
        }
      }
      job.processedBatches = Math.min(job.totalBatches, Math.floor(i / batchSize) + 1);
      job.progressPercent = Math.min(95, 35 + Math.round((job.processedBatches / job.totalBatches) * 58));
      job.updatedAt = new Date().toISOString();
      saveStore();
    }

    // Remove older chunks for this document version before inserting fresh ones
    store.chunks = store.chunks.filter(
      (c) => !(c.documentId === doc.id && c.versionNumber === doc.versionNumber)
    );
    store.chunks.push(...newChunks);

    doc.reviewFlags = allFlags.slice(0, 20);
    doc.status = 'ready';
    doc.errorMessage = null;
    doc.updatedAt = new Date().toISOString();

    job.status = 'completed';
    job.stage = 'Ready';
    job.progressPercent = 100;
    job.lastError = null;
    job.updatedAt = new Date().toISOString();
    saveStore();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Indexing failed.';
    job.lastError = msg;
    job.updatedAt = new Date().toISOString();
    if (job.attempts < job.maxAttempts) {
      job.status = 'queued';
      job.stage = `Retrying (${job.attempts}/${job.maxAttempts})`;
      saveStore();
    } else {
      job.status = 'failed';
      job.stage = 'Indexing failed';
      doc.status = 'error';
      doc.errorMessage = msg;
      saveStore();
    }
  }
}

export function deleteDocumentAndPurge(userId: string, caseId: string, docId: string): boolean {
  assertCaseMember(userId, caseId);
  const store = loadStore();
  const doc = store.documents.find((d) => d.id === docId && d.caseId === caseId);
  if (!doc) return false;

  // Immediately disable and purge all derived chunks and jobs
  doc.status = 'deleted';
  doc.selectedForChat = false;
  store.chunks = store.chunks.filter((c) => c.documentId !== docId);
  store.jobs = store.jobs.filter((j) => j.documentId !== docId);
  store.webSources = store.webSources.filter((w) => w.documentId !== docId);

  try {
    const absPath = resolveSafeStoragePath(UPLOADS_DIR, doc.storagePath);
    if (fs.existsSync(absPath)) fs.unlinkSync(absPath);
  } catch {
    // Ignore file missing error
  }

  store.documents = store.documents.filter((d) => d.id !== docId);
  saveStore();
  return true;
}

export function updateDocumentChunksCorrection(
  userId: string,
  caseId: string,
  docId: string,
  chunkId: string,
  correctedCleanText: string
): DocumentChunk | null {
  assertCaseMember(userId, caseId);
  const store = loadStore();
  const doc = store.documents.find((d) => d.id === docId && d.caseId === caseId);
  if (!doc) return null;
  const chunk = store.chunks.find((c) => c.id === chunkId && c.documentId === docId);
  if (!chunk) return null;
  chunk.cleanText = correctedCleanText.trim();
  doc.versionNumber += 1;
  doc.versions.push({
    versionNumber: doc.versionNumber,
    changeNote: `Manual text correction on page ${chunk.pageNumber}`,
    approved: true,
    createdAt: new Date().toISOString(),
    createdBy: userId,
  });
  // Update all current chunks of this doc to the new version number so citations match
  for (const c of store.chunks) {
    if (c.documentId === docId) c.versionNumber = doc.versionNumber;
  }
  doc.updatedAt = new Date().toISOString();
  saveStore();
  return chunk;
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (!normA || !normB) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function tokenizeQuery(text: string): string[] {
  const stop = new Set([
    'the', 'is', 'in', 'at', 'of', 'and', 'or', 'to', 'a', 'an', 'for', 'with',
    'what', 'which', 'how', 'when', 'where', 'who', 'can', 'does', 'are', 'this', 'that',
    'from', 'about', 'into', 'please', 'tell', 'me', 'kya', 'hai', 'ka', 'ki', 'ke',
  ]);
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f₹]+/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stop.has(w));
}

export async function retrieveEvidenceForCase(params: {
  userId: string;
  caseId: string;
  query: string;
  recentUserContext?: string;
  selectedDocIds?: string[];
  jurisdiction?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  broadSummary?: boolean;
}): Promise<EvidenceCandidate[]> {
  assertCaseMember(params.userId, params.caseId);
  const store = loadStore();

  const allowedDocs = store.documents.filter((d) => {
    if (d.caseId !== params.caseId) return false;
    if (d.status !== 'ready') return false;
    if (params.selectedDocIds && params.selectedDocIds.length > 0 && !params.selectedDocIds.includes(d.id)) {
      return false;
    }
    if (params.jurisdiction && params.jurisdiction !== 'all') {
      if (!d.jurisdiction.toLowerCase().includes(params.jurisdiction.toLowerCase())) return false;
    }
    if (params.dateFrom && d.docDate && d.docDate < params.dateFrom) return false;
    if (params.dateTo && d.docDate && d.docDate > params.dateTo) return false;
    return true;
  });

  if (allowedDocs.length === 0) return [];
  const docMap = new Map(allowedDocs.map((d) => [d.id, d]));

  const expandedQuery = params.recentUserContext
    ? `${params.query} ${params.recentUserContext.slice(0, 260)}`
    : params.query;
  const terms = tokenizeQuery(expandedQuery);

  let queryEmbedding: number[] | null = null;
  if (isGeminiConfigured() && store.chunks.some((c) => docMap.has(c.documentId) && c.embedding?.length)) {
    queryEmbedding = await generateEmbedding(expandedQuery);
  }

  const candidateChunks = store.chunks.filter(
    (c) => docMap.has(c.documentId) && c.versionNumber === docMap.get(c.documentId)!.versionNumber
  );

  const scored = candidateChunks.map((chunk) => {
    const doc = docMap.get(chunk.documentId)!;
    const hay = `${doc.title} ${chunk.sectionRef} ${chunk.cleanText}`.toLowerCase();
    let keywordHits = 0;
    for (const term of terms) {
      if (hay.includes(term)) keywordHits += 1;
    }
    const keywordScore = terms.length > 0 ? keywordHits / terms.length : 0;
    const semanticScore =
      queryEmbedding && chunk.embedding?.length ? Math.max(0, cosineSimilarity(queryEmbedding, chunk.embedding)) : 0;

    // Slight boost for contrary/exception/pricing clauses when relevant
    let boost = 0;
    if (/except|however|denies|contradict|alarm|shortage|unsigned|blank|tbd/.test(hay)) {
      boost += 0.08;
    }
    if (params.broadSummary) boost += 0.25;

    const score = semanticScore * 0.6 + keywordScore * 0.4 + boost;
    return { chunk, doc, score, keywordScore };
  });

  // Never block Gemini on zero keyword matches: return top sections from allowed docs even if keywordScore === 0!
  const sorted = scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.chunk.pageNumber - b.chunk.pageNumber;
  });

  const maxCount = Math.min(params.limit || (params.broadSummary ? 18 : 12), 24);
  const picked = sorted.slice(0, maxCount);

  // Ensure multi-doc diversity when broad summary or opposing arguments requested
  if (picked.length > 0 && allowedDocs.length > 1) {
    const seenDocIds = new Set(picked.map((p) => p.doc.id));
    for (const doc of allowedDocs) {
      if (!seenDocIds.has(doc.id) && picked.length < maxCount + 2) {
        const firstChunk = candidateChunks.find((c) => c.documentId === doc.id);
        if (firstChunk) {
          picked.push({ chunk: firstChunk, doc, score: 0.05, keywordScore: 0 });
          seenDocIds.add(doc.id);
        }
      }
    }
  }

  return picked.map((p, idx) => ({
    evidenceId: `EV-${idx + 1}`,
    chunk: p.chunk,
    documentTitle: p.doc.title,
    docCategory: p.doc.docCategory,
    signatureStatus: p.doc.signatureStatus,
    sourceUrl: p.doc.sourceUrl || null,
    score: Number(p.score.toFixed(3)),
  }));
}

export function runLocalEvidenceSearch(params: {
  userId: string;
  caseId: string;
  query: string;
  selectedDocIds?: string[];
}): Array<{
  documentId: string;
  documentTitle: string;
  docCategory: string;
  pageNumber: number;
  sectionRef: string;
  snippet: string;
  score: number;
  timestampStart?: string | null;
}> {
  assertCaseMember(params.userId, params.caseId);
  const store = loadStore();
  const terms = tokenizeQuery(params.query);
  const docs = store.documents.filter(
    (d) =>
      d.caseId === params.caseId &&
      d.status === 'ready' &&
      (!params.selectedDocIds?.length || params.selectedDocIds.includes(d.id))
  );
  const docMap = new Map(docs.map((d) => [d.id, d]));

  const results = [];
  for (const ch of store.chunks) {
    const doc = docMap.get(ch.documentId);
    if (!doc) continue;
    const hay = `${doc.title} ${ch.sectionRef} ${ch.cleanText}`.toLowerCase();
    let hits = 0;
    for (const t of terms) {
      if (hay.includes(t)) hits += 1;
    }
    if (terms.length === 0 || hits > 0) {
      results.push({
        documentId: doc.id,
        documentTitle: doc.title,
        docCategory: doc.docCategory,
        pageNumber: ch.pageNumber,
        sectionRef: ch.sectionRef,
        snippet: ch.cleanText.slice(0, 320),
        score: terms.length ? Number((hits / terms.length).toFixed(2)) : 0.5,
        timestampStart: ch.timestampStart || null,
      });
    }
  }
  return results.sort((a, b) => b.score - a.score).slice(0, 15);
}

export function createThread(userId: string, caseId: string, title: string, mode: ResearchMode, language: LanguageOption): ChatThread {
  assertCaseMember(userId, caseId);
  const store = loadStore();
  const now = new Date().toISOString();
  const thread: ChatThread = {
    id: crypto.randomUUID(),
    caseId,
    userId,
    title: title.slice(0, 80) || 'New Research',
    mode,
    language,
    createdAt: now,
    updatedAt: now,
  };
  store.threads.push(thread);
  saveStore();
  return thread;
}
