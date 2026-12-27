/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import {
  Bookmark,
  BookOpen,
  Briefcase,
  FileText,
  Globe,
  History,
  LogOut,
  Menu,
  MessageSquarePlus,
  PanelLeftClose,
  PanelRightOpen,
  Scale,
  Settings,
  X,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { ChatWorkspace } from './components/ChatWorkspace';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import {
  CasesView,
  HistoryView,
  ReportsView,
  SavedAnswersView,
  SettingsView,
  WebSourcesView,
} from './components/SecondaryViews';
import { SourceViewer } from './components/SourceViewer';
import { apiRequest, setAuthToken } from './lib/api';
import type {
  AppRuntimeStatus,
  CaseDocument,
  CaseMatter,
  ChatMessage,
  ChatThread,
  CitationRef,
  Collection,
  ResearchTemplate,
  UserProfile,
  WorkspaceView,
} from './shared/types';

type CaseSummary = CaseMatter & { documentCount?: number; threadCount?: number };

export default function App() {
  const [status, setStatus] = useState<AppRuntimeStatus | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [bootLoading, setBootLoading] = useState(true);
  const [cases, setCases] = useState<CaseSummary[]>([]);
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  const [documents, setDocuments] = useState<CaseDocument[]>([]);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [templates, setTemplates] = useState<ResearchTemplate[]>([]);
  const [view, setView] = useState<WorkspaceView>('chat');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(true);
  const [inspectedDocId, setInspectedDocId] = useState<string | null>(null);
  const [activeCitation, setActiveCitation] = useState<CitationRef | null>(null);
  const [activeThread, setActiveThread] = useState<ChatThread | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [toast, setToast] = useState<{ text: string; url?: string } | null>(null);

  const params = new URLSearchParams(window.location.search);
  const initialConfirmToken = params.get('confirm') || undefined;
  const initialResetToken = params.get('reset') || undefined;

  const loadCases = useCallback(async (preferredId?: string) => {
    const res = await apiRequest<{ cases: CaseSummary[] }>('/api/cases');
    setCases(res.cases);
    setActiveCaseId((prev) => {
      if (preferredId && res.cases.some((c) => c.id === preferredId)) return preferredId;
      if (prev && res.cases.some((c) => c.id === prev)) return prev;
      return res.cases[0]?.id || null;
    });
  }, []);

  const loadCaseData = useCallback(async (caseId: string) => {
    const [docsRes, colRes] = await Promise.all([
      apiRequest<{ documents: CaseDocument[] }>(`/api/cases/${caseId}/documents`),
      apiRequest<{ collections: Collection[] }>(`/api/cases/${caseId}/collections`),
    ]);
    setDocuments(docsRes.documents);
    setCollections(colRes.collections);
  }, []);

  const loadTemplates = useCallback(async () => {
    const res = await apiRequest<{ templates: ResearchTemplate[] }>('/api/templates');
    setTemplates(res.templates);
  }, []);

  useEffect(() => {
    let mounted = true;
    const boot = async () => {
      try {
        const st = await apiRequest<AppRuntimeStatus>('/api/status');
        if (mounted) setStatus(st);
      } catch {
        // ignore
      }
      try {
        const me = await apiRequest<{ user: UserProfile }>('/api/auth/me');
        if (mounted && me.user) {
          setUser(me.user);
          await Promise.all([loadCases(), loadTemplates()]);
        }
      } catch {
        // Not signed in yet
      } finally {
        if (mounted) setBootLoading(false);
      }
    };
    void boot();
    return () => {
      mounted = false;
    };
  }, [loadCases, loadTemplates]);

  useEffect(() => {
    if (!user || !activeCaseId) {
      setDocuments([]);
      setCollections([]);
      return;
    }
    void loadCaseData(activeCaseId);
    setActiveThread(null);
    setMessages([]);
    setActiveCitation(null);
    setInspectedDocId(null);
  }, [user, activeCaseId, loadCaseData]);

  const handleAuthenticated = async (authedUser: UserProfile, preferredCaseId?: string) => {
    setUser(authedUser);
    await Promise.all([loadCases(preferredCaseId), loadTemplates()]);
    setView('chat');
  };

  const handleLogout = async () => {
    await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthToken('');
    setUser(null);
    setCases([]);
    setActiveCaseId(null);
    setDocuments([]);
    setMessages([]);
    setActiveThread(null);
  };

  const handleOpenThread = async (threadId: string) => {
    if (!activeCaseId) return;
    const res = await apiRequest<{ thread: ChatThread; messages: ChatMessage[] }>(
      `/api/cases/${activeCaseId}/threads/${threadId}/messages`
    );
    setActiveThread(res.thread);
    setMessages(res.messages);
    setView('chat');
  };

  const handleSelectCitation = (cit: CitationRef) => {
    setActiveCitation(cit);
    setInspectedDocId(cit.documentId);
    setViewerOpen(true);
  };

  const handleInspectDocument = (docId: string) => {
    setActiveCitation(null);
    setInspectedDocId(docId);
    setViewerOpen(true);
  };

  const handleNewResearch = () => {
    setActiveThread(null);
    setMessages([]);
    setActiveCitation(null);
    setView('chat');
    setMobileMenuOpen(false);
  };

  const handleReportExported = (url: string) => {
    setToast({ text: 'Report generated with verified references.', url });
    setTimeout(() => setToast(null), 7000);
    const a = document.createElement('a');
    a.href = url;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  if (bootLoading) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-[#F8F9F7] text-[#132B21]">
        <div className="flex items-center gap-2.5 text-sm font-medium">
          <Scale className="w-5 h-5 text-[#96732C]" aria-hidden="true" />
          <span className="font-display text-xl">Caseleaf AI</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        status={status}
        initialConfirmToken={initialConfirmToken}
        initialResetToken={initialResetToken}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const activeCase = cases.find((c) => c.id === activeCaseId) || null;

  const navItems: Array<{ id: WorkspaceView; label: string; icon: typeof BookOpen }> = [
    { id: 'chat', label: 'Research Chat', icon: MessageSquarePlus },
    { id: 'history', label: 'History', icon: History },
    { id: 'saved', label: 'Saved Answers', icon: Bookmark },
    { id: 'knowledge', label: 'Knowledge Base', icon: BookOpen },
    { id: 'cases', label: 'Cases', icon: Briefcase },
    { id: 'web_sources', label: 'Website Sources', icon: Globe },
    { id: 'reports', label: 'Reports & Templates', icon: FileText },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const renderSidebarContent = () => (
    <div className="h-full flex flex-col bg-[#132B21] text-[#E6ECE8]">
      {/* Brand + Collapse */}
      <div className="px-4 py-4 flex items-center justify-between gap-2 border-b border-white/10">
        {!sidebarCollapsed && (
          <div className="flex items-center gap-2 min-w-0">
            <Scale className="w-4 h-4 text-[#D4B56A] shrink-0" aria-hidden="true" />
            <span className="font-display text-lg font-semibold text-white whitespace-nowrap truncate">
              Caseleaf AI
            </span>
          </div>
        )}
        <button
          type="button"
          onClick={() => {
            if (mobileMenuOpen) setMobileMenuOpen(false);
            else setSidebarCollapsed((c) => !c);
          }}
          aria-label="Toggle sidebar"
          className="p-1.5 text-[#C2D1C8] hover:text-white rounded hover:bg-white/10 shrink-0"
        >
          {mobileMenuOpen ? <X className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
        </button>
      </div>

      {/* New Research Button */}
      <div className="px-3 pt-3">
        <button
          type="button"
          onClick={handleNewResearch}
          className="w-full py-2 px-3 bg-[#1B4D3E] hover:bg-[#225E4C] text-white text-xs font-medium rounded-md flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
        >
          <MessageSquarePlus className="w-4 h-4 shrink-0" />
          {!sidebarCollapsed && <span>New research</span>}
        </button>
      </div>

      {/* Case Switcher */}
      {!sidebarCollapsed && cases.length > 0 && (
        <div className="px-3 pt-3">
          <label htmlFor="case-switcher" className="block text-[11px] text-[#A7B9AE] mb-1 px-1">
            Active case
          </label>
          <select
            id="case-switcher"
            value={activeCaseId || ''}
            onChange={(e) => setActiveCaseId(e.target.value)}
            className="w-full px-2.5 py-2 text-xs bg-[#0E2018] border border-white/15 rounded-md text-white focus:border-[#D4B56A]"
          >
            {cases.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Navigation */}
      <nav aria-label="Workspace navigation" className="flex-1 overflow-y-auto px-2 py-4 space-y-0.5 caseleaf-scroll">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setView(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-[13px] transition-colors whitespace-nowrap ${
                active
                  ? 'bg-white/12 text-white font-medium'
                  : 'text-[#C6D5CC] hover:bg-white/7 hover:text-white'
              }`}
              title={sidebarCollapsed ? item.label : undefined}
            >
              <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#D4B56A]' : ''}`} aria-hidden="true" />
              {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
            </button>
          );
        })}
      </nav>

      {/* Account footer */}
      <div className="p-3 border-t border-white/10 space-y-2">
        {!sidebarCollapsed && (
          <div className="px-1.5 min-w-0">
            <div className="text-xs font-medium text-white truncate">{user.fullName}</div>
            <div className="text-[11px] text-[#A7B9AE] truncate">{user.email}</div>
          </div>
        )}
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-[#C6D5CC] hover:text-white hover:bg-white/10 rounded-md whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          {!sidebarCollapsed && <span>Sign out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="h-screen w-full flex overflow-hidden bg-[#F8F9F7]">
      {/* Desktop collapsible sidebar */}
      <div
        className={`hidden md:block shrink-0 transition-all duration-200 ${
          sidebarCollapsed ? 'w-[60px]' : 'w-[248px]'
        }`}
      >
        {renderSidebarContent()}
      </div>

      {/* Mobile drawer sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div className="w-[260px] h-full shadow-xl">{renderSidebarContent()}</div>
          <div
            className="flex-1 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Main Content + Right Source Viewer */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {/* Top bar (clean breadcrumb + source viewer toggle) */}
        <header className="h-[52px] px-4 bg-white border-b border-[#E1E6E0] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden p-1.5 text-[#132B21] hover:bg-[#F2F4F0] rounded"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm font-medium text-[#132B21] truncate">
              {activeCase ? activeCase.title : 'Cases & Setup'}
            </div>
            {activeCase?.isSample && (
              <span className="hidden sm:inline text-xs text-[#805F1E] whitespace-nowrap shrink-0">
                · Sample case
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setViewerOpen((v) => !v)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                viewerOpen
                  ? 'bg-[#132B21] text-white border-[#132B21]'
                  : 'bg-white text-[#132B21] border-[#CFD7D0] hover:bg-[#F2F4F0]'
              }`}
            >
              <PanelRightOpen className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Source Viewer</span>
            </button>
          </div>
        </header>

        {/* Export toast */}
        {toast && (
          <div className="px-4 py-2 bg-[#132B21] text-white text-xs flex items-center justify-between gap-3 shrink-0">
            <span>{toast.text}</span>
            {toast.url && (
              <a href={toast.url} className="underline text-[#D4B56A] whitespace-nowrap">
                Download again
              </a>
            )}
          </div>
        )}

        {/* Split main pane + source viewer */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <main className="flex-1 min-w-0 overflow-y-auto caseleaf-scroll">
            {view === 'settings' && (
              <SettingsView
                user={user}
                status={status}
                onUserUpdated={(u) => setUser(u)}
              />
            )}

            {view === 'cases' && (
              <CasesView
                cases={cases}
                activeCaseId={activeCaseId}
                onSelectCase={(id) => {
                  setActiveCaseId(id);
                  setView('chat');
                }}
                onRefreshCases={() => void loadCases()}
              />
            )}

            {view !== 'settings' && view !== 'cases' && !activeCaseId && (
              <CasesView
                cases={cases}
                activeCaseId={activeCaseId}
                onSelectCase={(id) => {
                  setActiveCaseId(id);
                  setView('chat');
                }}
                onRefreshCases={() => void loadCases()}
              />
            )}

            {activeCaseId && view === 'chat' && (
              <ChatWorkspace
                caseId={activeCaseId}
                caseTitle={activeCase?.title || 'Legal Research'}
                documents={documents}
                status={status}
                activeThread={activeThread}
                messages={messages}
                templates={templates}
                preferredLanguage={user.preferredLanguage}
                selectedModel={user.selectedModel}
                onThreadUpdate={(thread, nextMsgs) => {
                  setActiveThread(thread);
                  setMessages(nextMsgs);
                }}
                onSelectCitation={handleSelectCitation}
                onOpenKnowledgeBase={() => setView('knowledge')}
                onReportExported={handleReportExported}
              />
            )}

            {activeCaseId && view === 'knowledge' && (
              <KnowledgeBaseView
                caseId={activeCaseId}
                documents={documents}
                collections={collections}
                onRefresh={() => void loadCaseData(activeCaseId)}
                onInspectDocument={handleInspectDocument}
              />
            )}

            {activeCaseId && view === 'history' && (
              <HistoryView caseId={activeCaseId} onOpenThread={handleOpenThread} />
            )}

            {activeCaseId && view === 'saved' && (
              <SavedAnswersView caseId={activeCaseId} onSelectCitation={handleSelectCitation} />
            )}

            {activeCaseId && view === 'web_sources' && (
              <WebSourcesView
                caseId={activeCaseId}
                onDocumentsChanged={() => void loadCaseData(activeCaseId)}
              />
            )}

            {activeCaseId && view === 'reports' && (
              <ReportsView
                caseId={activeCaseId}
                templates={templates}
                onRefreshTemplates={() => void loadTemplates()}
              />
            )}
          </main>

          {/* Right-hand Source Viewer */}
          {viewerOpen && activeCaseId && (
            <div className="hidden lg:block w-[390px] xl:w-[440px] shrink-0 h-full overflow-hidden">
              <SourceViewer
                caseId={activeCaseId}
                documentId={inspectedDocId}
                activeCitation={activeCitation}
                onClose={() => setViewerOpen(false)}
                onDocumentUpdated={() => void loadCaseData(activeCaseId)}
              />
            </div>
          )}

          {/* Mobile overlay Source Viewer */}
          {viewerOpen && activeCaseId && (inspectedDocId || activeCitation) && (
            <div className="fixed inset-0 z-40 lg:hidden bg-black/40 flex justify-end">
              <div className="w-full max-w-[420px] h-full bg-white shadow-2xl">
                <SourceViewer
                  caseId={activeCaseId}
                  documentId={inspectedDocId}
                  activeCitation={activeCitation}
                  onClose={() => setViewerOpen(false)}
                  onDocumentUpdated={() => void loadCaseData(activeCaseId)}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
