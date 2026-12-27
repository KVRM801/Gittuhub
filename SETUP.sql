-- Caseleaf AI — Fresh Supabase Database & Storage Setup
-- Run this entire script once in the Supabase Dashboard -> SQL Editor.
-- Safe to review before executing; no secret keys are included here.

create extension if not exists pgcrypto;
create extension if not exists vector;

-- 1. User profiles (synced automatically with auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique not null,
  full_name text not null default '',
  role text not null default 'lawyer' check (role in ('lawyer', 'student', 'researcher', 'admin')),
  preferred_language text not null default 'english' check (preferred_language in ('english', 'hindi', 'hinglish')),
  selected_model text not null default 'gemini-helium',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. Cases (Matters) — strict multi-user separation via case_members
create table if not exists public.cases (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  matter_number text not null default '',
  jurisdiction text not null default 'India',
  court text not null default '',
  client_role text not null default '',
  summary text not null default '',
  is_sample boolean not null default false,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.case_members (
  case_id uuid not null references public.cases(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  member_role text not null default 'editor' check (member_role in ('owner', 'editor', 'viewer')),
  added_at timestamptz not null default now(),
  primary key (case_id, user_id)
);

-- 3. Collections for organizing documents within a case
create table if not exists public.collections (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  name text not null,
  description text not null default '',
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- 4. Documents (Knowledge Base items)
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  collection_id uuid references public.collections(id) on delete set null,
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  title text not null,
  original_filename text not null,
  storage_path text not null,
  mime_type text not null,
  size_bytes bigint not null default 0,
  sha256_hash text not null default '',
  doc_category text not null default 'case_record'
    check (doc_category in ('agreement', 'legislation', 'judgment', 'case_record', 'web_source', 'media_transcript', 'note')),
  jurisdiction text not null default 'India',
  doc_date date,
  signature_status text not null default 'unknown'
    check (signature_status in ('signed', 'unsigned', 'unknown', 'not_applicable')),
  tags text[] not null default '{}',
  page_count int not null default 1,
  version_number int not null default 1,
  status text not null default 'queued'
    check (status in ('queued', 'processing', 'ocr_review', 'indexing', 'ready', 'error', 'disabled', 'deleted')),
  error_message text,
  selected_for_chat boolean not null default true,
  review_flags jsonb not null default '[]'::jsonb,
  source_url text,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 5. Document versions (history + correction tracking)
create table if not exists public.document_versions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  version_number int not null,
  storage_path text,
  change_note text not null default '',
  approved boolean not null default false,
  approved_by uuid references auth.users(id) on delete set null,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- 6. Evidence chunks (raw OCR separated from cleaned text, offsets, coords, pgvector + FTS)
create table if not exists public.document_chunks (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  case_id uuid not null references public.cases(id) on delete cascade,
  version_number int not null default 1,
  chunk_index int not null,
  page_number int not null default 1,
  section_ref text not null default '',
  clause_type text not null default 'general',
  raw_text text not null,
  clean_text text not null,
  start_offset int not null default 0,
  end_offset int not null default 0,
  bbox jsonb, -- optional { x, y, width, height } normalized 0..1 coordinates for scanned PDF highlights
  timestamp_start text,
  timestamp_end text,
  ocr_quality_score real not null default 1.0,
  uncertain_terms text[] not null default '{}',
  embedding vector(768),
  fts tsvector generated always as (to_tsvector('english', coalesce(section_ref, '') || ' ' || coalesce(clean_text, ''))) stored,
  created_at timestamptz not null default now()
);

create index if not exists idx_chunks_case_doc on public.document_chunks(case_id, document_id);
create index if not exists idx_chunks_fts on public.document_chunks using gin(fts);
create index if not exists idx_chunks_embedding on public.document_chunks
  using ivfflat (embedding vector_cosine_ops) with (lists = 100);

-- 7. Persistent resumable indexing jobs
create table if not exists public.indexing_jobs (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  document_id uuid not null references public.documents(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  stage text not null default 'queued',
  status text not null default 'queued' check (status in ('queued', 'running', 'completed', 'failed', 'cancelled')),
  progress_percent int not null default 0,
  processed_batches int not null default 0,
  total_batches int not null default 1,
  attempts int not null default 0,
  max_attempts int not null default 3,
  last_error text,
  checkpoint jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 8. Chat threads & messages
create table if not exists public.chat_threads (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'New Research',
  mode text not null default 'general'
    check (mode in ('general', 'agreement_review', 'risk_analysis', 'student_explainer', 'timeline', 'opposing_arguments', 'custom_template')),
  language text not null default 'english',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  thread_id uuid not null references public.chat_threads(id) on delete cascade,
  case_id uuid not null references public.cases(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  claims jsonb not null default '[]'::jsonb,
  citations jsonb not null default '[]'::jsonb,
  gaps text[] not null default '{}',
  model_used text,
  verified boolean not null default false,
  created_at timestamptz not null default now()
);

-- 9. Saved answers
create table if not exists public.saved_answers (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid references public.chat_messages(id) on delete set null,
  title text not null,
  content text not null,
  citations jsonb not null default '[]'::jsonb,
  tags text[] not null default '{}',
  created_at timestamptz not null default now()
);

-- 10. Authorised public website sources & snapshots
create table if not exists public.web_sources (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  document_id uuid references public.documents(id) on delete set null,
  created_by uuid not null references auth.users(id) on delete cascade,
  url text not null,
  title text not null default '',
  refresh_interval_hours int not null default 168,
  approved boolean not null default false,
  last_checked_at timestamptz,
  last_hash text not null default '',
  previous_snapshot text,
  latest_snapshot text,
  status text not null default 'active',
  created_at timestamptz not null default now()
);

-- 11. Custom research templates & exported reports
create table if not exists public.research_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  case_id uuid references public.cases(id) on delete cascade,
  name text not null,
  description text not null default '',
  prompt_template text not null,
  is_shared boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  title text not null,
  format text not null check (format in ('pdf', 'docx')),
  storage_path text,
  citation_count int not null default 0,
  created_at timestamptz not null default now()
);

-- 12. Helper function for membership checks (avoids RLS recursion)
create or replace function public.is_case_member(target_case_id uuid)
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.case_members cm
    where cm.case_id = target_case_id
      and cm.user_id = auth.uid()
  );
$$;

-- Automatically create profile row on new auth.users signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 13. Hybrid permission-filtered retrieval RPC (semantic + full-text)
create or replace function public.match_document_chunks(
  p_case_id uuid,
  p_query_text text,
  p_query_embedding vector(768) default null,
  p_selected_doc_ids uuid[] default null,
  p_jurisdiction text default null,
  p_date_from date default null,
  p_date_to date default null,
  p_match_count int default 14
)
returns table (
  chunk_id uuid,
  document_id uuid,
  doc_title text,
  doc_category text,
  version_number int,
  page_number int,
  section_ref text,
  clean_text text,
  raw_text text,
  start_offset int,
  end_offset int,
  bbox jsonb,
  timestamp_start text,
  timestamp_end text,
  uncertain_terms text[],
  signature_status text,
  semantic_score float,
  keyword_score float,
  combined_score float
)
language sql
security definer
stable
set search_path = public
as $$
  with allowed_docs as (
    select d.id, d.title, d.doc_category, d.version_number, d.signature_status
    from public.documents d
    where d.case_id = p_case_id
      and public.is_case_member(d.case_id)
      and d.status = 'ready'
      and d.deleted_at is null
      and (p_selected_doc_ids is null or d.id = any(p_selected_doc_ids))
      and (p_jurisdiction is null or lower(d.jurisdiction) = lower(p_jurisdiction))
      and (p_date_from is null or d.doc_date is null or d.doc_date >= p_date_from)
      and (p_date_to is null or d.doc_date is null or d.doc_date <= p_date_to)
  ),
  scored as (
    select
      c.id as chunk_id,
      c.document_id,
      ad.title as doc_title,
      ad.doc_category,
      c.version_number,
      c.page_number,
      c.section_ref,
      c.clean_text,
      c.raw_text,
      c.start_offset,
      c.end_offset,
      c.bbox,
      c.timestamp_start,
      c.timestamp_end,
      c.uncertain_terms,
      ad.signature_status,
      case
        when p_query_embedding is not null and c.embedding is not null
          then greatest(0.0, 1.0 - (c.embedding <=> p_query_embedding))
        else 0.0
      end as semantic_score,
      coalesce(ts_rank_cd(c.fts, websearch_to_tsquery('english', coalesce(p_query_text, ''))), 0.0) as keyword_score
    from public.document_chunks c
    join allowed_docs ad on ad.id = c.document_id
    where c.case_id = p_case_id
      and c.version_number = ad.version_number
  )
  select
    s.chunk_id, s.document_id, s.doc_title, s.doc_category, s.version_number,
    s.page_number, s.section_ref, s.clean_text, s.raw_text, s.start_offset, s.end_offset,
    s.bbox, s.timestamp_start, s.timestamp_end, s.uncertain_terms, s.signature_status,
    s.semantic_score, s.keyword_score,
    (s.semantic_score * 0.65 + least(s.keyword_score, 1.0) * 0.35) as combined_score
  from scored s
  order by combined_score desc, s.page_number asc
  limit least(greatest(p_match_count, 1), 40);
$$;

-- 14. Enable Row-Level Security on every table
alter table public.profiles enable row level security;
alter table public.cases enable row level security;
alter table public.case_members enable row level security;
alter table public.collections enable row level security;
alter table public.documents enable row level security;
alter table public.document_versions enable row level security;
alter table public.document_chunks enable row level security;
alter table public.indexing_jobs enable row level security;
alter table public.chat_threads enable row level security;
alter table public.chat_messages enable row level security;
alter table public.saved_answers enable row level security;
alter table public.web_sources enable row level security;
alter table public.research_templates enable row level security;
alter table public.reports enable row level security;

-- Profiles policies
create policy "profiles_select_self" on public.profiles for select using (id = auth.uid());
create policy "profiles_update_self" on public.profiles for update using (id = auth.uid());

-- Cases policies
create policy "cases_member_select" on public.cases for select using (public.is_case_member(id));
create policy "cases_owner_insert" on public.cases for insert with check (owner_id = auth.uid());
create policy "cases_owner_update" on public.cases for update using (owner_id = auth.uid());
create policy "cases_owner_delete" on public.cases for delete using (owner_id = auth.uid());

-- Case members policies
create policy "case_members_select" on public.case_members for select using (public.is_case_member(case_id));
create policy "case_members_insert_owner" on public.case_members for insert with check (
  exists (select 1 from public.cases c where c.id = case_id and c.owner_id = auth.uid())
);
create policy "case_members_delete_owner" on public.case_members for delete using (
  exists (select 1 from public.cases c where c.id = case_id and c.owner_id = auth.uid())
);

-- Shared case-scoped policies
create policy "collections_member_all" on public.collections for all using (public.is_case_member(case_id)) with check (public.is_case_member(case_id));
create policy "documents_member_all" on public.documents for all using (public.is_case_member(case_id)) with check (public.is_case_member(case_id));
create policy "document_versions_member_all" on public.document_versions for all using (
  exists (select 1 from public.documents d where d.id = document_id and public.is_case_member(d.case_id))
);
create policy "chunks_member_all" on public.document_chunks for all using (public.is_case_member(case_id)) with check (public.is_case_member(case_id));
create policy "jobs_member_all" on public.indexing_jobs for all using (public.is_case_member(case_id)) with check (public.is_case_member(case_id));
create policy "threads_member_all" on public.chat_threads for all using (public.is_case_member(case_id) and user_id = auth.uid()) with check (public.is_case_member(case_id) and user_id = auth.uid());
create policy "messages_member_all" on public.chat_messages for all using (
  exists (select 1 from public.chat_threads t where t.id = thread_id and t.user_id = auth.uid() and public.is_case_member(t.case_id))
);
create policy "saved_member_all" on public.saved_answers for all using (public.is_case_member(case_id) and user_id = auth.uid()) with check (public.is_case_member(case_id) and user_id = auth.uid());
create policy "web_sources_member_all" on public.web_sources for all using (public.is_case_member(case_id)) with check (public.is_case_member(case_id));
create policy "templates_owner_all" on public.research_templates for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "reports_member_all" on public.reports for all using (public.is_case_member(case_id)) with check (public.is_case_member(case_id));

-- 15. Private Storage Bucket (path convention: <case_id>/<document_id>/<filename>)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'caseleaf-documents',
  'caseleaf-documents',
  false,
  52428800,
  array[
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'text/plain',
    'text/markdown',
    'text/csv',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'image/png',
    'image/jpeg',
    'image/webp',
    'audio/mpeg',
    'audio/wav',
    'audio/mp4',
    'audio/webm',
    'video/mp4',
    'video/webm'
  ]
)
on conflict (id) do nothing;

-- Private storage policies: only members of the case folder may read/write/delete
create policy "storage_case_read" on storage.objects for select
using (
  bucket_id = 'caseleaf-documents'
  and public.is_case_member((split_part(name, '/', 1))::uuid)
);

create policy "storage_case_insert" on storage.objects for insert
with check (
  bucket_id = 'caseleaf-documents'
  and public.is_case_member((split_part(name, '/', 1))::uuid)
);

create policy "storage_case_delete" on storage.objects for delete
using (
  bucket_id = 'caseleaf-documents'
  and public.is_case_member((split_part(name, '/', 1))::uuid)
);
