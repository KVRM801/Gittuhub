# Caseleaf AI — Beginner Setup, Deployment & Troubleshooting Guide

Welcome! This guide explains in plain English how to run Caseleaf AI, connect your own Supabase database and Gemini AI key, deploy cleanly, and stay safe.

---

## 1. Two ways Caseleaf AI works

1. **Immediate Preview (Local Isolated Workspace)**
   - Works immediately right after build without Supabase keys.
   - Creates separate accounts with salted password hashing (`scrypt`), stores files inside `.data/uploads/` (ignored by Git), and keeps every user's cases, searches, history, and downloads strictly isolated.
   - Click **Open fictional sample case** on the sign-in screen to explore *Kaveri Textiles Ltd. v. Orion Cold Chain Pvt. Ltd.* with contradictory notices, blank pricing, noisy scan excerpts, and a timestamped call transcript.

2. **Connected Production Mode (Supabase + Gemini)**
   - Uses **Supabase Auth**, **private Storage bucket (`caseleaf-documents`)**, **PostgreSQL with `pgvector`**, and the official **`@google/genai` SDK**.
   - Note on architecture: this preview workspace runs on **Vite + React 19 + Express (`server.ts`)** to match the container runtime. All SQL schema, Row-Level Security policies, private storage rules, and the exact 4 Vercel environment variables are already prepared in `SETUP.sql` and `.env.example` so you can deploy directly or port routes to Next.js App Router cleanly.

---

## 2. Create your Supabase database (one-time)

1. Sign up for a free project at **https://supabase.com**.
2. Once your project is ready, open **SQL Editor** in the left menu.
3. Open the file **`SETUP.sql`** from the root of this project, copy all of its contents, paste them into the SQL Editor, and click **Run**.
   - This creates all tables, turns on the `vector` (`pgvector`) extension, adds full-text and vector indexes, enforces Row-Level Security (RLS) so users can never see each other's cases, and creates the private `caseleaf-documents` storage bucket.
4. Go to **Authentication → URL Configuration**:
   - Set **Site URL** to your live app URL (for example `https://your-app.vercel.app`).
   - Add the same URL under **Redirect URLs** so email confirmation and password reset links return users to your site.

---

## 3. Add the four environment variables

Never paste keys into chat or commit `.env` files to Git! Add **exactly these four variable names** in this order in **Vercel → Project Settings → Environment Variables** (or **Settings → Secrets** in AI Studio):

| Order | Variable Name | Visibility | Where to find it |
| --- | --- | --- | --- |
| 1 | `NEXT_PUBLIC_SUPABASE_URL` | Public | Supabase → Project Settings → API → Project URL |
| 2 | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public | Supabase → Project Settings → API → Publishable / Anon key |
| 3 | `SUPABASE_SECRET_KEY` | **Server-only** | Supabase → Project Settings → API → Service Role / Secret key |
| 4 | `GEMINI_API_KEY` | **Server-only** | Google AI Studio → Get API key |

Keep variables #3 and #4 **server-only** (never prefix them with `NEXT_PUBLIC_` or `VITE_`).

---

## 4. Background indexing jobs & limits

- Uploads are saved to private storage first, validated for type and size (max **25 MB** per file), and queued into a persistent indexing job.
- Documents are processed in bounded batches (5 chunks per batch) with up to **3 automatic retries** and clear progress (`Queued → Processing → Indexing → Ready`).
- If a document is deleted, it is disabled immediately and all derived chunks, jobs, and snapshot links are purged.
- On serverless hosts with short request timeouts, keep files under 15–20 MB or run indexing jobs with an external cron/worker hitting your job queue table (`public.indexing_jobs`).

---

## 5. Quotas & free-tier tips

- **Gemini API**: Default model is **`gemini-helium`** (free-tier friendly). You can switch models or click **Test connection** in **Settings**. If you hit a `429` rate limit, wait a minute or reduce batch size.
- **Embeddings**: Generated with **`gemini-embedding-2`**. If embeddings are unavailable, full-text + semantic fallback still allows you to search documents and ask Gemini questions (zero keyword matches alone never block Gemini).
- **Supabase Free Tier**: 500 MB database and 1 GB private storage is plenty for student projects and small chambers files.

---

## 6. Troubleshooting

- **"Gemini is currently unavailable"**: Check that `GEMINI_API_KEY` is saved in server environment variables and redeploy / restart the server. Meanwhile, use **Search sources locally** to search case documents without AI.
- **Email confirmation link doesn't open the right domain**: Confirm your **Site URL** in Supabase → Authentication → URL Configuration matches your deployed HTTPS domain.
- **Website import rejected**: Private/internal IP addresses (`localhost`, `127.0.0.1`, `192.168.x.x`, `10.x.x.x`, etc.) and redirects are intentionally blocked to keep your server safe. Enter the final public `https://` URL.
- **PDF highlight says coordinates unavailable**: Embedded text layers and plain-text/scanned excerpts may lack exact word boxes. Caseleaf AI tells you honestly when precision is limited and still opens the matching page and quote.
- **Missing price / unsigned draft**: Caseleaf AI never guesses a blank tariff (`INR [____]`) or assumes an unsigned draft was executed. Review the flagged warnings in the **Source Viewer** before relying on any document.

---

## 7. Security & hand-over checklist

- [ ] `SETUP.sql` executed on Supabase PostgreSQL
- [ ] Supabase **Site URL** configured for email confirmation & password reset
- [ ] All 4 environment variables added (first 2 public, last 2 server-only)
- [ ] `.env` and `.data/` excluded from Git (verify with `git status`)
- [ ] Gemini **Test connection** succeeds inside **Settings**
- [ ] Two separate test accounts confirmed unable to view each other's cases, previews, search results, citations, or exports
- [ ] Verified final legal citations and amounts against original signed PDFs before filing
