import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  CheckSquare,
  Eye,
  FilePlus2,
  FolderPlus,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { CaseDocument, Collection, IndexingJob } from '../shared/types';

interface KnowledgeBaseViewProps {
  caseId: string;
  documents: CaseDocument[];
  collections: Collection[];
  onRefresh: () => void;
  onInspectDocument: (docId: string) => void;
}

export function KnowledgeBaseView({
  caseId,
  documents,
  collections,
  onRefresh,
  onInspectDocument,
}: KnowledgeBaseViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [search, setSearch] = useState('');
  const [filterCol, setFilterCol] = useState<string>('all');
  const [filterCat, setFilterCat] = useState<string>('all');
  const [jobs, setJobs] = useState<IndexingJob[]>([]);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [showPaste, setShowPaste] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteText, setPasteText] = useState('');
  const [pasteTags, setPasteTags] = useState('');
  const [showNewCol, setShowNewCol] = useState(false);
  const [newColName, setNewColName] = useState('');

  const loadJobs = async () => {
    try {
      const res = await apiRequest<{ jobs: IndexingJob[] }>(`/api/cases/${caseId}/jobs`);
      setJobs(res.jobs);
    } catch {
      // Non-fatal
    }
  };

  useEffect(() => {
    void loadJobs();
    const timer = window.setInterval(() => {
      void loadJobs();
    }, 3500);
    return () => window.clearInterval(timer);
  }, [caseId]);

  // Refresh docs when an active job finishes
  useEffect(() => {
    if (jobs.some((j) => j.status === 'running' || j.status === 'queued')) {
      const t = window.setTimeout(onRefresh, 2000);
      return () => window.clearTimeout(t);
    }
  }, [jobs, onRefresh]);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    setFeedback(null);
    let uploadedCount = 0;
    let dupCount = 0;
    let lastErr = '';

    for (const file of Array.from(fileList)) {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('title', file.name.replace(/\.[^.]+$/, ''));
      if (filterCol !== 'all') fd.append('collectionId', filterCol);
      try {
        const res = await apiRequest<{ duplicateOf?: { title: string } | null }>(
          `/api/cases/${caseId}/documents/upload`,
          { method: 'POST', body: fd }
        );
        uploadedCount += 1;
        if (res.duplicateOf) dupCount += 1;
      } catch (err) {
        lastErr = err instanceof Error ? err.message : 'Upload failed.';
      }
    }

    setUploading(false);
    if (lastErr && uploadedCount === 0) {
      setFeedback({ kind: 'err', text: lastErr });
    } else {
      const note =
        dupCount > 0
          ? `Uploaded ${uploadedCount} file(s) (${dupCount} matched existing content hash). Indexing started.`
          : `Uploaded ${uploadedCount} file(s). Processing and indexing started.`;
      setFeedback({ kind: 'ok', text: note });
      onRefresh();
      void loadJobs();
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    void handleFiles(e.dataTransfer.files);
  };

  const handlePasteSubmit = async () => {
    if (!pasteTitle.trim() || pasteText.trim().length < 10) {
      setFeedback({ kind: 'err', text: 'Enter a title and at least 10 characters of text.' });
      return;
    }
    setUploading(true);
    try {
      await apiRequest(`/api/cases/${caseId}/documents/paste`, {
        method: 'POST',
        body: JSON.stringify({
          title: pasteTitle.trim(),
          text: pasteText.trim(),
          tags: pasteTags
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
          collectionId: filterCol !== 'all' ? filterCol : null,
        }),
      });
      setPasteTitle('');
      setPasteText('');
      setPasteTags('');
      setShowPaste(false);
      setFeedback({ kind: 'ok', text: 'Text note added and queued for indexing.' });
      onRefresh();
      void loadJobs();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Could not save text.' });
    } finally {
      setUploading(false);
    }
  };

  const handleCreateCollection = async () => {
    if (!newColName.trim()) return;
    try {
      await apiRequest(`/api/cases/${caseId}/collections`, {
        method: 'POST',
        body: JSON.stringify({ name: newColName.trim() }),
      });
      setNewColName('');
      setShowNewCol(false);
      onRefresh();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Failed to create collection.' });
    }
  };

  const toggleSelected = async (doc: CaseDocument) => {
    try {
      await apiRequest(`/api/cases/${caseId}/documents/${doc.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ selectedForChat: !doc.selectedForChat }),
      });
      onRefresh();
    } catch {
      // ignore
    }
  };

  const handleReprocess = async (docId: string) => {
    try {
      await apiRequest(`/api/cases/${caseId}/documents/${docId}/reprocess`, { method: 'POST' });
      setFeedback({ kind: 'ok', text: 'Reprocessing job queued.' });
      onRefresh();
      void loadJobs();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Could not reprocess.' });
    }
  };

  const handleDelete = async (doc: CaseDocument) => {
    try {
      await apiRequest(`/api/cases/${caseId}/documents/${doc.id}`, { method: 'DELETE' });
      setFeedback({ kind: 'ok', text: `Deleted "${doc.title}" and purged derived index data.` });
      onRefresh();
      void loadJobs();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof Error ? err.message : 'Delete failed.' });
    }
  };

  const handleRetryJob = async (jobId: string) => {
    try {
      await apiRequest(`/api/cases/${caseId}/jobs/${jobId}/retry`, { method: 'POST' });
      void loadJobs();
    } catch {
      // ignore
    }
  };

  const filtered = documents.filter((d) => {
    if (filterCol !== 'all' && d.collectionId !== filterCol) return false;
    if (filterCat !== 'all' && d.docCategory !== filterCat) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        d.title.toLowerCase().includes(q) ||
        d.originalFilename.toLowerCase().includes(q) ||
        d.tags.some((t) => t.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const activeJobs = jobs.filter((j) => j.status === 'queued' || j.status === 'running' || j.status === 'failed');

  return (
    <div className="max-w-5xl mx-auto px-6 py-7 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#132B21]">Knowledge Base</h1>
          <p className="text-sm text-[#526058] mt-1">
            Upload files, paste extracts, inspect OCR warnings, and choose which sources inform research answers.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowNewCol((s) => !s)}
            className="px-3 py-2 text-xs font-medium text-[#132B21] bg-white border border-[#CFD7D0] hover:bg-[#F2F4F0] rounded-md flex items-center gap-1.5 whitespace-nowrap"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            Collection
          </button>
          <button
            type="button"
            onClick={() => setShowPaste((s) => !s)}
            className="px-3 py-2 text-xs font-medium text-[#132B21] bg-white border border-[#CFD7D0] hover:bg-[#F2F4F0] rounded-md flex items-center gap-1.5 whitespace-nowrap"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            Paste text
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="px-3.5 py-2 text-xs font-medium text-white bg-[#1B4D3E] hover:bg-[#143B2F] rounded-md flex items-center gap-1.5 whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload files
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.kind === 'err' ? 'alert' : 'status'}
          className={`p-3.5 rounded-md text-sm border ${
            feedback.kind === 'err'
              ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              : 'bg-[#F4F7F5] border-[#C6D8CC] text-[#132B21]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Drag and drop zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
        }}
        className={`border border-dashed rounded-lg px-6 py-6 text-center cursor-pointer transition-colors ${
          dragActive
            ? 'border-[#1B4D3E] bg-[#E8EFEA]'
            : 'border-[#C5CFC7] bg-white hover:border-[#1B4D3E] hover:bg-[#F8F9F7]'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          accept=".pdf,.docx,.txt,.md,.csv,.xlsx,.xls,.png,.jpg,.jpeg,.webp,.mp3,.wav,.m4a,.mp4,.webm"
          onChange={(e) => {
            void handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <p className="text-sm font-medium text-[#132B21]">
          {uploading ? 'Uploading and queuing indexing…' : 'Drag and drop files here, or click to browse'}
        </p>
        <p className="text-xs text-[#526058] mt-1">
          PDF, scanned PDF, DOCX, TXT, Markdown, XLSX/CSV, images, audio, and video (max 25 MB each).
        </p>
      </div>

      {/* Inline New Collection */}
      {showNewCol && (
        <div className="p-4 bg-white border border-[#E1E6E0] rounded-lg flex flex-wrap items-center gap-3">
          <input
            type="text"
            value={newColName}
            onChange={(e) => setNewColName(e.target.value)}
            placeholder="Collection name (e.g. Affidavits & Annexures)"
            className="flex-1 min-w-[220px] px-3 py-2 text-sm bg-[#F8F9F7] border border-[#CFD7D0] rounded-md"
          />
          <button
            type="button"
            onClick={handleCreateCollection}
            className="px-4 py-2 text-xs font-medium bg-[#1B4D3E] text-white rounded-md hover:bg-[#143B2F]"
          >
            Create
          </button>
          <button
            type="button"
            onClick={() => setShowNewCol(false)}
            className="px-3 py-2 text-xs text-[#526058]"
          >
            Cancel
          </button>
        </div>
      )}

      {/* Inline Paste Text Panel */}
      {showPaste && (
        <div className="p-5 bg-white border border-[#E1E6E0] rounded-lg space-y-3">
          <div className="text-sm font-semibold text-[#132B21]">Add pasted legal text or notes</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={pasteTitle}
              onChange={(e) => setPasteTitle(e.target.value)}
              placeholder="Document title"
              className="px-3 py-2 text-sm bg-[#F8F9F7] border border-[#CFD7D0] rounded-md"
            />
            <input
              type="text"
              value={pasteTags}
              onChange={(e) => setPasteTags(e.target.value)}
              placeholder="Tags (comma-separated, optional)"
              className="px-3 py-2 text-sm bg-[#F8F9F7] border border-[#CFD7D0] rounded-md"
            />
          </div>
          <textarea
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            rows={6}
            placeholder="Paste clause text, hearing note, statutory excerpt, or transcript…"
            className="w-full px-3 py-2 text-sm bg-[#F8F9F7] border border-[#CFD7D0] rounded-md"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowPaste(false)}
              className="px-3 py-2 text-xs text-[#526058]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={handlePasteSubmit}
              className="px-4 py-2 text-xs font-medium bg-[#1B4D3E] text-white rounded-md hover:bg-[#143B2F]"
            >
              Save and index
            </button>
          </div>
        </div>
      )}

      {/* Active / Failed Resumable Indexing Jobs */}
      {activeJobs.length > 0 && (
        <div className="p-4 bg-[#FAF6EC] border border-[#E6D6AE] rounded-lg space-y-2.5">
          <div className="text-xs font-semibold text-[#805F1E]">Indexing queue</div>
          {activeJobs.map((job) => (
            <div key={job.id} className="flex items-center justify-between gap-4 text-xs">
              <div className="min-w-0 flex-1">
                <div className="font-medium text-[#132B21] truncate">{job.documentTitle}</div>
                <div className="text-[#526058]">
                  {job.stage} · {job.processedBatches}/{job.totalBatches} batches ·{' '}
                  <span className="font-mono tabular-nums">{job.progressPercent}%</span>
                  {job.lastError ? ` · ${job.lastError}` : ''}
                </div>
                <div className="mt-1 h-1.5 w-full bg-[#E6D6AE]/60 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#1B4D3E] transition-all"
                    style={{ width: `${job.progressPercent}%` }}
                  />
                </div>
              </div>
              {job.status === 'failed' && (
                <button
                  type="button"
                  onClick={() => handleRetryJob(job.id)}
                  className="px-2.5 py-1.5 bg-white border border-[#CFD7D0] rounded text-[#132B21] flex items-center gap-1 whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  Retry
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-[#6B7A71] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by title, filename, or tag…"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#CFD7D0] rounded-md"
          />
        </div>
        <select
          value={filterCol}
          onChange={(e) => setFilterCol(e.target.value)}
          aria-label="Filter by collection"
          className="px-3 py-2 text-sm bg-white border border-[#CFD7D0] rounded-md text-[#18221D]"
        >
          <option value="all">All collections</option>
          {collections.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          value={filterCat}
          onChange={(e) => setFilterCat(e.target.value)}
          aria-label="Filter by category"
          className="px-3 py-2 text-sm bg-white border border-[#CFD7D0] rounded-md text-[#18221D]"
        >
          <option value="all">All categories</option>
          <option value="agreement">Agreements</option>
          <option value="legislation">Legislation</option>
          <option value="judgment">Judgments</option>
          <option value="case_record">Case records</option>
          <option value="media_transcript">Transcripts</option>
          <option value="web_source">Web snapshots</option>
        </select>
      </div>

      {/* Documents Table */}
      <div className="bg-white border border-[#E1E6E0] rounded-lg overflow-x-auto">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-[#526058]">
            No documents match this view yet. Upload files or paste legal text above.
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E1E6E0] bg-[#F8F9F7] text-xs font-medium text-[#526058]">
                <th className="py-2.5 pl-4 pr-2 w-10">Use</th>
                <th className="py-2.5 px-3">Source</th>
                <th className="py-2.5 px-3">Type</th>
                <th className="py-2.5 px-3">Pages</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 pl-3 pr-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EAEFEA] text-sm">
              {filtered.map((doc) => (
                <tr key={doc.id} className="hover:bg-[#F8F9F7] transition-colors">
                  <td className="py-3 pl-4 pr-2 align-top">
                    <button
                      type="button"
                      onClick={() => toggleSelected(doc)}
                      aria-label={doc.selectedForChat ? `Exclude ${doc.title} from chat` : `Include ${doc.title} in chat`}
                      className="text-[#1B4D3E] hover:opacity-80 mt-0.5"
                    >
                      {doc.selectedForChat ? (
                        <CheckSquare className="w-4 h-4" />
                      ) : (
                        <Square className="w-4 h-4 text-[#8A9890]" />
                      )}
                    </button>
                  </td>
                  <td className="py-3 px-3 align-top">
                    <button
                      type="button"
                      onClick={() => onInspectDocument(doc.id)}
                      className="font-medium text-[#132B21] hover:underline text-left"
                    >
                      {doc.title}
                    </button>
                    <div className="text-xs text-[#526058] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>{doc.jurisdiction}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">v{doc.versionNumber}</span>
                      {doc.docDate && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{doc.docDate}</span>
                        </>
                      )}
                      {doc.signatureStatus !== 'not_applicable' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className={doc.signatureStatus === 'unsigned' ? 'text-[#92400E]' : ''}>
                            {doc.signatureStatus}
                          </span>
                        </>
                      )}
                      {doc.isDuplicateOf && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#92400E]">Duplicate hash</span>
                        </>
                      )}
                    </div>
                    {doc.reviewFlags.length > 0 && (
                      <div className="text-[11.5px] text-[#92400E] mt-1">
                        Needs review: {doc.reviewFlags[0].reason}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 align-top text-xs text-[#526058] capitalize whitespace-nowrap">
                    {doc.docCategory.replace('_', ' ')}
                  </td>
                  <td className="py-3 px-3 align-top text-xs font-mono tabular-nums text-[#526058]">
                    {doc.pageCount}
                  </td>
                  <td className="py-3 px-3 align-top text-xs whitespace-nowrap">
                    <span
                      className={
                        doc.status === 'ready'
                          ? 'text-[#166534] font-medium'
                          : doc.status === 'error'
                          ? 'text-[#991B1B] font-medium'
                          : 'text-[#92400E] font-medium'
                      }
                    >
                      {doc.status === 'ready'
                        ? 'Ready'
                        : doc.status === 'error'
                        ? 'Error'
                        : doc.status === 'processing'
                        ? 'Processing'
                        : doc.status === 'indexing'
                        ? 'Indexing'
                        : 'Queued'}
                    </span>
                  </td>
                  <td className="py-3 pl-3 pr-4 align-top text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onInspectDocument(doc.id)}
                        title="Preview source"
                        className="p-1.5 text-[#526058] hover:text-[#132B21] hover:bg-[#EAEFEA] rounded"
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReprocess(doc.id)}
                        title="Reprocess and re-index"
                        className="p-1.5 text-[#526058] hover:text-[#132B21] hover:bg-[#EAEFEA] rounded"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(doc)}
                        title="Delete and purge derived data"
                        className="p-1.5 text-[#526058] hover:text-[#991B1B] hover:bg-[#FEF2F2] rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
