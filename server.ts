import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { getSiteUrl, isGeminiConfigured, isSupabaseConfigured } from './src/server/env.js';
import { generateDocxReport, generatePdfReport } from './src/server/exporters.js';
import { extractCleanTextFromHtml, extractUrlsFromSitemap } from './src/server/extractors.js';
import {
  SELECTABLE_MODELS,
  formatGeminiError,
  generateVerifiedLegalAnswer,
  normalizeModelId,
  testGeminiConnection,
} from './src/server/gemini.js';
import {
  ALLOWED_UPLOAD_MIMES,
  MAX_UPLOAD_BYTES,
  resolveSafeStoragePath,
  sanitizeFilename,
  sha256Hex,
  signDownloadToken,
  validateSafePublicUrl,
  verifyDownloadToken,
} from './src/server/security.js';
import {
  UPLOADS_DIR,
  assertCaseMember,
  authenticateLocalUser,
  confirmLocalEmail,
  createCase,
  createDocumentAndQueueJob,
  createIsolatedDemoSession,
  createThread,
  deleteDocumentAndPurge,
  getUserBySessionToken,
  listUserCases,
  loadStore,
  processIndexingJob,
  registerLocalUser,
  requestPasswordResetLocal,
  resetPasswordLocal,
  retrieveEvidenceForCase,
  revokeSessionToken,
  runLocalEvidenceSearch,
  saveStore,
  seedSampleCaseForUser,
  updateDocumentChunksCorrection,
  updateUserPreferences,
} from './src/server/store.js';
import { getSupabaseAdmin, getSupabasePublic, verifySupabaseUserToken } from './src/server/supabase.js';
import type { CitationRef, LanguageOption, ResearchMode, UserProfile } from './src/shared/types.js';

const PORT = Number(process.env.PORT || 3000);
const SESSION_COOKIE = 'caseleaf_session';

interface AuthedRequest extends Request {
  user?: UserProfile;
  sessionToken?: string;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

function setSessionCookie(req: Request, res: Response, token: string) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${7 * 24 * 60 * 60}`,
  ];
  if (isHttps) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearSessionCookie(res: Response) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; Max-Age=0`);
}

function extractToken(req: Request): string {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie);
  return cookies[SESSION_COOKIE] || '';
}

async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractToken(req);
  if (!token) {
    res.status(401).json({ error: 'Please sign in to access your research workspace.' });
    return;
  }

  // First try local isolated workspace session
  const localUser = getUserBySessionToken(token);
  if (localUser) {
    req.user = localUser;
    req.sessionToken = token;
    next();
    return;
  }

  // Then try Supabase Auth JWT when configured
  if (isSupabaseConfigured()) {
    const sbUser = await verifySupabaseUserToken(token);
    if (sbUser) {
      req.user = {
        id: sbUser.id,
        email: sbUser.email || '',
        fullName: (sbUser.user_metadata?.full_name as string) || sbUser.email?.split('@')[0] || 'User',
        role: (sbUser.user_metadata?.role as 'lawyer' | 'student' | 'researcher') || 'lawyer',
        preferredLanguage: 'english',
        selectedModel: 'gemini-helium',
        emailConfirmed: Boolean(sbUser.email_confirmed_at),
        createdAt: sbUser.created_at,
      };
      req.sessionToken = token;
      next();
      return;
    }
  }

  res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
}

function handleCaseError(err: unknown, res: Response) {
  const msg = err instanceof Error ? err.message : 'Request failed.';
  if (msg === 'FORBIDDEN_CASE_ACCESS') {
    res.status(403).json({ error: 'You do not have permission to access this case matter.' });
    return;
  }
  res.status(400).json({ error: msg });
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

// Verify Origin/custom header on cookie-authenticated mutations
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const hasBearer = req.headers.authorization?.startsWith('Bearer ');
    const hasCookie = Boolean(parseCookies(req.headers.cookie)[SESSION_COOKIE]);
    if (hasCookie && !hasBearer) {
      const origin = req.headers.origin;
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      if (origin && host) {
        try {
          const originHost = new URL(origin).host;
          if (originHost !== String(host).split(',')[0].trim()) {
            res.status(403).json({ error: 'Cross-origin mutation blocked.' });
            return;
          }
        } catch {
          res.status(403).json({ error: 'Invalid request origin.' });
          return;
        }
      }
    }
  }
  next();
});

// ---- Status & Model Discovery ----
app.get('/api/status', (_req, res) => {
  res.json({
    supabaseConfigured: isSupabaseConfigured(),
    geminiConfigured: isGeminiConfigured(),
    selectedModel: 'gemini-helium',
    availableModels: SELECTABLE_MODELS,
    mode: isSupabaseConfigured() ? 'supabase' : 'local',
  });
});

app.get('/api/models', requireAuth, (req: AuthedRequest, res) => {
  res.json({
    geminiConfigured: isGeminiConfigured(),
    selectedModel: req.user?.selectedModel || 'gemini-helium',
    models: SELECTABLE_MODELS,
  });
});

app.post('/api/models/test', requireAuth, async (req: AuthedRequest, res) => {
  const schema = z.object({ modelId: z.string().optional() });
  const parsed = schema.safeParse(req.body || {});
  const modelId = parsed.success ? parsed.data.modelId : req.user?.selectedModel;
  const result = await testGeminiConnection(modelId);
  res.json(result);
});

// ---- Auth Routes ----
app.post('/api/auth/register', async (req, res) => {
  const schema = z.object({
    email: z.string().email('Please enter a valid email address.'),
    password: z.string().min(8, 'Password must be at least 8 characters.'),
    fullName: z.string().min(1).max(100).optional(),
    role: z.enum(['lawyer', 'student', 'researcher']).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
    return;
  }

  try {
    if (isSupabaseConfigured()) {
      const sb = getSupabasePublic()!;
      const siteUrl = getSiteUrl(req.headers.host);
      const { data, error } = await sb.auth.signUp({
        email: parsed.data.email,
        password: parsed.data.password,
        options: {
          emailRedirectTo: `${siteUrl}/`,
          data: {
            full_name: parsed.data.fullName || '',
            role: parsed.data.role || 'lawyer',
          },
        },
      });
      if (error) {
        res.status(400).json({ error: error.message });
        return;
      }
      res.status(201).json({
        message: 'Account created. Please check your email to confirm your address before signing in.',
        requiresEmailConfirmation: !data.session,
        user: data.user ? { id: data.user.id, email: data.user.email } : null,
      });
      return;
    }

    const { user, confirmToken } = registerLocalUser({
      email: parsed.data.email,
      password: parsed.data.password,
      fullName: parsed.data.fullName || '',
      role: parsed.data.role || 'lawyer',
    });
    const siteUrl = getSiteUrl(req.headers.host);
    // Auto-issue session so user can confirm inline or immediately test workspace isolation
    const login = authenticateLocalUser(parsed.data.email, parsed.data.password);
    setSessionCookie(req, res, login.token);
    res.status(201).json({
      user,
      token: login.token,
      message: 'Account created. In local preview mode, you can confirm your email using the verification link below.',
      localConfirmUrl: `${siteUrl}/?confirm=${encodeURIComponent(confirmToken)}`,
      requiresEmailConfirmation: false,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Registration failed.' });
  }
});

app.post('/api/auth/confirm', (req, res) => {
  const token = String(req.body?.token || '').trim();
  if (!token) {
    res.status(400).json({ error: 'Confirmation token is missing.' });
    return;
  }
  const ok = confirmLocalEmail(token);
  if (!ok) {
    res.status(400).json({ error: 'This confirmation link is invalid or was already used.' });
    return;
  }
  res.json({ ok: true, message: 'Email address confirmed.' });
});

app.post('/api/auth/login', async (req, res) => {
  const schema = z.object({
    email: z.string().email(),
    password: z.string().min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email and password.' });
    return;
  }
  try {
    if (isSupabaseConfigured()) {
      const sb = getSupabasePublic()!;
      const { data, error } = await sb.auth.signInWithPassword({
        email: parsed.data.email,
        password: parsed.data.password,
      });
      if (error || !data.session) {
        res.status(401).json({ error: error?.message || 'Invalid email or password.' });
        return;
      }
      setSessionCookie(req, res, data.session.access_token);
      res.json({
        token: data.session.access_token,
        user: {
          id: data.user.id,
          email: data.user.email || '',
          fullName: (data.user.user_metadata?.full_name as string) || data.user.email?.split('@')[0] || 'User',
          role: (data.user.user_metadata?.role as 'lawyer' | 'student' | 'researcher') || 'lawyer',
          preferredLanguage: 'english',
          selectedModel: 'gemini-helium',
          emailConfirmed: Boolean(data.user.email_confirmed_at),
          createdAt: data.user.created_at,
        },
      });
      return;
    }

    const { user, token } = authenticateLocalUser(parsed.data.email, parsed.data.password);
    setSessionCookie(req, res, token);
    res.json({ user, token });
  } catch (err) {
    res.status(401).json({ error: err instanceof Error ? err.message : 'Sign-in failed.' });
  }
});

app.post('/api/auth/demo', (req, res) => {
  try {
    const { user, token, caseId } = createIsolatedDemoSession();
    setSessionCookie(req, res, token);
    res.json({ user, token, caseId });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Could not open sample workspace.' });
  }
});

app.post('/api/auth/forgot', async (req, res) => {
  const email = String(req.body?.email || '').trim();
  if (!email || !email.includes('@')) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (isSupabaseConfigured()) {
    const sb = getSupabasePublic()!;
    const siteUrl = getSiteUrl(req.headers.host);
    await sb.auth.resetPasswordForEmail(email, { redirectTo: `${siteUrl}/` });
    res.json({ message: 'If an account matches that email, a password reset link has been sent.' });
    return;
  }
  const { resetToken } = requestPasswordResetLocal(email);
  const siteUrl = getSiteUrl(req.headers.host);
  res.json({
    message: 'If an account matches that email, a reset link is ready.',
    localResetUrl: resetToken ? `${siteUrl}/?reset=${encodeURIComponent(resetToken)}` : undefined,
  });
});

app.post('/api/auth/reset', (req, res) => {
  const schema = z.object({
    token: z.string().min(6),
    password: z.string().min(8, 'New password must be at least 8 characters.'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid reset request.' });
    return;
  }
  const ok = resetPasswordLocal(parsed.data.token, parsed.data.password);
  if (!ok) {
    res.status(400).json({ error: 'Reset token is invalid or expired.' });
    return;
  }
  res.json({ ok: true, message: 'Password updated. You can now sign in.' });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

app.patch('/api/auth/preferences', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    fullName: z.string().max(100).optional(),
    preferredLanguage: z.enum(['english', 'hindi', 'hinglish']).optional(),
    selectedModel: z.string().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid preferences.' });
    return;
  }
  const safeModel = parsed.data.selectedModel ? normalizeModelId(parsed.data.selectedModel) : undefined;
  const updated = updateUserPreferences(req.user!.id, {
    fullName: parsed.data.fullName,
    preferredLanguage: parsed.data.preferredLanguage,
    selectedModel: safeModel,
  });
  res.json({ user: updated || { ...req.user, ...parsed.data, selectedModel: safeModel || req.user!.selectedModel } });
});

app.post('/api/auth/logout', (req, res) => {
  const token = extractToken(req);
  if (token) revokeSessionToken(token);
  clearSessionCookie(res);
  res.json({ ok: true });
});

// ---- Cases ----
app.get('/api/cases', requireAuth, (req: AuthedRequest, res) => {
  const cases = listUserCases(req.user!.id);
  const store = loadStore();
  const enriched = cases.map((c) => ({
    ...c,
    documentCount: store.documents.filter((d) => d.caseId === c.id && d.status !== 'deleted').length,
    threadCount: store.threads.filter((t) => t.caseId === c.id && t.userId === req.user!.id).length,
  }));
  res.json({ cases: enriched });
});

app.post('/api/cases', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    title: z.string().min(2).max(160),
    matterNumber: z.string().max(80).optional(),
    jurisdiction: z.string().max(80).optional(),
    court: z.string().max(120).optional(),
    clientRole: z.string().max(100).optional(),
    summary: z.string().max(1200).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid case details.' });
    return;
  }
  const c = createCase(req.user!.id, parsed.data);
  res.status(201).json({ case: c });
});

app.post('/api/cases/sample', requireAuth, (req: AuthedRequest, res) => {
  const c = seedSampleCaseForUser(req.user!.id);
  res.json({ case: c });
});

app.patch('/api/cases/:caseId', requireAuth, (req: AuthedRequest, res) => {
  try {
    const c = assertCaseMember(req.user!.id, String(req.params.caseId));
    const schema = z.object({
      title: z.string().min(2).max(160).optional(),
      matterNumber: z.string().max(80).optional(),
      jurisdiction: z.string().max(80).optional(),
      court: z.string().max(120).optional(),
      clientRole: z.string().max(100).optional(),
      summary: z.string().max(1200).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid case update.' });
      return;
    }
    Object.assign(c, parsed.data, { updatedAt: new Date().toISOString() });
    saveStore();
    res.json({ case: c });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.delete('/api/cases/:caseId', requireAuth, (req: AuthedRequest, res) => {
  try {
    const c = assertCaseMember(req.user!.id, String(req.params.caseId));
    if (c.ownerId !== req.user!.id) {
      res.status(403).json({ error: 'Only the case owner can delete this case.' });
      return;
    }
    const store = loadStore();
    const docs = store.documents.filter((d) => d.caseId === c.id);
    for (const d of docs) {
      deleteDocumentAndPurge(req.user!.id, c.id, d.id);
    }
    store.collections = store.collections.filter((x) => x.caseId !== c.id);
    store.threads = store.threads.filter((x) => x.caseId !== c.id);
    store.messages = store.messages.filter((x) => x.caseId !== c.id);
    store.savedAnswers = store.savedAnswers.filter((x) => x.caseId !== c.id);
    store.webSources = store.webSources.filter((x) => x.caseId !== c.id);
    store.cases = store.cases.filter((x) => x.id !== c.id);
    saveStore();
    res.json({ ok: true });
  } catch (err) {
    handleCaseError(err, res);
  }
});

// ---- Collections ----
app.get('/api/cases/:caseId/collections', requireAuth, (req: AuthedRequest, res) => {
  try {
    assertCaseMember(req.user!.id, String(req.params.caseId));
    const store = loadStore();
    res.json({ collections: store.collections.filter((c) => c.caseId === String(req.params.caseId)) });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.post('/api/cases/:caseId/collections', requireAuth, (req: AuthedRequest, res) => {
  try {
    assertCaseMember(req.user!.id, String(req.params.caseId));
    const name = String(req.body?.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Collection name is required.' });
      return;
    }
    const store = loadStore();
    const col = {
      id: crypto.randomUUID(),
      caseId: String(req.params.caseId),
      name: name.slice(0, 80),
      description: String(req.body?.description || '').slice(0, 240),
      createdAt: new Date().toISOString(),
    };
    store.collections.push(col);
    saveStore();
    res.status(201).json({ collection: col });
  } catch (err) {
    handleCaseError(err, res);
  }
});

// ---- Documents & Knowledge Base ----
app.get('/api/cases/:caseId/documents', requireAuth, (req: AuthedRequest, res) => {
  try {
    assertCaseMember(req.user!.id, String(req.params.caseId));
    const store = loadStore();
    const docs = store.documents
      .filter((d) => d.caseId === String(req.params.caseId) && d.status !== 'deleted')
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    res.json({ documents: docs });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.post('/api/cases/:caseId/documents/upload', requireAuth, upload.single('file'), async (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    assertCaseMember(req.user!.id, caseId);
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Please select a file to upload.' });
      return;
    }
    const ext = path.extname(file.originalname).toLowerCase();
    const mimeOk =
      ALLOWED_UPLOAD_MIMES.has(file.mimetype) ||
      ['.pdf', '.docx', '.txt', '.md', '.csv', '.xlsx', '.xls', '.png', '.jpg', '.jpeg', '.webp', '.mp3', '.wav', '.m4a', '.mp4', '.webm'].includes(ext);
    if (!mimeOk) {
      res.status(400).json({ error: 'Unsupported file type. Upload PDF, DOCX, TXT, Markdown, CSV/XLSX, images, audio, or video.' });
      return;
    }

    const tags = typeof req.body?.tags === 'string'
      ? req.body.tags.split(',').map((t: string) => t.trim()).filter(Boolean).slice(0, 10)
      : [];

    const result = await createDocumentAndQueueJob({
      userId: req.user!.id,
      caseId,
      title: String(req.body?.title || file.originalname.replace(/\.[^.]+$/, '')),
      filename: file.originalname,
      mimeType: file.mimetype || 'application/octet-stream',
      buffer: file.buffer,
      collectionId: req.body?.collectionId || null,
      tags,
      jurisdiction: req.body?.jurisdiction || 'India',
      docDate: req.body?.docDate || null,
      modelId: req.user?.selectedModel,
    });
    res.status(201).json(result);
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.post('/api/cases/:caseId/documents/paste', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    assertCaseMember(req.user!.id, caseId);
    const schema = z.object({
      title: z.string().min(2).max(160),
      text: z.string().min(10).max(200000),
      tags: z.array(z.string()).optional(),
      collectionId: z.string().nullable().optional(),
      jurisdiction: z.string().optional(),
      docDate: z.string().nullable().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Please enter a title and text.' });
      return;
    }
    const buf = Buffer.from(parsed.data.text, 'utf8');
    const result = await createDocumentAndQueueJob({
      userId: req.user!.id,
      caseId,
      title: parsed.data.title,
      filename: `${sanitizeFilename(parsed.data.title)}.txt`,
      mimeType: 'text/plain',
      buffer: buf,
      collectionId: parsed.data.collectionId || null,
      tags: parsed.data.tags || ['Pasted Note'],
      jurisdiction: parsed.data.jurisdiction || 'India',
      docDate: parsed.data.docDate || null,
      modelId: req.user?.selectedModel,
    });
    res.status(201).json(result);
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.get('/api/cases/:caseId/documents/:docId', requireAuth, (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    const docId = String(req.params.docId);
    assertCaseMember(req.user!.id, caseId);
    const store = loadStore();
    const doc = store.documents.find((d) => d.id === docId && d.caseId === caseId && d.status !== 'deleted');
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const chunks = store.chunks
      .filter((c) => c.documentId === docId && c.versionNumber === doc.versionNumber)
      .sort((a, b) => a.pageNumber - b.pageNumber || a.chunkIndex - b.chunkIndex);
    res.json({ document: doc, chunks });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.patch('/api/cases/:caseId/documents/:docId', requireAuth, (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    const docId = String(req.params.docId);
    assertCaseMember(req.user!.id, caseId);
    const store = loadStore();
    const doc = store.documents.find((d) => d.id === docId && d.caseId === caseId && d.status !== 'deleted');
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    if (typeof req.body?.selectedForChat === 'boolean') doc.selectedForChat = req.body.selectedForChat;
    if (typeof req.body?.title === 'string' && req.body.title.trim()) doc.title = req.body.title.trim().slice(0, 160);
    if (Array.isArray(req.body?.tags)) doc.tags = req.body.tags.map((t: unknown) => String(t).trim()).filter(Boolean).slice(0, 12);
    if (req.body?.collectionId !== undefined) doc.collectionId = req.body.collectionId || null;
    if (typeof req.body?.jurisdiction === 'string') doc.jurisdiction = req.body.jurisdiction.trim().slice(0, 80);
    if (req.body?.docDate !== undefined) doc.docDate = req.body.docDate || null;
    if (typeof req.body?.chunkId === 'string' && typeof req.body?.correctedText === 'string') {
      updateDocumentChunksCorrection(req.user!.id, caseId, docId, req.body.chunkId, req.body.correctedText);
    }
    doc.updatedAt = new Date().toISOString();
    saveStore();
    res.json({ document: doc });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.post('/api/cases/:caseId/documents/:docId/reprocess', requireAuth, (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    const docId = String(req.params.docId);
    assertCaseMember(req.user!.id, caseId);
    const store = loadStore();
    const doc = store.documents.find((d) => d.id === docId && d.caseId === caseId && d.status !== 'deleted');
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const job = {
      id: crypto.randomUUID(),
      caseId,
      documentId: docId,
      documentTitle: doc.title,
      stage: 'Queued for reprocessing',
      status: 'queued' as const,
      progressPercent: 5,
      processedBatches: 0,
      totalBatches: 1,
      attempts: 0,
      maxAttempts: 3,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    store.jobs.push(job);
    doc.status = 'queued';
    saveStore();
    void processIndexingJob(job.id, req.user?.selectedModel).catch(() => {});
    res.json({ job });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.post('/api/cases/:caseId/documents/:docId/download-link', requireAuth, (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    const docId = String(req.params.docId);
    assertCaseMember(req.user!.id, caseId);
    const store = loadStore();
    const doc = store.documents.find((d) => d.id === docId && d.caseId === caseId && d.status !== 'deleted');
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    const expiresAt = Date.now() + 5 * 60 * 1000;
    const token = signDownloadToken({
      resourceType: 'document',
      resourceId: doc.id,
      caseId,
      userId: req.user!.id,
      expiresAt,
    });
    res.json({
      url: `/api/download/${encodeURIComponent(token)}`,
      expiresAt,
      mimeType: doc.mimeType,
      filename: doc.originalFilename,
    });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.get('/api/download/:token', (req, res) => {
  const payload = verifyDownloadToken(String(req.params.token));
  if (!payload) {
    res.status(403).json({ error: 'This private download link is invalid or has expired.' });
    return;
  }
  try {
    assertCaseMember(payload.userId, payload.caseId);
  } catch {
    res.status(403).json({ error: 'Access denied.' });
    return;
  }
  const store = loadStore();
  if (payload.resourceType === 'document') {
    const doc = store.documents.find(
      (d) => d.id === payload.resourceId && d.caseId === payload.caseId && d.status !== 'deleted'
    );
    if (!doc) {
      res.status(404).json({ error: 'Document is no longer available.' });
      return;
    }
    const absPath = resolveSafeStoragePath(UPLOADS_DIR, doc.storagePath);
    if (!fs.existsSync(absPath)) {
      res.status(404).json({ error: 'Original file missing from private storage.' });
      return;
    }
    res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `inline; filename="${sanitizeFilename(doc.originalFilename)}"`);
    fs.createReadStream(absPath).pipe(res);
    return;
  }

  const report = store.reports.find((r) => r.id === payload.resourceId && r.caseId === payload.caseId);
  if (!report) {
    res.status(404).json({ error: 'Report not found.' });
    return;
  }
  const absPath = resolveSafeStoragePath(UPLOADS_DIR, report.storagePath);
  if (!fs.existsSync(absPath)) {
    res.status(404).json({ error: 'Report file not found.' });
    return;
  }
  const mime =
    report.format === 'pdf'
      ? 'application/pdf'
      : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${sanitizeFilename(report.title)}.${report.format}"`
  );
  fs.createReadStream(absPath).pipe(res);
});

app.delete('/api/cases/:caseId/documents/:docId', requireAuth, (req: AuthedRequest, res) => {
  try {
    const ok = deleteDocumentAndPurge(req.user!.id, String(req.params.caseId), String(req.params.docId));
    if (!ok) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    handleCaseError(err, res);
  }
});

// ---- Indexing Jobs ----
app.get('/api/cases/:caseId/jobs', requireAuth, (req: AuthedRequest, res) => {
  try {
    assertCaseMember(req.user!.id, String(req.params.caseId));
    const store = loadStore();
    const jobs = store.jobs
      .filter((j) => j.caseId === String(req.params.caseId))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 30);
    res.json({ jobs });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.post('/api/cases/:caseId/jobs/:jobId/retry', requireAuth, (req: AuthedRequest, res) => {
  try {
    assertCaseMember(req.user!.id, String(req.params.caseId));
    const store = loadStore();
    const job = store.jobs.find((j) => j.id === String(req.params.jobId) && j.caseId === String(req.params.caseId));
    if (!job) {
      res.status(404).json({ error: 'Job not found.' });
      return;
    }
    job.status = 'queued';
    job.attempts = 0;
    job.lastError = null;
    saveStore();
    void processIndexingJob(job.id, req.user?.selectedModel).catch(() => {});
    res.json({ job });
  } catch (err) {
    handleCaseError(err, res);
  }
});

// ---- Suggested Questions based on selected sources ----
app.get('/api/cases/:caseId/suggestions', requireAuth, (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    assertCaseMember(req.user!.id, caseId);
    const store = loadStore();
    const docs = store.documents.filter((d) => d.caseId === caseId && d.status === 'ready' && d.selectedForChat);
    const cats = new Set(docs.map((d) => d.docCategory));
    const hasMissingPrice = docs.some((d) => d.reviewFlags.some((f) => /price/i.test(f.reason)));
    const hasTranscript = cats.has('media_transcript');
    const suggestions: string[] = [];

    if (cats.has('agreement')) {
      suggestions.push('Is the draft agreement signed, and what are the liability caps and exceptions?');
    }
    if (hasMissingPrice) {
      suggestions.push('What is the exact storage price per MT, and what pricing contradictions exist across the records?');
    }
    if (hasTranscript) {
      suggestions.push('Compare the dispatch supervisor call transcript against the Respondent’s power-grid defence.');
    }
    if (cats.has('legislation') || cats.has('judgment')) {
      suggestions.push('Explain Sections 73 and 74 of the Indian Contract Act in simple terms for this dispute.');
    }
    if (suggestions.length < 4 && docs.length > 0) {
      suggestions.push('Build a chronological timeline of every dated event across the selected documents.');
      suggestions.push('List the strongest opposing arguments and remaining evidentiary gaps.');
    }
    res.json({ suggestions: suggestions.slice(0, 4) });
  } catch (err) {
    handleCaseError(err, res);
  }
});

// ---- Threads & Chat ----
app.get('/api/cases/:caseId/threads', requireAuth, (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    assertCaseMember(req.user!.id, caseId);
    const store = loadStore();
    const q = String(req.query.q || '').trim().toLowerCase();
    let threads = store.threads
      .filter((t) => t.caseId === caseId && t.userId === req.user!.id)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    if (q) {
      const matchingThreadIds = new Set(
        store.messages
          .filter((m) => m.caseId === caseId && m.content.toLowerCase().includes(q))
          .map((m) => m.threadId)
      );
      threads = threads.filter((t) => t.title.toLowerCase().includes(q) || matchingThreadIds.has(t.id));
    }
    res.json({ threads });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.get('/api/cases/:caseId/threads/:threadId/messages', requireAuth, (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    const threadId = String(req.params.threadId);
    assertCaseMember(req.user!.id, caseId);
    const store = loadStore();
    const thread = store.threads.find((t) => t.id === threadId && t.caseId === caseId && t.userId === req.user!.id);
    if (!thread) {
      res.status(404).json({ error: 'Research thread not found.' });
      return;
    }
    const messages = store.messages
      .filter((m) => m.threadId === threadId && m.caseId === caseId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    res.json({ thread, messages });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.delete('/api/cases/:caseId/threads/:threadId', requireAuth, (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    const threadId = String(req.params.threadId);
    assertCaseMember(req.user!.id, caseId);
    const store = loadStore();
    const thread = store.threads.find((t) => t.id === threadId && t.caseId === caseId && t.userId === req.user!.id);
    if (!thread) {
      res.status(404).json({ error: 'Research thread not found.' });
      return;
    }
    store.threads = store.threads.filter((t) => t.id !== threadId);
    store.messages = store.messages.filter((m) => m.threadId !== threadId);
    saveStore();
    res.json({ ok: true });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.delete('/api/cases/:caseId/messages/:messageId', requireAuth, (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    const messageId = String(req.params.messageId);
    assertCaseMember(req.user!.id, caseId);
    const store = loadStore();
    const msg = store.messages.find((m) => m.id === messageId && m.caseId === caseId);
    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    const thread = store.threads.find((t) => t.id === msg.threadId && t.userId === req.user!.id);
    if (!thread) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    store.messages = store.messages.filter((m) => m.id !== messageId);
    saveStore();
    res.json({ ok: true });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.post('/api/cases/:caseId/chat', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    assertCaseMember(req.user!.id, caseId);
    const schema = z.object({
      threadId: z.string().nullable().optional(),
      question: z.string().min(1).max(4000),
      selectedDocIds: z.array(z.string()).optional(),
      mode: z.enum([
        'general',
        'agreement_review',
        'risk_analysis',
        'student_explainer',
        'timeline',
        'opposing_arguments',
        'custom_template',
      ]).optional(),
      language: z.enum(['english', 'hindi', 'hinglish']).optional(),
      modelId: z.string().optional(),
      jurisdiction: z.string().optional(),
      dateFrom: z.string().optional(),
      dateTo: z.string().optional(),
      customInstruction: z.string().max(2000).optional(),
      replaceMessageId: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid legal research question.' });
      return;
    }

    const store = loadStore();
    const mode: ResearchMode = parsed.data.mode || 'general';
    const language: LanguageOption = parsed.data.language || req.user!.preferredLanguage || 'english';

    let thread = parsed.data.threadId
      ? store.threads.find((t) => t.id === parsed.data.threadId && t.caseId === caseId && t.userId === req.user!.id)
      : undefined;
    if (!thread) {
      thread = createThread(req.user!.id, caseId, parsed.data.question.slice(0, 64), mode, language);
    }

    if (parsed.data.replaceMessageId) {
      const idx = store.messages.findIndex((m) => m.id === parsed.data.replaceMessageId && m.threadId === thread!.id);
      if (idx >= 0) {
        store.messages = store.messages.filter(
          (m) => !(m.threadId === thread!.id && store.messages.indexOf(m) >= idx)
        );
      }
    }

    const userMsg = {
      id: crypto.randomUUID(),
      threadId: thread.id,
      caseId,
      role: 'user' as const,
      content: parsed.data.question.trim(),
      claims: [],
      citations: [],
      gaps: [],
      verified: true,
      createdAt: new Date().toISOString(),
    };
    store.messages.push(userMsg);
    thread.updatedAt = new Date().toISOString();
    saveStore();

    const priorMsgs = store.messages
      .filter((m) => m.threadId === thread!.id && m.id !== userMsg.id)
      .slice(-6);
    const recentUserContext = priorMsgs
      .filter((m) => m.role === 'user')
      .map((m) => m.content)
      .join(' ');

    const isBroadSummary =
      ['agreement_review', 'risk_analysis', 'timeline', 'opposing_arguments'].includes(mode) ||
      /summari[sz]e|overview|all clauses|every issue|full review|timeline/i.test(parsed.data.question);

    const evidence = await retrieveEvidenceForCase({
      userId: req.user!.id,
      caseId,
      query: parsed.data.question,
      recentUserContext,
      selectedDocIds: parsed.data.selectedDocIds,
      jurisdiction: parsed.data.jurisdiction,
      dateFrom: parsed.data.dateFrom,
      dateTo: parsed.data.dateTo,
      broadSummary: isBroadSummary,
    });

    if (!isGeminiConfigured()) {
      const errMsg =
        'Gemini is currently unavailable because GEMINI_API_KEY is not configured on the server. Use "Search sources locally" below to search your case documents without AI.';
      res.status(503).json({
        error: errMsg,
        geminiUnavailable: true,
        thread,
        userMessage: userMsg,
      });
      return;
    }

    try {
      const answer = await generateVerifiedLegalAnswer({
        question: parsed.data.question,
        history: priorMsgs.map((m) => ({ role: m.role, content: m.content })),
        evidence,
        mode,
        language,
        modelId: parsed.data.modelId || req.user!.selectedModel,
        customInstruction: parsed.data.customInstruction,
      });

      const assistantMsg = {
        id: crypto.randomUUID(),
        threadId: thread.id,
        caseId,
        role: 'assistant' as const,
        content: answer.content,
        claims: answer.claims,
        citations: answer.citations,
        gaps: answer.gaps,
        contraryNotes: answer.contraryNotes,
        modelUsed: answer.modelUsed,
        verified: answer.verified,
        createdAt: new Date().toISOString(),
      };
      store.messages.push(assistantMsg);
      thread.updatedAt = new Date().toISOString();
      saveStore();

      res.json({ thread, userMessage: userMsg, assistantMessage: assistantMsg });
    } catch (err) {
      res.status(502).json({
        error: formatGeminiError(err),
        geminiUnavailable: true,
        thread,
        userMessage: userMsg,
      });
    }
  } catch (err) {
    handleCaseError(err, res);
  }
});

// Separate Local Keyword Search (explicitly distinguished from Gemini answers)
app.post('/api/cases/:caseId/local-search', requireAuth, (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    assertCaseMember(req.user!.id, caseId);
    const query = String(req.body?.query || '').trim();
    const selectedDocIds = Array.isArray(req.body?.selectedDocIds) ? req.body.selectedDocIds : undefined;
    const results = runLocalEvidenceSearch({
      userId: req.user!.id,
      caseId,
      query,
      selectedDocIds,
    });
    res.json({ results, isLocalSearch: true });
  } catch (err) {
    handleCaseError(err, res);
  }
});

// ---- Saved Answers ----
app.get('/api/cases/:caseId/saved', requireAuth, (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    assertCaseMember(req.user!.id, caseId);
    const store = loadStore();
    const items = store.savedAnswers
      .filter((s) => s.caseId === caseId && s.userId === req.user!.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ savedAnswers: items });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.post('/api/cases/:caseId/saved', requireAuth, (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    assertCaseMember(req.user!.id, caseId);
    const schema = z.object({
      title: z.string().min(1).max(160),
      content: z.string().min(1),
      messageId: z.string().nullable().optional(),
      citations: z.array(z.any()).optional(),
      tags: z.array(z.string()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid saved answer payload.' });
      return;
    }
    const store = loadStore();
    const item = {
      id: crypto.randomUUID(),
      caseId,
      userId: req.user!.id,
      messageId: parsed.data.messageId || null,
      title: parsed.data.title.trim(),
      content: parsed.data.content,
      citations: (parsed.data.citations || []) as CitationRef[],
      tags: parsed.data.tags || [],
      createdAt: new Date().toISOString(),
    };
    store.savedAnswers.push(item);
    saveStore();
    res.status(201).json({ savedAnswer: item });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.delete('/api/cases/:caseId/saved/:id', requireAuth, (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    assertCaseMember(req.user!.id, caseId);
    const store = loadStore();
    store.savedAnswers = store.savedAnswers.filter(
      (s) => !(s.id === String(req.params.id) && s.caseId === caseId && s.userId === req.user!.id)
    );
    saveStore();
    res.json({ ok: true });
  } catch (err) {
    handleCaseError(err, res);
  }
});

// ---- Authorised Public Website Sources & Sitemaps (SSRF-Protected) ----
app.get('/api/cases/:caseId/web-sources', requireAuth, (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    assertCaseMember(req.user!.id, caseId);
    const store = loadStore();
    const items = store.webSources
      .filter((w) => w.caseId === caseId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ webSources: items });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.post('/api/cases/:caseId/web-sources', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    assertCaseMember(req.user!.id, caseId);
    const rawUrl = String(req.body?.url || '').trim();
    const isSitemap = Boolean(req.body?.isSitemap);
    const refreshIntervalHours = Math.min(Math.max(Number(req.body?.refreshIntervalHours || 168), 6), 720);

    const safeUrl = await validateSafePublicUrl(rawUrl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let bodyText = '';
    try {
      const resp = await fetch(safeUrl.toString(), {
        signal: controller.signal,
        redirect: 'manual',
        headers: { 'User-Agent': 'CaseleafAI-ResearchBot/1.0' },
      });
      if (resp.status >= 300 && resp.status < 400) {
        throw new Error('Redirects are disabled during automated web import for security. Enter the final destination URL.');
      }
      if (!resp.ok) {
        throw new Error(`Website responded with HTTP ${resp.status}.`);
      }
      bodyText = await resp.text();
    } finally {
      clearTimeout(timer);
    }

    if (isSitemap) {
      const urls = extractUrlsFromSitemap(bodyText);
      res.json({ sitemapUrls: urls, count: urls.length });
      return;
    }

    const extracted = extractCleanTextFromHtml(bodyText);
    if (!extracted.text || extracted.text.length < 30) {
      res.status(400).json({ error: 'Could not extract readable text from that page.' });
      return;
    }

    const store = loadStore();
    const hash = sha256Hex(extracted.text);
    const record = {
      id: crypto.randomUUID(),
      caseId,
      documentId: null as string | null,
      url: safeUrl.toString(),
      title: extracted.title,
      refreshIntervalHours,
      approved: false,
      lastCheckedAt: new Date().toISOString(),
      lastHash: hash,
      previousSnapshot: null,
      latestSnapshot: extracted.text.slice(0, 4000),
      diffSummary: 'Initial snapshot captured; pending your approval before indexing into chat.',
      status: 'pending_approval' as const,
      createdAt: new Date().toISOString(),
    };
    store.webSources.push(record);
    saveStore();
    res.status(201).json({ webSource: record });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.post('/api/cases/:caseId/web-sources/:id/approve', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    assertCaseMember(req.user!.id, caseId);
    const store = loadStore();
    const ws = store.webSources.find((w) => w.id === String(req.params.id) && w.caseId === caseId);
    if (!ws) {
      res.status(404).json({ error: 'Web source not found.' });
      return;
    }
    const content = ws.latestSnapshot || '';
    const { document } = await createDocumentAndQueueJob({
      userId: req.user!.id,
      caseId,
      title: ws.title,
      filename: `${sanitizeFilename(ws.title)}.txt`,
      mimeType: 'text/plain',
      buffer: Buffer.from(`Web snapshot: ${ws.url}\n\n${content}`, 'utf8'),
      tags: ['Web Snapshot', 'Approved'],
      jurisdiction: 'India',
      sourceUrl: ws.url,
      modelId: req.user?.selectedModel,
    });
    ws.approved = true;
    ws.status = 'active';
    ws.documentId = document.id;
    ws.diffSummary = 'Approved and indexed into the case knowledge base.';
    saveStore();
    res.json({ webSource: ws, document });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.post('/api/cases/:caseId/web-sources/:id/refresh', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    assertCaseMember(req.user!.id, caseId);
    const store = loadStore();
    const ws = store.webSources.find((w) => w.id === String(req.params.id) && w.caseId === caseId);
    if (!ws) {
      res.status(404).json({ error: 'Web source not found.' });
      return;
    }
    const safeUrl = await validateSafePublicUrl(ws.url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let html = '';
    try {
      const resp = await fetch(safeUrl.toString(), {
        signal: controller.signal,
        redirect: 'manual',
        headers: { 'User-Agent': 'CaseleafAI-ResearchBot/1.0' },
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      html = await resp.text();
    } finally {
      clearTimeout(timer);
    }
    const extracted = extractCleanTextFromHtml(html);
    const newHash = sha256Hex(extracted.text);
    const changed = newHash !== ws.lastHash;
    ws.previousSnapshot = ws.latestSnapshot;
    ws.latestSnapshot = extracted.text.slice(0, 4000);
    ws.lastCheckedAt = new Date().toISOString();
    ws.lastHash = newHash;
    ws.diffSummary = changed
      ? 'Content changed since last snapshot — review differences and re-approve.'
      : 'No changes detected since last snapshot.';
    if (changed) ws.status = 'pending_approval';
    saveStore();
    res.json({ webSource: ws, changed });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.delete('/api/cases/:caseId/web-sources/:id', requireAuth, (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    assertCaseMember(req.user!.id, caseId);
    const store = loadStore();
    store.webSources = store.webSources.filter((w) => !(w.id === String(req.params.id) && w.caseId === caseId));
    saveStore();
    res.json({ ok: true });
  } catch (err) {
    handleCaseError(err, res);
  }
});

// ---- Templates ----
app.get('/api/templates', requireAuth, (req: AuthedRequest, res) => {
  const store = loadStore();
  res.json({ templates: store.templates.filter((t) => t.userId === req.user!.id) });
});

app.post('/api/templates', requireAuth, (req: AuthedRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(100),
    description: z.string().max(260).optional(),
    promptTemplate: z.string().min(10).max(3000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid template.' });
    return;
  }
  const store = loadStore();
  const tpl = {
    id: crypto.randomUUID(),
    userId: req.user!.id,
    name: parsed.data.name.trim(),
    description: parsed.data.description?.trim() || '',
    promptTemplate: parsed.data.promptTemplate.trim(),
    createdAt: new Date().toISOString(),
  };
  store.templates.push(tpl);
  saveStore();
  res.status(201).json({ template: tpl });
});

app.delete('/api/templates/:id', requireAuth, (req: AuthedRequest, res) => {
  const store = loadStore();
  store.templates = store.templates.filter((t) => !(t.id === String(req.params.id) && t.userId === req.user!.id));
  saveStore();
  res.json({ ok: true });
});

// ---- Reports & PDF / DOCX Exports ----
app.get('/api/cases/:caseId/reports', requireAuth, (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    assertCaseMember(req.user!.id, caseId);
    const store = loadStore();
    const reports = store.reports
      .filter((r) => r.caseId === caseId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((r) => ({
        id: r.id,
        caseId: r.caseId,
        title: r.title,
        format: r.format,
        citationCount: r.citationCount,
        createdAt: r.createdAt,
        downloadUrl: `/api/download/${encodeURIComponent(
          signDownloadToken({
            resourceType: 'report',
            resourceId: r.id,
            caseId,
            userId: req.user!.id,
            expiresAt: Date.now() + 10 * 60 * 1000,
          })
        )}`,
      }));
    res.json({ reports });
  } catch (err) {
    handleCaseError(err, res);
  }
});

app.post('/api/cases/:caseId/reports', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const caseId = String(req.params.caseId);
    const caseObj = assertCaseMember(req.user!.id, caseId);
    const schema = z.object({
      title: z.string().min(2).max(160),
      format: z.enum(['pdf', 'docx']),
      body: z.string().min(5),
      citations: z.array(z.any()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid report request.' });
      return;
    }

    const citations = (parsed.data.citations || []) as CitationRef[];
    const generatedAt = new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC';
    const buf =
      parsed.data.format === 'pdf'
        ? await generatePdfReport({
            title: parsed.data.title,
            caseTitle: caseObj.title,
            body: parsed.data.body,
            citations,
            generatedAt,
          })
        : await generateDocxReport({
            title: parsed.data.title,
            caseTitle: caseObj.title,
            body: parsed.data.body,
            citations,
            generatedAt,
          });

    const reportId = crypto.randomUUID();
    const relPath = `${caseId}/reports/${reportId}.${parsed.data.format}`;
    const absPath = resolveSafeStoragePath(UPLOADS_DIR, relPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, buf);

    const store = loadStore();
    store.reports.push({
      id: reportId,
      caseId,
      title: parsed.data.title.trim(),
      format: parsed.data.format,
      citationCount: citations.length,
      storagePath: relPath,
      createdAt: new Date().toISOString(),
    });
    saveStore();

    const downloadToken = signDownloadToken({
      resourceType: 'report',
      resourceId: reportId,
      caseId,
      userId: req.user!.id,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });

    res.status(201).json({
      report: {
        id: reportId,
        caseId,
        title: parsed.data.title.trim(),
        format: parsed.data.format,
        citationCount: citations.length,
        createdAt: new Date().toISOString(),
        downloadUrl: `/api/download/${encodeURIComponent(downloadToken)}`,
      },
    });
  } catch (err) {
    handleCaseError(err, res);
  }
});

// Keep Supabase helper referenced for production Vercel/Supabase deployments
void getSupabaseAdmin;

// ---- Vite Dev Middleware / Static Production Build ----
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Caseleaf AI server running on http://localhost:${PORT}`);
  });
}

void startServer();
