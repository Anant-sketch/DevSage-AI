# DevSage AI

**RAG-powered bug investigation tool for Python and JavaScript codebases.**  
Upload a repository ZIP, paste an error message, stack trace, or bug description, and get a grounded root-cause diagnosis with clickable `file:line` citations, a suggested unified diff, retrieval transparency, saved investigation history, and Markdown export.

---

## Why DevSage AI?

- **Grounded, not guessed:** Every cited `filePath` and `startLine..endLine` is verified against the indexed repository files and retrieved chunks before display. If the retrieved code does not support an answer, DevSage explicitly says so instead of hallucinating.
- **No vector database required:** Embeddings are stored as `JSON` in MySQL 8.0 and ranked in Node.js via cosine similarity, keeping the stack simple and inspectable (`Node.js + Express + MySQL`).
- **AST-aware chunking:** Uses `tree-sitter` to parse `.py` and `.js` files by `function`, `class`, and `method` (with overlapping line-window fallback for top-level code).
- **Hybrid retrieval:** Combines semantic vector similarity and MySQL `FULLTEXT` search using **Reciprocal Rank Fusion (RRF)**, plus automatic boosts for files and line ranges named in stack traces.
- **Prompt-injection defense:** Repository code is wrapped in `<retrieved_code>` tags and explicitly treated as untrusted data, never instructions; all code rendered in the UI is HTML-escaped.

---

## Architecture & Pipeline

```text
ZIP Upload ──▶ Safe Extraction (size limit, path traversal & secret filtering)
                  │
                  ▼
           tree-sitter AST Chunking (functions, classes, methods + line-window fallback)
                  │
                  ▼
           Embedding API ──▶ MySQL 8.0 (repositories, files + content, chunks, investigations, feedback)

Bug Query  ──▶ Stack Trace Parser (extracts file:line hints & expands camel/snake keywords)
                  │
                  ├──▶ Vector Cosine Similarity (computed in Node)
                  ├──▶ MySQL FULLTEXT Search
                  │
                  ▼
           Reciprocal Rank Fusion (RRF) + Stack Trace File/Line Boost
                  │
                  ▼
           Top-K Chunks ──▶ SSE Streaming LLM (JSON) ──▶ Citation Verification ──▶ Saved Report
```

---

## Key Features

1. **Clickable Citations & Code Viewer**: Every verified `file:line-line` citation opens a slide-over viewer with `highlight.js` syntax highlighting, 1-based line numbers, and the cited lines highlighted and scrolled into view.
2. **Diff View & `.patch` Download**: Renders valid unified diffs with red/green line highlighting, **Copy**, and **Download `.patch`**; falls back gracefully to a plain code block when the suggestion is not a unified diff.
3. **"How I Found This" Transparency Panel**: Collapsible table showing every retrieved chunk's fused rank, file, symbol, line range, vector score, keyword score, stack-trace boost, and final score directly from the retrieval step.
4. **Live Progress & Streaming**: Displays **1. Indexing → 2. Retrieving → 3. Analyzing** stage pills and streams LLM tokens over Server-Sent Events (`POST /api/investigate/stream`).
5. **Repo Explorer Sidebar**: Shows repository stats (file count, chunk count, Python/JS breakdown) and a clickable file tree wired to the code viewer.
6. **Investigation History**: Saves each investigation in MySQL (`investigations` table) so reopening a past run restores the full report without calling the LLM again.
7. **Feedback & Markdown Export**: Thumbs up/down rating + optional comment (`investigation_feedback` table) and one-click `.md` report export.
8. **Theme & Accessibility**: Persistent Dark/Light mode toggle (`localStorage`), responsive layout, keyboard navigation (`Esc` closes modal), and `:focus-visible` outlines.

---

## Tech Stack

| Layer | Choice |
| --- | --- |
| Backend | Node.js, Express |
| Database | MySQL 8.0 (`mysql2/promise`, `FULLTEXT`, `JSON` embeddings) |
| Parsing | `tree-sitter`, `tree-sitter-python`, `tree-sitter-javascript` |
| ZIP Handling | `multer` (memory storage), `adm-zip` (no disk execution) |
| Frontend | EJS, Vanilla JavaScript, CSS, `highlight.js` (CDN) |
| AI Provider | Single OpenAI-compatible module (`src/ai/provider.js`) supporting OpenAI, Gemini, or local Ollama |
| Testing | Built-in `node:test` + `node:assert/strict` (30 tests) |

---

## API Endpoints

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Express + MySQL health check |
| `GET` | `/` | Main EJS workspace UI |
| `GET` | `/api/repositories` | List indexed repositories |
| `POST` | `/api/repositories` | Upload & index a `.zip` repository |
| `DELETE` | `/api/repositories/:id` | Delete repository (cascades files, chunks, history) |
| `GET` | `/api/repositories/:id/files` | File list and language stats for sidebar |
| `GET` | `/api/repositories/:id/file?path=...` | Safe file content lookup for code viewer |
| `POST` | `/api/investigate` | Run hybrid retrieval + grounded LLM diagnosis |
| `POST` | `/api/investigate/stream` | SSE progress (`stage`, `token`, `result`) endpoint |
| `GET` | `/api/repositories/:id/investigations` | List saved investigations for a repository |
| `GET` | `/api/investigations/:id` | Load a saved investigation without calling the LLM |
| `POST` | `/api/investigations/:id/feedback` | Save thumbs up/down rating and optional comment |
| `GET` | `/api/investigations/:id/export` | Download investigation report as Markdown (`.md`) |

---

## Project Structure

```text
src/
  ai/provider.js               # OpenAI-compatible embeddings + streaming/JSON LLM client
  chunking/codeChunker.js      # tree-sitter Python & JS AST chunker + line-window fallback
  config/env.js                # Typed .env loader
  db/migrate.js                # Idempotent MySQL schema runner
  db/pool.js                   # mysql2/promise pool + health check
  db/repositoryStore.js        # Transactions, file/chunk queries, FULLTEXT, history, feedback
  db/schema.sql                # repositories, files, chunks, investigations, investigation_feedback
  generation/investigator.js   # Prompt builder, LLM call, strict citation verification
  generation/reportFormatter.js# Markdown report export formatter
  ingestion/indexService.js    # Orchestrates ZIP -> chunks -> embeddings -> MySQL
  ingestion/zipIngestor.js     # ZIP validation, path traversal checks, secret/folder filters
  retrieval/hybridRetriever.js # RRF + stack trace boosting + vector/keyword/hybrid modes
  retrieval/similarity.js      # Cosine similarity in Node
  retrieval/stackTraceParser.js# Python/JS stack trace parser & identifier tokenizer
  public/app.js                # Vanilla JS frontend (SSE, code viewer, diff, history, feedback)
  public/styles.css            # Responsive dark/light theme styles
  views/index.ejs              # Server-rendered EJS template
  app.js                       # Express routes & upload handling
  server.js                    # Server startup & graceful shutdown
eval/
  corpus/                      # Sample Python & JS modules with known bugs
  cases.json                   # 16 evaluation queries (8 Python, 8 JavaScript)
  metrics.js                   # Recall@5 and MRR calculations
  run_eval.js                  # Live MySQL + embedding evaluation script
tests/
  phase1.test.js ... phase6.test.js, ui_features.test.js
```

---

## Setup & Running Locally

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Configure environment:**
   Copy `.env.example` to `.env` and fill in your MySQL credentials and AI provider (works with OpenAI, Google Gemini's OpenAI-compatible endpoint, or local Ollama):
   ```env
   PORT=3000
   DB_HOST=127.0.0.1
   DB_PORT=3306
   DB_USER=root
   DB_PASSWORD=your_mysql_password
   DB_NAME=devsage_ai
   DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true

   # Example: Local Ollama (no API key required)
   AI_BASE_URL=http://127.0.0.1:11434/v1
   AI_API_KEY=
   EMBEDDING_MODEL=nomic-embed-text
   LLM_MODEL=qwen2.5-coder:3b
   ```
3. **Run database migrations:**
   ```bash
   npm run db:migrate
   ```
4. **Start the server:**
   ```bash
   npm start
   ```
   Open `http://localhost:3000`.

---

## Running Tests & Evaluation

- **Unit & API tests** (`node:test`, no external DB or LLM required):
  ```bash
  npm test
  ```
- **Retrieval evaluation** (`Recall@5` and `MRR` for `vector`, `keyword`, and `hybrid` modes across 16 Python and JavaScript test cases) against live MySQL + your configured embedding model:
  ```bash
  npm run eval
  ```

---

## Limitations

- **Single-tenant, no auth:** Designed as a local/portfolio tool without user accounts or multi-user access control.
- **Python & JavaScript only:** Other languages in an uploaded ZIP are skipped during indexing.
- **In-Node cosine scan:** Scanning all chunks of a repository in Node is fast for small/medium repos (thousands of chunks) but would need an ANN index or `BLOB` packing at larger scale.
- **No auto-apply or GitHub sync:** Fixes are returned as downloadable `.patch` diffs for human review rather than committed automatically.

---

## 90-Second Demo Script

1. **0:00–0:15 (Intro & Repo Upload):** Show the two-column UI, toggle Light/Dark mode, and upload a Python/JS repository `.zip`. Point out the **1. Indexing** progress pill and the **Repository Sidebar** populating with file/chunk/language stats and the clickable file tree.
2. **0:15–0:35 (Bug Query & Live Streaming):** Paste a stack trace (e.g. a Python `KeyError` or JS `TypeError`) and click **Investigate Bug**. Highlight the **2. Retrieving → 3. Analyzing** progress pills and live token stream.
3. **0:35–0:55 (Grounded Citations & Diff):** Click a verified `file:line` citation badge to open the **Code Viewer** modal with syntax highlighting and the cited lines scrolled into view. Close with `Esc`, then show the red/green **Suggested Fix** diff and **Download `.patch`** button.
4. **0:55–1:15 (Transparency & Guardrails):** Expand **How I found this** to show vector score, MySQL full-text score, RRF rank, and stack-trace boost. Highlight citation verification and prompt-injection isolation.
5. **1:15–1:30 (History, Feedback & Export):** Click **👍 Helpful** + **Export Markdown**, then click an older item in **Investigation History** to show instant reload from MySQL with zero LLM calls.
