import { useEffect, useRef, useState, type FormEvent } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  Bookmark,
  Check,
  Copy,
  Download,
  FileText,
  Pencil,
  RotateCcw,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  AppRuntimeStatus,
  CaseDocument,
  ChatMessage,
  ChatThread,
  CitationRef,
  LanguageOption,
  ResearchMode,
  ResearchTemplate,
} from '../shared/types';

interface ChatWorkspaceProps {
  caseId: string;
  caseTitle: string;
  documents: CaseDocument[];
  status: AppRuntimeStatus | null;
  activeThread: ChatThread | null;
  messages: ChatMessage[];
  templates: ResearchTemplate[];
  preferredLanguage: LanguageOption;
  selectedModel: string;
  onThreadUpdate: (thread: ChatThread, messages: ChatMessage[]) => void;
  onSelectCitation: (citation: CitationRef) => void;
  onOpenKnowledgeBase: () => void;
  onReportExported: (url: string) => void;
}

const MODE_LABELS: Array<{ id: ResearchMode; label: string }> = [
  { id: 'general', label: 'Research' },
  { id: 'agreement_review', label: 'Agreement Review' },
  { id: 'risk_analysis', label: 'Legal Risks' },
  { id: 'student_explainer', label: 'Student Explainer' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'opposing_arguments', label: 'Opposing View' },
];

export function ChatWorkspace({
  caseId,
  caseTitle,
  documents,
  status,
  activeThread,
  messages,
  templates,
  preferredLanguage,
  selectedModel,
  onThreadUpdate,
  onSelectCitation,
  onOpenKnowledgeBase,
  onReportExported,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState('');
  const [mode, setMode] = useState<ResearchMode>(activeThread?.mode || 'general');
  const [language, setLanguage] = useState<LanguageOption>(preferredLanguage || 'english');
  const [jurisdictionFilter, setJurisdictionFilter] = useState('all');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [sending, setSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [geminiUnavailable, setGeminiUnavailable] = useState(false);
  const [localResults, setLocalResults] = useState<
    Array<{
      documentId: string;
      documentTitle: string;
      pageNumber: number;
      sectionRef: string;
      snippet: string;
      score: number;
      timestampStart?: string | null;
    }>
  >([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const selectedDocs = documents.filter((d) => d.selectedForChat && d.status === 'ready');
  const selectedDocIds = selectedDocs.map((d) => d.id);

  useEffect(() => {
    setLanguage(preferredLanguage || 'english');
  }, [preferredLanguage]);

  useEffect(() => {
    if (!caseId) return;
    apiRequest<{ suggestions: string[] }>(`/api/cases/${caseId}/suggestions`)
      .then((res) => setSuggestions(res.suggestions))
      .catch(() => {});
  }, [caseId, selectedDocs.length]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, sending]);

  const askQuestion = async (questionText: string, replaceMessageId?: string, overrideMode?: ResearchMode) => {
    const q = questionText.trim();
    if (!q || sending) return;
    setSending(true);
    setErrorBanner(null);
    setGeminiUnavailable(false);
    setLocalResults([]);

    const tpl = templates.find((t) => t.id === selectedTemplateId);
    const activeMode = overrideMode || (tpl ? 'custom_template' : mode);

    try {
      const res = await apiRequest<{
        thread: ChatThread;
        userMessage: ChatMessage;
        assistantMessage: ChatMessage;
      }>(`/api/cases/${caseId}/chat`, {
        method: 'POST',
        body: JSON.stringify({
          threadId: activeThread?.id || null,
          question: q,
          selectedDocIds,
          mode: activeMode,
          language,
          modelId: selectedModel,
          jurisdiction: jurisdictionFilter !== 'all' ? jurisdictionFilter : undefined,
          customInstruction: tpl?.promptTemplate,
          replaceMessageId,
        }),
      });
      setInput('');
      setEditingMsgId(null);

      // Update local messages cleanly
      const base = replaceMessageId
        ? messages.slice(0, messages.findIndex((m) => m.id === replaceMessageId))
        : messages;
      onThreadUpdate(res.thread, [...base, res.userMessage, res.assistantMessage]);
    } catch (err: any) {
      const errMsg = err instanceof Error ? err.message : 'Unable to reach research service.';
      setErrorBanner(errMsg);
      if (err?.data?.geminiUnavailable) {
        setGeminiUnavailable(true);
      }
      if (err?.data?.thread && err?.data?.userMessage) {
        onThreadUpdate(err.data.thread, [...messages, err.data.userMessage]);
      }
    } finally {
      setSending(false);
    }
  };

  const runLocalSearch = async (queryText?: string) => {
    const q = (queryText || input || messages[messages.length - 1]?.content || '').trim();
    if (!q) {
      setErrorBanner('Enter search terms first to search your documents locally.');
      return;
    }
    try {
      const res = await apiRequest<{ results: typeof localResults }>(`/api/cases/${caseId}/local-search`, {
        method: 'POST',
        body: JSON.stringify({ query: q, selectedDocIds }),
      });
      setLocalResults(res.results);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Local search failed.');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void askQuestion(input);
  };

  const handleCopy = async (msg: ChatMessage) => {
    const text = msg.citations.length
      ? `${msg.content}\n\nReferences:\n${msg.citations
          .map((c, i) => `[${i + 1}] ${c.documentTitle}, p.${c.pageNumber} — "${c.quote}"`)
          .join('\n')}`
      : msg.content;
    await navigator.clipboard.writeText(text);
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  const handleSaveAnswer = async (msg: ChatMessage) => {
    try {
      await apiRequest(`/api/cases/${caseId}/saved`, {
        method: 'POST',
        body: JSON.stringify({
          title: msg.content.replace(/[#*]/g, '').slice(0, 72) || 'Saved Answer',
          content: msg.content,
          messageId: msg.id,
          citations: msg.citations,
          tags: [mode.replace('_', ' ')],
        }),
      });
      setSavedId(msg.id);
      setTimeout(() => setSavedId(null), 1800);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not save answer.');
    }
  };

  const handleExport = async (msg: ChatMessage, format: 'pdf' | 'docx') => {
    try {
      const res = await apiRequest<{ report: { downloadUrl: string } }>(`/api/cases/${caseId}/reports`, {
        method: 'POST',
        body: JSON.stringify({
          title: `${caseTitle.slice(0, 42)} — Research Note`,
          format,
          body: msg.content,
          citations: msg.citations,
        }),
      });
      onReportExported(res.report.downloadUrl);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Export failed.');
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    try {
      await apiRequest(`/api/cases/${caseId}/messages/${msgId}`, { method: 'DELETE' });
      if (activeThread) {
        onThreadUpdate(
          activeThread,
          messages.filter((m) => m.id !== msgId)
        );
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Could not delete message.');
    }
  };

  const jurisdictions = Array.from(new Set(documents.map((d) => d.jurisdiction).filter(Boolean)));

  return (
    <div className="h-full flex flex-col bg-[#F8F9F7]">
      {/* Compact Workspace Toolbar */}
      <div className="px-5 py-2.5 bg-white border-b border-[#E1E6E0] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto">
          {MODE_LABELS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setMode(item.id);
                setSelectedTemplateId('');
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                mode === item.id && !selectedTemplateId
                  ? 'bg-[#132B21] text-white'
                  : 'text-[#526058] hover:bg-[#F2F4F0] hover:text-[#132B21]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0 text-xs">
          {templates.length > 0 && (
            <select
              value={selectedTemplateId}
              onChange={(e) => setSelectedTemplateId(e.target.value)}
              aria-label="Custom template"
              className="px-2.5 py-1.5 bg-[#F8F9F7] border border-[#CFD7D0] rounded-md text-[#18221D] max-w-[160px]"
            >
              <option value="">No template</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
          {jurisdictions.length > 1 && (
            <select
              value={jurisdictionFilter}
              onChange={(e) => setJurisdictionFilter(e.target.value)}
              aria-label="Filter jurisdiction"
              className="px-2.5 py-1.5 bg-[#F8F9F7] border border-[#CFD7D0] rounded-md text-[#18221D]"
            >
              <option value="all">All jurisdictions</option>
              {jurisdictions.map((j) => (
                <option key={j} value={j}>
                  {j}
                </option>
              ))}
            </select>
          )}
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value as LanguageOption)}
            aria-label="Answer language"
            className="px-2.5 py-1.5 bg-[#F8F9F7] border border-[#CFD7D0] rounded-md text-[#18221D]"
          >
            <option value="english">English</option>
            <option value="hindi">हिंदी (Hindi)</option>
            <option value="hinglish">Hinglish</option>
          </select>
        </div>
      </div>

      {/* Selected Sources Strip */}
      <div className="px-5 py-2 bg-[#F2F4F0]/70 border-b border-[#E1E6E0] flex items-center justify-between gap-3 text-xs text-[#526058] shrink-0">
        <div className="truncate">
          <span className="font-medium text-[#132B21] tabular-nums">{selectedDocs.length}</span> of{' '}
          <span className="tabular-nums">{documents.length}</span> sources selected
          {selectedDocs.length > 0 && (
            <span className="hidden sm:inline">
              {' · '}
              {selectedDocs
                .slice(0, 3)
                .map((d) => d.title)
                .join(' · ')}
              {selectedDocs.length > 3 ? ` · +${selectedDocs.length - 3} more` : ''}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={onOpenKnowledgeBase}
          className="text-[#1B4D3E] font-medium hover:underline whitespace-nowrap shrink-0"
        >
          Manage sources
        </button>
      </div>

      {/* Scrollable Conversation Area */}
      <div className="flex-1 overflow-y-auto px-5 py-6 caseleaf-scroll">
        <div className="max-w-3xl mx-auto space-y-6">
          {/* Model unavailable notice */}
          {status && !status.geminiConfigured && (
            <div className="p-4 bg-[#FAF6EC] border border-[#E6D6AE] rounded-lg flex flex-wrap items-center justify-between gap-3 text-sm">
              <div className="text-[#6E5118]">
                Gemini is not connected on this server yet. You can still inspect documents, verify scans, or run local keyword search below.
              </div>
              <button
                type="button"
                onClick={() => runLocalSearch()}
                className="px-3 py-1.5 text-xs font-medium bg-white border border-[#D4B56A] text-[#132B21] rounded-md whitespace-nowrap"
              >
                Search sources locally
              </button>
            </div>
          )}

          {/* Empty state */}
          {messages.length === 0 && !sending && (
            <div className="py-6 space-y-6">
              <div className="space-y-2">
                <h1 className="font-display text-3xl font-semibold text-[#132B21]">{caseTitle}</h1>
                <p className="text-sm text-[#526058] leading-relaxed max-w-xl">
                  Ask a question in English, Hindi, or Hinglish. Answers rely strictly on your selected
                  sources and attach clickable verbatim references you can verify directly in the Source Viewer.
                </p>
              </div>

              {suggestions.length > 0 && (
                <div className="space-y-2.5">
                  <div className="text-xs font-medium text-[#526058]">Suggested questions for your selected sources</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {suggestions.map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => askQuestion(s)}
                        className="p-3.5 text-left text-sm text-[#132B21] bg-white border border-[#E1E6E0] hover:border-[#1B4D3E] hover:bg-[#FCFDFB] rounded-lg transition-colors leading-snug"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {documents.length === 0 && (
                <div className="p-6 bg-white border border-[#E1E6E0] rounded-lg text-center space-y-3">
                  <p className="text-sm text-[#526058]">This case has no indexed documents yet.</p>
                  <button
                    type="button"
                    onClick={onOpenKnowledgeBase}
                    className="px-4 py-2 text-xs font-medium bg-[#1B4D3E] text-white rounded-md hover:bg-[#143B2F]"
                  >
                    Upload your first document
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Messages */}
          {messages.map((msg, idx) => {
            const isUser = msg.role === 'user';
            const isEditing = editingMsgId === msg.id;

            return (
              <div
                key={msg.id}
                className={
                  isUser
                    ? 'ml-auto max-w-[85%] bg-[#132B21] text-white px-4 py-3 rounded-lg rounded-tr-xs'
                    : 'bg-white border border-[#E1E6E0] px-5 py-4 rounded-lg space-y-4'
                }
              >
                {isUser ? (
                  isEditing ? (
                    <div className="space-y-2 min-w-[260px]">
                      <textarea
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        rows={3}
                        className="w-full p-2 text-sm text-[#18221D] bg-white rounded border border-[#CFD7D0]"
                      />
                      <div className="flex justify-end gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => setEditingMsgId(null)}
                          className="text-[#D4E0D9] hover:text-white"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => askQuestion(editDraft, msg.id)}
                          className="px-3 py-1 bg-[#B58E3E] text-white rounded font-medium"
                        >
                          Update & ask
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <p className="text-[14.5px] leading-relaxed whitespace-pre-wrap">{msg.content}</p>
                      <div className="flex items-center justify-end gap-2 text-[11px] text-[#C2D1C8]">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMsgId(msg.id);
                            setEditDraft(msg.content);
                          }}
                          className="hover:text-white inline-flex items-center gap-1"
                        >
                          <Pencil className="w-3 h-3" /> Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => askQuestion(msg.content, msg.id)}
                          className="hover:text-white inline-flex items-center gap-1"
                        >
                          <RotateCcw className="w-3 h-3" /> Retry
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMessage(msg.id)}
                          className="hover:text-[#FCA5A5] inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  )
                ) : (
                  <>
                    <div className="legal-prose">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
                    </div>

                    {/* Compact clickable verified citations */}
                    {msg.citations.length > 0 && (
                      <div className="pt-3 border-t border-[#EAEFEA] space-y-2">
                        <div className="text-xs font-medium text-[#526058]">
                          Verified references ({msg.citations.length})
                        </div>
                        <div className="grid grid-cols-1 gap-1.5">
                          {msg.citations.map((cit, cIdx) => (
                            <button
                              key={cit.id}
                              type="button"
                              onClick={() => onSelectCitation(cit)}
                              className="w-full text-left px-3 py-2 rounded-md bg-[#F8F9F7] hover:bg-[#FAF6EC] border border-[#E1E6E0] hover:border-[#D4B56A] transition-colors flex items-start gap-2.5 text-xs"
                            >
                              <span className="font-mono font-semibold text-[#805F1E] shrink-0 mt-0.5">
                                [{cIdx + 1}]
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="font-medium text-[#132B21] truncate">
                                  {cit.documentTitle} · p.{cit.pageNumber}
                                  {cit.timestampStart ? ` · ${cit.timestampStart}` : ''}
                                </div>
                                <div className="text-[#526058] truncate italic mt-0.5">“{cit.quote}”</div>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Contradictions & gaps */}
                    {(msg.gaps.length > 0 || (msg.contraryNotes && msg.contraryNotes.length > 0)) && (
                      <div className="p-3 bg-[#FAF6EC] border border-[#E6D6AE] rounded-md text-xs text-[#6E5118] space-y-1.5">
                        {msg.contraryNotes && msg.contraryNotes.length > 0 && (
                          <div>
                            <span className="font-semibold">Contrary points noted: </span>
                            {msg.contraryNotes.join(' · ')}
                          </div>
                        )}
                        {msg.gaps.length > 0 && (
                          <div>
                            <span className="font-semibold">Gaps & uncertainties: </span>
                            {msg.gaps.join(' · ')}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Footer actions */}
                    <div className="pt-2 border-t border-[#EAEFEA] flex flex-wrap items-center justify-between gap-2 text-xs text-[#526058]">
                      <span>
                        {msg.modelUsed ? `Verified via ${msg.modelUsed}` : 'Evidence-checked'}
                      </span>
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => handleCopy(msg)}
                          className="inline-flex items-center gap-1 hover:text-[#132B21]"
                        >
                          {copiedId === msg.id ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copiedId === msg.id ? 'Copied' : 'Copy'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveAnswer(msg)}
                          className="inline-flex items-center gap-1 hover:text-[#132B21]"
                        >
                          <Bookmark className="w-3.5 h-3.5" />
                          {savedId === msg.id ? 'Saved' : 'Save'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExport(msg, 'pdf')}
                          className="inline-flex items-center gap-1 hover:text-[#132B21]"
                        >
                          <Download className="w-3.5 h-3.5" /> PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExport(msg, 'docx')}
                          className="inline-flex items-center gap-1 hover:text-[#132B21]"
                        >
                          <FileText className="w-3.5 h-3.5" /> DOCX
                        </button>
                        {idx > 0 && messages[idx - 1]?.role === 'user' && (
                          <button
                            type="button"
                            onClick={() => askQuestion(messages[idx - 1].content, messages[idx - 1].id)}
                            className="inline-flex items-center gap-1 hover:text-[#132B21]"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Retry
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteMessage(msg.id)}
                          aria-label="Delete message"
                          className="hover:text-[#991B1B]"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            );
          })}

          {sending && (
            <div className="bg-white border border-[#E1E6E0] px-5 py-4 rounded-lg text-sm text-[#526058]">
              Reading selected evidence, checking contrary clauses, and verifying exact quotes…
            </div>
          )}

          {/* Error Banner with optional separate Local Search */}
          {errorBanner && (
            <div
              role="alert"
              className="p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-sm text-[#991B1B] space-y-2.5"
            >
              <p>{errorBanner}</p>
              {geminiUnavailable && (
                <button
                  type="button"
                  onClick={() => runLocalSearch()}
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-[#CFD7D0] text-[#132B21] rounded-md inline-flex items-center gap-1.5"
                >
                  <Search className="w-3.5 h-3.5" />
                  Search sources locally (non-AI)
                </button>
              )}
            </div>
          )}

          {/* Separate Local Evidence Search Results */}
          {localResults.length > 0 && (
            <div className="bg-white border border-[#CFD7D0] rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#132B21]">
                  Local Evidence Search ({localResults.length} matching excerpts — non-AI keyword results)
                </span>
                <button
                  type="button"
                  onClick={() => setLocalResults([])}
                  className="text-[#526058] hover:text-[#132B21]"
                >
                  Clear
                </button>
              </div>
              <div className="space-y-2">
                {localResults.map((r, i) => (
                  <button
                    key={`${r.documentId}-${r.pageNumber}-${i}`}
                    type="button"
                    onClick={() =>
                      onSelectCitation({
                        id: `local-${i}`,
                        evidenceId: `LOCAL-${i + 1}`,
                        documentId: r.documentId,
                        documentTitle: r.documentTitle,
                        docCategory: 'case_record',
                        versionNumber: 1,
                        pageNumber: r.pageNumber,
                        sectionRef: r.sectionRef,
                        quote: r.snippet.slice(0, 140),
                        startOffset: 0,
                        endOffset: r.snippet.length,
                        timestampStart: r.timestampStart,
                        precisionNote: 'Local keyword match excerpt (not an AI-generated answer).',
                        verified: true,
                      })
                    }
                    className="w-full text-left p-3 rounded border border-[#E1E6E0] hover:border-[#1B4D3E] bg-[#F8F9F7] text-xs space-y-1"
                  >
                    <div className="font-medium text-[#132B21]">
                      {r.documentTitle} · Page {r.pageNumber} · {r.sectionRef}
                    </div>
                    <div className="text-[#526058] line-clamp-2">{r.snippet}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Bottom Composer */}
      <form
        onSubmit={handleSubmit}
        className="px-5 py-3.5 bg-white border-t border-[#E1E6E0] shrink-0"
      >
        <div className="max-w-3xl mx-auto flex items-end gap-2">
          <div className="flex-1 relative">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void askQuestion(input);
                }
              }}
              rows={2}
              placeholder="Ask about clauses, missing prices, contradictions, or ask in Hindi / Hinglish…"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F8F9F7] border border-[#CFD7D0] rounded-lg focus:border-[#1B4D3E] resize-none text-[#18221D] placeholder:text-[#7D8B83]"
            />
          </div>
          <button
            type="button"
            onClick={() => runLocalSearch()}
            title="Search selected documents locally without AI"
            className="h-[44px] px-3 text-xs font-medium text-[#132B21] bg-[#F2F4F0] hover:bg-[#E4EAE5] border border-[#CFD7D0] rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Search className="w-4 h-4" />
            <span className="hidden sm:inline">Search</span>
          </button>
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="h-[44px] px-4 text-sm font-medium text-white bg-[#1B4D3E] hover:bg-[#143B2F] disabled:opacity-50 rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Send className="w-4 h-4" />
            <span>Ask</span>
          </button>
        </div>
      </form>
    </div>
  );
}
