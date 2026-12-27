export type DocCategory =
  | 'agreement'
  | 'legislation'
  | 'judgment'
  | 'case_record'
  | 'web_source'
  | 'media_transcript'
  | 'note';

export type DocStatus =
  | 'queued'
  | 'processing'
  | 'ocr_review'
  | 'indexing'
  | 'ready'
  | 'error'
  | 'disabled'
  | 'deleted';

export type SignatureStatus = 'signed' | 'unsigned' | 'unknown' | 'not_applicable';

export type ResearchMode =
  | 'general'
  | 'agreement_review'
  | 'risk_analysis'
  | 'student_explainer'
  | 'timeline'
  | 'opposing_arguments'
  | 'custom_template';

export type LanguageOption = 'english' | 'hindi' | 'hinglish';

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  role: 'lawyer' | 'student' | 'researcher';
  preferredLanguage: LanguageOption;
  selectedModel: string;
  emailConfirmed: boolean;
  isDemo?: boolean;
  createdAt: string;
}

export interface CaseMatter {
  id: string;
  ownerId: string;
  title: string;
  matterNumber: string;
  jurisdiction: string;
  court: string;
  clientRole: string;
  summary: string;
  isSample: boolean;
  memberIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Collection {
  id: string;
  caseId: string;
  name: string;
  description: string;
  createdAt: string;
}

export interface BBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DocumentChunk {
  id: string;
  documentId: string;
  caseId: string;
  versionNumber: number;
  chunkIndex: number;
  pageNumber: number;
  sectionRef: string;
  clauseType: string;
  rawText: string;
  cleanText: string;
  startOffset: number;
  endOffset: number;
  bbox?: BBox | null;
  timestampStart?: string | null;
  timestampEnd?: string | null;
  ocrQualityScore: number;
  uncertainTerms: string[];
  embedding?: number[];
}

export interface DocumentVersion {
  versionNumber: number;
  changeNote: string;
  approved: boolean;
  createdAt: string;
  createdBy: string;
}

export interface ReviewFlag {
  pageNumber: number;
  reason: string;
  term?: string;
}

export interface CaseDocument {
  id: string;
  caseId: string;
  collectionId: string | null;
  uploadedBy: string;
  title: string;
  originalFilename: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  sha256Hash: string;
  docCategory: DocCategory;
  jurisdiction: string;
  docDate: string | null;
  signatureStatus: SignatureStatus;
  tags: string[];
  pageCount: number;
  versionNumber: number;
  versions: DocumentVersion[];
  status: DocStatus;
  errorMessage?: string | null;
  selectedForChat: boolean;
  reviewFlags: ReviewFlag[];
  sourceUrl?: string | null;
  isDuplicateOf?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IndexingJob {
  id: string;
  caseId: string;
  documentId: string;
  documentTitle: string;
  stage: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  progressPercent: number;
  processedBatches: number;
  totalBatches: number;
  attempts: number;
  maxAttempts: number;
  lastError?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CitationRef {
  id: string;
  evidenceId: string;
  documentId: string;
  documentTitle: string;
  docCategory: DocCategory;
  versionNumber: number;
  pageNumber: number;
  sectionRef: string;
  quote: string;
  startOffset: number;
  endOffset: number;
  bbox?: BBox | null;
  timestampStart?: string | null;
  timestampEnd?: string | null;
  sourceUrl?: string | null;
  precisionNote?: string | null;
  verified: boolean;
  classification?: 'allegation' | 'finding' | 'obligation' | 'optional_service' | 'target' | 'proposal' | 'statute' | 'evidence';
}

export interface VerifiedClaim {
  statement: string;
  classification: CitationRef['classification'];
  evidenceId: string;
  quote: string;
  verified: boolean;
}

export interface ChatMessage {
  id: string;
  threadId: string;
  caseId: string;
  role: 'user' | 'assistant';
  content: string;
  claims: VerifiedClaim[];
  citations: CitationRef[];
  gaps: string[];
  contraryNotes?: string[];
  modelUsed?: string;
  verified: boolean;
  isLocalSearch?: boolean;
  error?: string | null;
  createdAt: string;
}

export interface ChatThread {
  id: string;
  caseId: string;
  userId: string;
  title: string;
  mode: ResearchMode;
  language: LanguageOption;
  createdAt: string;
  updatedAt: string;
}

export interface SavedAnswer {
  id: string;
  caseId: string;
  userId: string;
  messageId?: string | null;
  title: string;
  content: string;
  citations: CitationRef[];
  tags: string[];
  createdAt: string;
}

export interface WebSourceRecord {
  id: string;
  caseId: string;
  documentId?: string | null;
  url: string;
  title: string;
  refreshIntervalHours: number;
  approved: boolean;
  lastCheckedAt?: string | null;
  lastHash: string;
  previousSnapshot?: string | null;
  latestSnapshot?: string | null;
  diffSummary?: string | null;
  status: 'active' | 'pending_approval' | 'blocked' | 'error';
  errorMessage?: string | null;
  createdAt: string;
}

export interface ResearchTemplate {
  id: string;
  userId: string;
  caseId?: string | null;
  name: string;
  description: string;
  promptTemplate: string;
  createdAt: string;
}

export interface ExportReport {
  id: string;
  caseId: string;
  title: string;
  format: 'pdf' | 'docx';
  citationCount: number;
  downloadToken?: string;
  createdAt: string;
}

export interface AppRuntimeStatus {
  supabaseConfigured: boolean;
  geminiConfigured: boolean;
  selectedModel: string;
  availableModels: Array<{ id: string; label: string; description: string; paid?: boolean }>;
  mode: 'supabase' | 'local';
}

export type WorkspaceView =
  | 'chat'
  | 'history'
  | 'saved'
  | 'knowledge'
  | 'cases'
  | 'web_sources'
  | 'reports'
  | 'settings';
