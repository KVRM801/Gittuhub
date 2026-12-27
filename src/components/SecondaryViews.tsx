import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Globe,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  AppRuntimeStatus,
  CaseMatter,
  ChatThread,
  CitationRef,
  LanguageOption,
  ResearchTemplate,
  SavedAnswer,
  UserProfile,
  WebSourceRecord,
} from '../shared/types';

/* 1. Searchable History View */
export function HistoryView({
  caseId,
  onOpenThread,
}: {
  caseId: string;
  onOpenThread: (threadId: string) => void;
}) {
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async (q = '') => {
    setLoading(true);
    try {
      const res = await apiRequest<{ threads: ChatThread[] }>(
        `/api/cases/${caseId}/threads${q ? `?q=${encodeURIComponent(q)}` : ''}`
      );
      setThreads(res.threads);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(query);
  }, [caseId, query]);

  const remove = async (id: string) => {
    await apiRequest(`/api/cases/${caseId}/threads/${id}`, { method: 'DELETE' });
    setThreads((prev) => prev.filter((t) => t.id !== id));
  };

  return (
    <div className="max-w-4xl mx-auto px-6 py-7 space-y-5">
      <div>
        <h1 className="font-display text-3xl font-semibold text-[#132B21]">Research History</h1>
        <p className="text-sm text-[#526058] mt-1">Search past threads inside the active case matter.</p>
      </div>
      <div className="relative">
        <Search className="w-4 h-4 text-[#6B7A71] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search thread titles or message content…"
          className="w-full pl-9 pr-3 py-2.5 text-sm bg-white border border-[#CFD7D0] rounded-md"
        />
      </div>
      <div className="bg-white border border-[#E1E6E0] rounded-lg divide-y divide-[#EAEFEA]">
        {loading ? (
          <div className="p-6 text-sm text-[#526058]">Loading history…</div>
        ) : threads.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#526058]">No research threads match your search.</div>
        ) : (
          threads.map((t) => (
            <div key={t.id} className="px-4 py-3.5 flex items-center justify-between gap-4 hover:bg-[#F8F9F7]">
              <button
                type="button"
                onClick={() => onOpenThread(t.id)}
                className="min-w-0 flex-1 text-left"
              >
                <div className="text-sm font-medium text-[#132B21] truncate">{t.title}</div>
                <div className="text-xs text-[#526058] mt-0.5 capitalize">
                  {t.mode.replace('_', ' ')} · {t.language} ·{' '}
                  <span className="font-mono tabular-nums">{t.updatedAt.slice(0, 10)}</span>
                </div>
              </button>
              <button
                type="button"
                onClick={() => remove(t.id)}
                aria-label="Delete thread"
                className="p-1.5 text-[#526058] hover:text-[#991B1B]"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/* 2. Saved Answers View */
export function SavedAnswersView({
  caseId,
  onSelectCitation,
}: {
  caseId: string;
  onSelectCitation: (citation: CitationRef) => void;
}) {
  const [items, setItems] = useState<SavedAnswer[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const load = () => {
    apiRequest<{ savedAnswers: SavedAnswer[] }>(`/api/cases/${caseId}/saved`)
      .then((res) => setItems(res.savedAnswers))
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, [caseId]);

  const remove = async (id: string) => {
    await apiRequest(`/api/cases/${caseId}/saved/${id}`, { method: 'DELETE' });
    setItems((prev) => prev.filter((x) => x.id !== id));
  };

  return (
    <div className="max-w-4xl mx-auto px-6 py-7 space-y-5">
      <div>
        <h1 className="font-display text-3xl font-semibold text-[#132B21]">Saved Answers</h1>
        <p className="text-sm text-[#526058] mt-1">Pinned findings and verified references for this case.</p>
      </div>
      {items.length === 0 ? (
        <div className="p-8 bg-white border border-[#E1E6E0] rounded-lg text-center text-sm text-[#526058]">
          No saved answers yet. Click <strong>Save</strong> on any research answer to keep it here.
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((item) => (
            <div key={item.id} className="p-5 bg-white border border-[#E1E6E0] rounded-lg space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-[#132B21]">{item.title}</h3>
                  <div className="text-xs text-[#526058] font-mono tabular-nums mt-0.5">
                    {item.createdAt.slice(0, 10)} · {item.citations.length} reference(s)
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(item.content);
                      setCopiedId(item.id);
                      setTimeout(() => setCopiedId(null), 1500);
                    }}
                    className="p-1.5 text-[#526058] hover:text-[#132B21]"
                    title="Copy"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(item.id)}
                    className="p-1.5 text-[#526058] hover:text-[#991B1B]"
                    title="Delete"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              <p className="text-sm text-[#1E2A24] whitespace-pre-wrap leading-relaxed line-clamp-6">
                {item.content}
              </p>
              {copiedId === item.id && <div className="text-xs text-[#1B4D3E]">Copied to clipboard.</div>}
              {item.citations.length > 0 && (
                <div className="pt-2 border-t border-[#EAEFEA] flex flex-wrap gap-2">
                  {item.citations.map((c, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => onSelectCitation(c)}
                      className="text-xs text-[#805F1E] hover:underline"
                    >
                      [{idx + 1}] {c.documentTitle} p.{c.pageNumber}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* 3. Cases Management View */
export function CasesView({
  cases,
  activeCaseId,
  onSelectCase,
  onRefreshCases,
}: {
  cases: Array<CaseMatter & { documentCount?: number; threadCount?: number }>;
  activeCaseId: string | null;
  onSelectCase: (caseId: string) => void;
  onRefreshCases: () => void;
}) {
  const [title, setTitle] = useState('');
  const [matterNumber, setMatterNumber] = useState('');
  const [court, setCourt] = useState('');
  const [jurisdiction, setJurisdiction] = useState('India');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleCreate = async () => {
    if (!title.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const res = await apiRequest<{ case: CaseMatter }>('/api/cases', {
        method: 'POST',
        body: JSON.stringify({ title, matterNumber, court, jurisdiction }),
      });
      setTitle('');
      setMatterNumber('');
      setCourt('');
      onRefreshCases();
      onSelectCase(res.case.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create case.');
    } finally {
      setCreating(false);
    }
  };

  const handleLoadSample = async () => {
    try {
      const res = await apiRequest<{ case: CaseMatter }>('/api/cases/sample', { method: 'POST' });
      onRefreshCases();
      onSelectCase(res.case.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load sample case.');
    }
  };

  const handleDelete = async (id: string) => {
    await apiRequest(`/api/cases/${id}`, { method: 'DELETE' });
    onRefreshCases();
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-7 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold text-[#132B21]">Cases & Matters</h1>
          <p className="text-sm text-[#526058] mt-1">
            Each case is strictly separated across search, citations, files, and exports.
          </p>
        </div>
        <button
          type="button"
          onClick={handleLoadSample}
          className="px-3.5 py-2 text-xs font-medium bg-white border border-[#CFD7D0] text-[#132B21] hover:bg-[#F2F4F0] rounded-md"
        >
          Load sample Indian dispute
        </button>
      </div>

      {error && (
        <div className="p-3 bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] rounded-md">
          {error}
        </div>
      )}

      <div className="p-5 bg-white border border-[#E1E6E0] rounded-lg space-y-3">
        <div className="text-sm font-semibold text-[#132B21]">Create a new case matter</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Case title (e.g. Sharma v. Metro Rail)"
            className="px-3 py-2 text-sm bg-[#F8F9F7] border border-[#CFD7D0] rounded-md"
          />
          <input
            type="text"
            value={matterNumber}
            onChange={(e) => setMatterNumber(e.target.value)}
            placeholder="Suit / File no."
            className="px-3 py-2 text-sm bg-[#F8F9F7] border border-[#CFD7D0] rounded-md"
          />
          <input
            type="text"
            value={court}
            onChange={(e) => setCourt(e.target.value)}
            placeholder="Court / Tribunal"
            className="px-3 py-2 text-sm bg-[#F8F9F7] border border-[#CFD7D0] rounded-md"
          />
          <input
            type="text"
            value={jurisdiction}
            onChange={(e) => setJurisdiction(e.target.value)}
            placeholder="Jurisdiction"
            className="px-3 py-2 text-sm bg-[#F8F9F7] border border-[#CFD7D0] rounded-md"
          />
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            disabled={creating || !title.trim()}
            onClick={handleCreate}
            className="px-4 py-2 text-xs font-medium bg-[#1B4D3E] text-white rounded-md hover:bg-[#143B2F] disabled:opacity-50 inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> Create case
          </button>
        </div>
      </div>

      <div className="bg-white border border-[#E1E6E0] rounded-lg divide-y divide-[#EAEFEA]">
        {cases.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#526058]">
            Create a case above or load the fictional sample Indian dispute.
          </div>
        ) : (
          cases.map((c) => (
            <div
              key={c.id}
              className={`p-4 flex flex-wrap items-center justify-between gap-4 ${
                c.id === activeCaseId ? 'bg-[#F4F7F5]' : 'hover:bg-[#F8F9F7]'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectCase(c.id)}
                className="min-w-0 flex-1 text-left"
              >
                <div className="font-semibold text-sm text-[#132B21]">{c.title}</div>
                <div className="text-xs text-[#526058] mt-0.5 flex flex-wrap items-center gap-x-2">
                  <span>{c.matterNumber || 'Matter file'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{c.court || c.jurisdiction}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{c.documentCount ?? 0} docs</span>
                  {c.isSample && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#805F1E]">Sample fictional file</span>
                    </>
                  )}
                </div>
              </button>
              <div className="flex items-center gap-2 shrink-0">
                {c.id === activeCaseId ? (
                  <span className="text-xs font-medium text-[#1B4D3E]">Active</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSelectCase(c.id)}
                    className="px-3 py-1.5 text-xs font-medium bg-white border border-[#CFD7D0] rounded-md hover:bg-[#F2F4F0]"
                  >
                    Open
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDelete(c.id)}
                  aria-label="Delete case"
                  className="p-1.5 text-[#526058] hover:text-[#991B1B]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/* 4. Website Sources & Sitemaps View */
export function WebSourcesView({
  caseId,
  onDocumentsChanged,
}: {
  caseId: string;
  onDocumentsChanged: () => void;
}) {
  const [sources, setSources] = useState<WebSourceRecord[]>([]);
  const [url, setUrl] = useState('');
  const [isSitemap, setIsSitemap] = useState(false);
  const [sitemapUrls, setSitemapUrls] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const load = () => {
    apiRequest<{ webSources: WebSourceRecord[] }>(`/api/cases/${caseId}/web-sources`)
      .then((res) => setSources(res.webSources))
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, [caseId]);

  const handleImport = async () => {
    if (!url.trim()) return;
    setBusy(true);
    setMsg(null);
    setSitemapUrls([]);
    try {
      const res = await apiRequest<{ sitemapUrls?: string[]; webSource?: WebSourceRecord }>(
        `/api/cases/${caseId}/web-sources`,
        {
          method: 'POST',
          body: JSON.stringify({ url: url.trim(), isSitemap }),
        }
      );
      if (res.sitemapUrls) {
        setSitemapUrls(res.sitemapUrls);
        setMsg({ kind: 'ok', text: `Found ${res.sitemapUrls.length} permitted URL(s) in sitemap.` });
      } else {
        setUrl('');
        setMsg({ kind: 'ok', text: 'Snapshot captured. Review and approve it before indexing.' });
        load();
      }
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Import failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = async (id: string) => {
    setBusy(true);
    try {
      await apiRequest(`/api/cases/${caseId}/web-sources/${id}/approve`, { method: 'POST' });
      setMsg({ kind: 'ok', text: 'Snapshot approved and added to Knowledge Base.' });
      load();
      onDocumentsChanged();
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Approval failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleRefresh = async (id: string) => {
    setBusy(true);
    try {
      const res = await apiRequest<{ changed: boolean }>(
        `/api/cases/${caseId}/web-sources/${id}/refresh`,
        { method: 'POST' }
      );
      setMsg({
        kind: 'ok',
        text: res.changed
          ? 'Changes detected since the prior snapshot. Please review and re-approve.'
          : 'No changes detected on that webpage.',
      });
      load();
    } catch (err) {
      setMsg({ kind: 'err', text: err instanceof Error ? err.message : 'Refresh failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    await apiRequest(`/api/cases/${caseId}/web-sources/${id}`, { method: 'DELETE' });
    load();
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-7 space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold text-[#132B21]">Website Sources</h1>
        <p className="text-sm text-[#526058] mt-1">
          Import permitted public webpages or XML sitemaps, compare snapshots, and approve before indexing. Private network addresses are automatically blocked.
        </p>
      </div>

      {msg && (
        <div
          className={`p-3.5 rounded-md text-sm border ${
            msg.kind === 'err'
              ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              : 'bg-[#F4F7F5] border-[#C6D8CC] text-[#132B21]'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="p-5 bg-white border border-[#E1E6E0] rounded-lg space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.org/public-guideline-or-sitemap.xml"
            className="flex-1 min-w-[260px] px-3.5 py-2 text-sm bg-[#F8F9F7] border border-[#CFD7D0] rounded-md"
          />
          <label className="inline-flex items-center gap-2 text-xs text-[#526058] whitespace-nowrap">
            <input
              type="checkbox"
              checked={isSitemap}
              onChange={(e) => setIsSitemap(e.target.checked)}
            />
            Sitemap XML
          </label>
          <button
            type="button"
            disabled={busy || !url.trim()}
            onClick={handleImport}
            className="px-4 py-2 text-xs font-medium bg-[#1B4D3E] text-white rounded-md hover:bg-[#143B2F] disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Globe className="w-3.5 h-3.5" />
            Fetch snapshot
          </button>
        </div>

        {sitemapUrls.length > 0 && (
          <div className="pt-3 border-t border-[#EAEFEA] space-y-1.5 max-h-48 overflow-y-auto">
            {sitemapUrls.map((u) => (
              <div key={u} className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-[#526058]">{u}</span>
                <button
                  type="button"
                  onClick={() => {
                    setIsSitemap(false);
                    setUrl(u);
                  }}
                  className="text-[#1B4D3E] hover:underline whitespace-nowrap"
                >
                  Select URL
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white border border-[#E1E6E0] rounded-lg divide-y divide-[#EAEFEA]">
        {sources.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#526058]">
            No web snapshots added to this case yet.
          </div>
        ) : (
          sources.map((s) => (
            <div key={s.id} className="p-4 space-y-2">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-sm text-[#132B21]">{s.title}</div>
                  <a
                    href={s.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-[#1B4D3E] hover:underline inline-flex items-center gap-1 break-all"
                  >
                    {s.url}
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                  <div className="text-xs text-[#526058] mt-1">
                    {s.approved ? 'Approved' : 'Pending approval'} · Refresh every{' '}
                    <span className="font-mono">{s.refreshIntervalHours}h</span>
                    {s.lastCheckedAt ? ` · Checked ${s.lastCheckedAt.slice(0, 10)}` : ''}
                  </div>
                  {s.diffSummary && <div className="text-xs text-[#805F1E] mt-1">{s.diffSummary}</div>}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {!s.approved && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleApprove(s.id)}
                      className="px-3 py-1.5 text-xs font-medium bg-[#1B4D3E] text-white rounded-md"
                    >
                      Approve & index
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleRefresh(s.id)}
                    title="Check for changes"
                    className="p-1.5 text-[#526058] hover:text-[#132B21] hover:bg-[#EAEFEA] rounded"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(s.id)}
                    title="Remove source"
                    className="p-1.5 text-[#526058] hover:text-[#991B1B]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              {s.previousSnapshot && s.latestSnapshot && s.previousSnapshot !== s.latestSnapshot && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 text-xs">
                  <div className="p-2.5 bg-[#F8F9F7] border border-[#E1E6E0] rounded">
                    <div className="font-medium text-[#526058] mb-1">Previous snapshot</div>
                    <p className="line-clamp-4 text-[#526058]">{s.previousSnapshot}</p>
                  </div>
                  <div className="p-2.5 bg-[#FAF6EC] border border-[#E6D6AE] rounded">
                    <div className="font-medium text-[#805F1E] mb-1">Latest snapshot</div>
                    <p className="line-clamp-4 text-[#18221D]">{s.latestSnapshot}</p>
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/* 5. Reports & Templates View */
export function ReportsView({
  caseId,
  templates,
  onRefreshTemplates,
}: {
  caseId: string;
  templates: ResearchTemplate[];
  onRefreshTemplates: () => void;
}) {
  const [reports, setReports] = useState<
    Array<{ id: string; title: string; format: 'pdf' | 'docx'; citationCount: number; createdAt: string; downloadUrl: string }>
  >([]);
  const [tplName, setTplName] = useState('');
  const [tplPrompt, setTplPrompt] = useState('');
  const [tplDesc, setTplDesc] = useState('');

  const loadReports = () => {
    apiRequest<{ reports: typeof reports }>(`/api/cases/${caseId}/reports`)
      .then((res) => setReports(res.reports))
      .catch(() => {});
  };

  useEffect(() => {
    loadReports();
  }, [caseId]);

  const handleAddTemplate = async () => {
    if (!tplName.trim() || tplPrompt.trim().length < 10) return;
    await apiRequest('/api/templates', {
      method: 'POST',
      body: JSON.stringify({ name: tplName, description: tplDesc, promptTemplate: tplPrompt }),
    });
    setTplName('');
    setTplDesc('');
    setTplPrompt('');
    onRefreshTemplates();
  };

  const handleDeleteTemplate = async (id: string) => {
    await apiRequest(`/api/templates/${id}`, { method: 'DELETE' });
    onRefreshTemplates();
  };

  return (
    <div className="max-w-5xl mx-auto px-6 py-7 space-y-8">
      <div>
        <h1 className="font-display text-3xl font-semibold text-[#132B21]">Reports & Custom Templates</h1>
        <p className="text-sm text-[#526058] mt-1">
          Download exported PDF/DOCX memorandums with verified references and manage reusable research templates.
        </p>
      </div>

      {/* Exports list */}
      <div className="space-y-3">
        <h2 className="font-display text-xl font-semibold text-[#132B21]">Exported Memorandums</h2>
        <div className="bg-white border border-[#E1E6E0] rounded-lg divide-y divide-[#EAEFEA]">
          {reports.length === 0 ? (
            <div className="p-6 text-sm text-[#526058]">
              No exported reports yet. Use <strong>PDF</strong> or <strong>DOCX</strong> under any research answer to generate one.
            </div>
          ) : (
            reports.map((r) => (
              <div key={r.id} className="px-4 py-3.5 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-[#132B21]">{r.title}</div>
                  <div className="text-xs text-[#526058] font-mono tabular-nums mt-0.5">
                    {r.format.toUpperCase()} · {r.citationCount} refs · {r.createdAt.slice(0, 10)}
                  </div>
                </div>
                <a
                  href={r.downloadUrl}
                  className="px-3 py-1.5 text-xs font-medium text-[#132B21] bg-[#F2F4F0] hover:bg-[#E4EAE5] border border-[#CFD7D0] rounded-md inline-flex items-center gap-1.5"
                >
                  {r.format === 'pdf' ? <Download className="w-3.5 h-3.5" /> : <FileText className="w-3.5 h-3.5" />}
                  Download
                </a>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Custom Templates */}
      <div className="space-y-4">
        <h2 className="font-display text-xl font-semibold text-[#132B21]">Research Templates</h2>
        <div className="p-5 bg-white border border-[#E1E6E0] rounded-lg space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={tplName}
              onChange={(e) => setTplName(e.target.value)}
              placeholder="Template name (e.g. Writ Petition Issue Check)"
              className="px-3 py-2 text-sm bg-[#F8F9F7] border border-[#CFD7D0] rounded-md"
            />
            <input
              type="text"
              value={tplDesc}
              onChange={(e) => setTplDesc(e.target.value)}
              placeholder="Short description"
              className="px-3 py-2 text-sm bg-[#F8F9F7] border border-[#CFD7D0] rounded-md"
            />
          </div>
          <textarea
            value={tplPrompt}
            onChange={(e) => setTplPrompt(e.target.value)}
            rows={3}
            placeholder="Instructions for how answers should be structured…"
            className="w-full px-3 py-2 text-sm bg-[#F8F9F7] border border-[#CFD7D0] rounded-md"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleAddTemplate}
              className="px-4 py-2 text-xs font-medium bg-[#1B4D3E] text-white rounded-md hover:bg-[#143B2F]"
            >
              Save template
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {templates.map((t) => (
            <div key={t.id} className="p-4 bg-white border border-[#E1E6E0] rounded-lg space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="font-semibold text-sm text-[#132B21]">{t.name}</div>
                <button
                  type="button"
                  onClick={() => handleDeleteTemplate(t.id)}
                  className="text-[#526058] hover:text-[#991B1B]"
                  aria-label="Delete template"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              {t.description && <p className="text-xs text-[#526058]">{t.description}</p>}
              <p className="text-xs text-[#37433C] line-clamp-3 pt-1">{t.promptTemplate}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* 6. Settings View (Model discovery, selection, connection test — NO API key inputs!) */
export function SettingsView({
  user,
  status,
  onUserUpdated,
}: {
  user: UserProfile;
  status: AppRuntimeStatus | null;
  onUserUpdated: (user: UserProfile) => void;
}) {
  const [fullName, setFullName] = useState(user.fullName);
  const [language, setLanguage] = useState<LanguageOption>(user.preferredLanguage);
  const [selectedModel, setSelectedModel] = useState(user.selectedModel || 'gemini-helium');
  const [models, setModels] = useState<Array<{ id: string; label: string; description: string }>>(
    status?.availableModels || []
  );
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ models: typeof models; selectedModel: string }>('/api/models')
      .then((res) => {
        setModels(res.models);
        if (res.selectedModel) setSelectedModel(res.selectedModel);
      })
      .catch(() => {});
  }, []);

  const handleSavePrefs = async () => {
    setSavedMsg(null);
    const res = await apiRequest<{ user: UserProfile }>('/api/auth/preferences', {
      method: 'PATCH',
      body: JSON.stringify({ fullName, preferredLanguage: language, selectedModel }),
    });
    onUserUpdated(res.user);
    setSavedMsg('Preferences saved.');
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/api/models/test', {
        method: 'POST',
        body: JSON.stringify({ modelId: selectedModel }),
      });
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-6 py-7 space-y-6">
      <div>
        <h1 className="font-display text-3xl font-semibold text-[#132B21]">Settings</h1>
        <p className="text-sm text-[#526058] mt-1">
          Choose your default language, discover and test the active Gemini model, and review server connection state.
        </p>
      </div>

      {/* Connection Status Summary (no API keys displayed or requested) */}
      <div className="p-5 bg-white border border-[#E1E6E0] rounded-lg space-y-3">
        <div className="text-sm font-semibold text-[#132B21]">Server Connections</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div className="p-3.5 bg-[#F8F9F7] border border-[#E1E6E0] rounded-md">
            <div className="text-xs text-[#526058]">Database & Auth</div>
            <div className="font-medium text-[#132B21] mt-1">
              {status?.supabaseConfigured ? 'Supabase connected' : 'Local isolated workspace'}
            </div>
          </div>
          <div className="p-3.5 bg-[#F8F9F7] border border-[#E1E6E0] rounded-md">
            <div className="text-xs text-[#526058]">Gemini AI Service</div>
            <div className="font-medium text-[#132B21] mt-1">
              {status?.geminiConfigured ? 'Configured on server' : 'Unavailable (configure server env)'}
            </div>
          </div>
        </div>
        <p className="text-xs text-[#526058]">
          Server credentials are managed outside the browser via your hosting environment (Vercel Environment Variables or Settings &gt; Secrets). See <code>BEGINNER.md</code> for step-by-step setup.
        </p>
      </div>

      {/* Model Discovery & Selection */}
      <div className="p-5 bg-white border border-[#E1E6E0] rounded-lg space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-[#132B21]">Gemini Model Selection</div>
            <div className="text-xs text-[#526058]">Discover supported models and verify live connectivity.</div>
          </div>
          <button
            type="button"
            disabled={testing}
            onClick={handleTestConnection}
            className="px-3.5 py-2 text-xs font-medium bg-white border border-[#CFD7D0] hover:bg-[#F2F4F0] text-[#132B21] rounded-md whitespace-nowrap"
          >
            {testing ? 'Testing…' : 'Test connection'}
          </button>
        </div>

        <div className="space-y-2">
          {models.map((m) => (
            <label
              key={m.id}
              className={`flex items-start gap-3 p-3.5 rounded-md border cursor-pointer transition-colors ${
                selectedModel === m.id
                  ? 'border-[#1B4D3E] bg-[#F4F7F5]'
                  : 'border-[#E1E6E0] hover:bg-[#F8F9F7]'
              }`}
            >
              <input
                type="radio"
                name="gemini-model"
                value={m.id}
                checked={selectedModel === m.id}
                onChange={() => setSelectedModel(m.id)}
                className="mt-1"
              />
              <div>
                <div className="text-sm font-medium text-[#132B21]">
                  {m.label} <span className="text-xs font-mono text-[#526058]">({m.id})</span>
                </div>
                <div className="text-xs text-[#526058] mt-0.5">{m.description}</div>
              </div>
            </label>
          ))}
        </div>

        {testResult && (
          <div
            className={`p-3 rounded-md text-xs border ${
              testResult.ok
                ? 'bg-[#F4F7F5] border-[#C6D8CC] text-[#166534]'
                : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
            }`}
          >
            {testResult.message}
          </div>
        )}
      </div>

      {/* Profile & Language */}
      <div className="p-5 bg-white border border-[#E1E6E0] rounded-lg space-y-4">
        <div className="text-sm font-semibold text-[#132B21]">Profile & Language</div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="pref-name" className="block text-xs font-medium text-[#18221D] mb-1">
              Display name
            </label>
            <input
              id="pref-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-[#F8F9F7] border border-[#CFD7D0] rounded-md"
            />
          </div>
          <div>
            <label htmlFor="pref-lang" className="block text-xs font-medium text-[#18221D] mb-1">
              Preferred answer language
            </label>
            <select
              id="pref-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageOption)}
              className="w-full px-3 py-2 text-sm bg-[#F8F9F7] border border-[#CFD7D0] rounded-md"
            >
              <option value="english">English</option>
              <option value="hindi">हिंदी (Hindi)</option>
              <option value="hinglish">Hinglish</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-2">
          {savedMsg ? (
            <span className="text-xs text-[#1B4D3E] inline-flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" /> {savedMsg}
            </span>
          ) : (
            <span className="text-xs text-[#526058]">Account: {user.email}</span>
          )}
          <button
            type="button"
            onClick={handleSavePrefs}
            className="px-4 py-2 text-xs font-medium bg-[#1B4D3E] text-white rounded-md hover:bg-[#143B2F]"
          >
            Save preferences
          </button>
        </div>
      </div>
    </div>
  );
}
