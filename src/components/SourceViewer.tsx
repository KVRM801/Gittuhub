import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  ExternalLink,
  FileWarning,
  Pencil,
  Save,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { CaseDocument, CitationRef, DocumentChunk } from '../shared/types';

interface SourceViewerProps {
  caseId: string;
  documentId: string | null;
  activeCitation: CitationRef | null;
  onClose: () => void;
  onDocumentUpdated?: () => void;
}

export function SourceViewer({
  caseId,
  documentId,
  activeCitation,
  onClose,
  onDocumentUpdated,
}: SourceViewerProps) {
  const [doc, setDoc] = useState<CaseDocument | null>(null);
  const [chunks, setChunks] = useState<DocumentChunk[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pageNum, setPageNum] = useState(1);
  const [viewMode, setViewMode] = useState<'clean' | 'raw' | 'pdf'>('clean');
  const [editingChunkId, setEditingChunkId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfRenderErr, setPdfRenderErr] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const effectiveDocId = activeCitation?.documentId || documentId;

  useEffect(() => {
    if (!caseId || !effectiveDocId) {
      setDoc(null);
      setChunks([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setPdfUrl(null);
    setPdfRenderErr(null);

    apiRequest<{ document: CaseDocument; chunks: DocumentChunk[] }>(
      `/api/cases/${caseId}/documents/${effectiveDocId}`
    )
      .then((res) => {
        if (cancelled) return;
        setDoc(res.document);
        setChunks(res.chunks);
        const targetPage = activeCitation?.documentId === effectiveDocId ? activeCitation.pageNumber : 1;
        setPageNum(Math.max(1, Math.min(targetPage, res.document.pageCount || 1)));
        if (res.document.mimeType === 'application/pdf') {
          setViewMode('pdf');
          void apiRequest<{ url: string }>(
            `/api/cases/${caseId}/documents/${effectiveDocId}/download-link`,
            { method: 'POST' }
          )
            .then((dl) => {
              if (!cancelled) setPdfUrl(dl.url);
            })
            .catch(() => {});
        } else {
          setViewMode('clean');
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load source.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [caseId, effectiveDocId, activeCitation?.id, activeCitation?.documentId, activeCitation?.pageNumber]);

  // Render PDF page via PDF.js when viewing an original PDF
  useEffect(() => {
    if (viewMode !== 'pdf' || !pdfUrl || !canvasRef.current) return;
    let cancelled = false;

    const renderPage = async () => {
      try {
        setPdfRenderErr(null);
        const pdfjs = await import('pdfjs-dist');
        pdfjs.GlobalWorkerOptions.workerSrc = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;
        const loadingTask = pdfjs.getDocument({ url: pdfUrl });
        const pdf = await loadingTask.promise;
        if (cancelled) return;
        const safePage = Math.max(1, Math.min(pageNum, pdf.numPages));
        const page = await pdf.getPage(safePage);
        const viewport = page.getViewport({ scale: 1.25 });
        const canvas = canvasRef.current;
        if (!canvas) return;
        canvas.height = viewport.height;
        canvas.width = viewport.width;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      } catch (err) {
        if (!cancelled) {
          setPdfRenderErr(
            err instanceof Error
              ? `PDF canvas preview unavailable (${err.message}). Showing extracted text instead.`
              : 'PDF canvas preview unavailable.'
          );
          setViewMode('clean');
        }
      }
    };
    void renderPage();
    return () => {
      cancelled = true;
    };
  }, [viewMode, pdfUrl, pageNum]);

  const handleDownload = async () => {
    if (!doc) return;
    try {
      const res = await apiRequest<{ url: string; filename: string }>(
        `/api/cases/${caseId}/documents/${doc.id}/download-link`,
        { method: 'POST' }
      );
      const a = document.createElement('a');
      a.href = res.url;
      a.download = res.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download link could not be generated.');
    }
  };

  const handleSaveCorrection = async (chunkId: string) => {
    if (!doc) return;
    setSavingEdit(true);
    try {
      await apiRequest(`/api/cases/${caseId}/documents/${doc.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ chunkId, correctedText: editDraft }),
      });
      setChunks((prev) =>
        prev.map((c) => (c.id === chunkId ? { ...c, cleanText: editDraft.trim() } : c))
      );
      setEditingChunkId(null);
      onDocumentUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save text correction.');
    } finally {
      setSavingEdit(false);
    }
  };

  const pageChunks = chunks.filter((c) => c.pageNumber === pageNum);
  const totalPages = Math.max(doc?.pageCount || 1, ...chunks.map((c) => c.pageNumber), 1);

  const highlightQuote = (text: string, quote?: string) => {
    if (!quote || quote.length < 8) return text;
    const idx = text.toLowerCase().indexOf(quote.toLowerCase().slice(0, 48));
    if (idx < 0) return text;
    const matchEnd = Math.min(text.length, idx + quote.length);
    return (
      <>
        {text.slice(0, idx)}
        <mark className="citation-highlight text-[#132B21]">{text.slice(idx, matchEnd)}</mark>
        {text.slice(matchEnd)}
      </>
    );
  };

  return (
    <aside
      aria-label="Source Viewer"
      className="h-full flex flex-col bg-white border-l border-[#E1E6E0]"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-[#E1E6E0] flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="text-xs text-[#96732C] font-medium">Source Viewer</div>
          <h3 className="text-sm font-semibold text-[#132B21] truncate">
            {doc ? doc.title : 'Select a source or citation'}
          </h3>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {doc && (
            <button
              type="button"
              onClick={handleDownload}
              title="Download original file (expiring private link)"
              className="p-1.5 text-[#526058] hover:text-[#132B21] hover:bg-[#F2F4F0] rounded-md"
            >
              <Download className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close source viewer"
            className="p-1.5 text-[#526058] hover:text-[#132B21] hover:bg-[#F2F4F0] rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {!effectiveDocId && (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          <img
            src="/src/assets/images/caseleaf_empty_desk_1798293243781.jpg"
            alt="Minimal legal folder and brass pen"
            referrerPolicy="no-referrer"
            className="w-48 h-28 object-cover rounded-md mb-4 border border-[#E1E6E0]"
          />
          <p className="text-sm font-medium text-[#132B21] mb-1">No passage selected</p>
          <p className="text-xs text-[#526058] max-w-[240px] leading-relaxed">
            Click any citation inside an answer or open a file from the Knowledge Base to inspect the exact page and quote.
          </p>
        </div>
      )}

      {effectiveDocId && loading && (
        <div className="p-6 space-y-3">
          <div className="h-4 w-2/3 bg-[#EAEFEA] rounded animate-pulse" />
          <div className="h-24 w-full bg-[#F2F4F0] rounded animate-pulse" />
          <div className="h-24 w-full bg-[#F2F4F0] rounded animate-pulse" />
        </div>
      )}

      {error && (
        <div className="m-4 p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-md text-xs text-[#991B1B]">
          {error}
        </div>
      )}

      {doc && !loading && (
        <>
          {/* Quiet metadata strip */}
          <div className="px-4 py-2.5 bg-[#F8F9F7] border-b border-[#E1E6E0] text-xs text-[#526058] flex flex-wrap items-center gap-x-2 gap-y-1 shrink-0">
            <span className="capitalize">{doc.docCategory.replace('_', ' ')}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">v{doc.versionNumber}</span>
            <span aria-hidden="true">·</span>
            <span>Signature: {doc.signatureStatus.replace('_', ' ')}</span>
            {doc.docDate && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">{doc.docDate}</span>
              </>
            )}
          </div>

          {/* Active citation verification banner */}
          {activeCitation && activeCitation.documentId === doc.id && (
            <div className="px-4 py-3 bg-[#FAF6EC] border-b border-[#E6D6AE] text-xs space-y-1 shrink-0">
              <div className="font-medium text-[#805F1E] flex items-center justify-between gap-2">
                <span>
                  Verified reference · Page <span className="font-mono tabular-nums">{activeCitation.pageNumber}</span>
                  {activeCitation.timestampStart ? ` · ${activeCitation.timestampStart}` : ''}
                </span>
                {activeCitation.classification && (
                  <span className="capitalize text-[#526058]">{activeCitation.classification.replace('_', ' ')}</span>
                )}
              </div>
              <p className="text-[#18221D] italic leading-relaxed">
                “{activeCitation.quote}”
              </p>
              {activeCitation.precisionNote && (
                <p className="text-[11px] text-[#6B7A71]">{activeCitation.precisionNote}</p>
              )}
              {activeCitation.sourceUrl && /^https?:\/\//i.test(activeCitation.sourceUrl) && (
                <a
                  href={activeCitation.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#1B4D3E] hover:underline pt-0.5"
                >
                  <span>Open source webpage</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          )}

          {/* Review warnings */}
          {doc.reviewFlags.filter((f) => f.pageNumber === pageNum).length > 0 && (
            <div className="px-4 py-2.5 bg-[#FFFBEB] border-b border-[#FDE68A] text-xs text-[#92400E] flex items-start gap-2 shrink-0">
              <FileWarning className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                {doc.reviewFlags
                  .filter((f) => f.pageNumber === pageNum)
                  .map((f, i) => (
                    <div key={i}>{f.reason}</div>
                  ))}
              </div>
            </div>
          )}

          {/* Controls: view toggle + pagination */}
          <div className="px-4 py-2 border-b border-[#E1E6E0] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1 p-0.5 bg-[#EAEFEA] rounded-md">
              {doc.mimeType === 'application/pdf' && (
                <button
                  type="button"
                  onClick={() => setViewMode('pdf')}
                  className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap ${
                    viewMode === 'pdf' ? 'bg-white text-[#132B21] shadow-xs' : 'text-[#526058]'
                  }`}
                >
                  PDF Page
                </button>
              )}
              <button
                type="button"
                onClick={() => setViewMode('clean')}
                className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap ${
                  viewMode === 'clean' ? 'bg-white text-[#132B21] shadow-xs' : 'text-[#526058]'
                }`}
              >
                Cleaned
              </button>
              <button
                type="button"
                onClick={() => setViewMode('raw')}
                className={`px-2.5 py-1 text-xs font-medium rounded whitespace-nowrap ${
                  viewMode === 'raw' ? 'bg-white text-[#132B21] shadow-xs' : 'text-[#526058]'
                }`}
              >
                Original OCR
              </button>
            </div>

            <div className="flex items-center gap-1 text-xs text-[#18221D] shrink-0">
              <button
                type="button"
                disabled={pageNum <= 1}
                onClick={() => setPageNum((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="p-1 rounded hover:bg-[#F2F4F0] disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="font-mono tabular-nums px-1">
                {pageNum} / {totalPages}
              </span>
              <button
                type="button"
                disabled={pageNum >= totalPages}
                onClick={() => setPageNum((p) => Math.min(totalPages, p + 1))}
                aria-label="Next page"
                className="p-1 rounded hover:bg-[#F2F4F0] disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Content area */}
          <div className="flex-1 overflow-y-auto p-4 caseleaf-scroll space-y-4">
            {pdfRenderErr && (
              <div className="p-3 bg-[#F2F4F0] border border-[#E1E6E0] rounded text-xs text-[#526058]">
                {pdfRenderErr}
              </div>
            )}

            {viewMode === 'pdf' && pdfUrl && (
              <div className="relative inline-block w-full border border-[#E1E6E0] rounded bg-[#F8F9F7] overflow-hidden">
                <canvas ref={canvasRef} className="w-full h-auto block" />
                {activeCitation?.bbox &&
                  activeCitation.documentId === doc.id &&
                  activeCitation.pageNumber === pageNum && (
                    <div
                      aria-label="Highlighted source region"
                      className="absolute pointer-events-none border border-[#B58E3E] bg-[#B58E3E]/20 rounded-xs"
                      style={{
                        left: `${activeCitation.bbox.x * 100}%`,
                        top: `${activeCitation.bbox.y * 100}%`,
                        width: `${activeCitation.bbox.width * 100}%`,
                        height: `${activeCitation.bbox.height * 100}%`,
                      }}
                    />
                  )}
              </div>
            )}

            {viewMode !== 'pdf' && pageChunks.length === 0 && (
              <p className="text-xs text-[#526058] py-8 text-center">
                No extracted text chunks available for page {pageNum}.
              </p>
            )}

            {viewMode !== 'pdf' &&
              pageChunks.map((chunk) => {
                const isEditing = editingChunkId === chunk.id;
                const displayText = viewMode === 'raw' ? chunk.rawText : chunk.cleanText;
                const matchQuote =
                  activeCitation &&
                  activeCitation.documentId === doc.id &&
                  activeCitation.pageNumber === pageNum
                    ? activeCitation.quote
                    : undefined;

                return (
                  <div
                    key={chunk.id}
                    className="p-4 border border-[#E1E6E0] rounded-md bg-[#FCFDFB] space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-[#526058]">
                      <div className="min-w-0 truncate font-medium text-[#132B21]">
                        {chunk.sectionRef || `Page ${chunk.pageNumber}`}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {chunk.timestampStart && (
                          <span className="inline-flex items-center gap-1 font-mono text-[#805F1E]">
                            <Clock className="w-3 h-3" aria-hidden="true" />
                            {chunk.timestampStart}
                          </span>
                        )}
                        <span className="font-mono tabular-nums">
                          Clarity {Math.round(chunk.ocrQualityScore * 100)}%
                        </span>
                        {viewMode === 'clean' && !isEditing && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingChunkId(chunk.id);
                              setEditDraft(chunk.cleanText);
                            }}
                            title="Correct extracted text (creates new version)"
                            className="p-1 text-[#526058] hover:text-[#132B21]"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="space-y-2">
                        <textarea
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          rows={8}
                          className="w-full p-2.5 text-xs font-mono bg-white border border-[#CFD7D0] rounded focus:border-[#1B4D3E]"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingChunkId(null)}
                            className="px-3 py-1.5 text-xs text-[#526058] hover:text-[#132B21]"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={() => handleSaveCorrection(chunk.id)}
                            className="px-3 py-1.5 text-xs font-medium bg-[#1B4D3E] text-white rounded flex items-center gap-1 hover:bg-[#143B2F]"
                          >
                            <Save className="w-3 h-3" />
                            Save v{doc.versionNumber + 1}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <pre className="whitespace-pre-wrap break-words font-sans text-[13.5px] leading-relaxed text-[#1E2A24]">
                        {highlightQuote(displayText, matchQuote)}
                      </pre>
                    )}

                    {chunk.uncertainTerms.length > 0 && (
                      <div className="pt-2 border-t border-[#EAEFEA] text-[11.5px] text-[#805F1E]">
                        Flagged for review: {chunk.uncertainTerms.join(' · ')}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        </>
      )}
    </aside>
  );
}
