# DevSage AI

**A RAG-powered bug investigation tool for Python and JavaScript codebases.**

Upload a repository ZIP, paste an error message, stack trace, or bug description, and get a grounded root-cause diagnosis with clickable `file:line` citations, a suggested unified diff, retrieval transparency, saved investigation history, and Markdown export.

---

## Problem Solved

Debugging unfamiliar Python or JavaScript repositories from a stack trace or vague error log wastes time jumping across files, and generic LLM chats often hallucinate file paths or line numbers. DevSage AI indexes only `.py` and `.js` source files, retrieves the exact relevant functions/classes/methods using hybrid search, and **verifies every cited file and line number** against the indexed repository before showing an answer.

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

## Architecture

```mermaid
flowchart TD
    A["ZIP Upload (.py / .js)"] --> B["Safe Extraction (size limit, path traversal & secret filter)"]
    B --> C["tree-sitter AST Chunking (function, class, method + line windows)"]
    C --> D["Embedding API"]
    D --> E["MySQL 8.0 (repositories, files, chunks + FULLTEXT + JSON embeddings)"]

    F["Bug Query / Stack Trace"] --> G["Stack Trace Parser (file:line hints + camel/snake tokens)"]
    G --> H["Cosine Similarity in Node"]
    G --> I["MySQL FULLTEXT Search"]
    E --> H
    E --> I
    H --> J["Reciprocal Rank Fusion (RRF) + Stack Trace Boost"]
    I --> J
    J --> K["Top-K Chunks -> SSE Streaming LLM (JSON)"]
    K --> L["Citation Verification (file & line range check)"]
    L --> M["Saved Report + Code Viewer + .patch / .md Export"]
```

---

## RAG Pipeline & Evaluation

- **Dataset (`eval/`):** 8 Python and JavaScript modules in `eval/corpus/` paired with 16 test cases in `eval/cases.json` (8 Python, 8 JavaScript) covering stack traces, error messages, and natural-language bug descriptions with known buggy line numbers.
- **Models:** Configurable via `.env` behind a single OpenAI-compatible provider (`src/ai/provider.js`)—tested with OpenAI (`text-embedding-3-small` + `gpt-4o-mini`), Google Gemini, and local Ollama (`nomic-embed-text` + `qwen2.5-coder:3b`).
- **Pipeline:** `tree-sitter` AST chunking → JSON-stored embeddings + MySQL `FULLTEXT` → RRF (`1 / (60 + rank)`) with stack-trace file/line boosts → top-K chunks sent in `<retrieved_code>` tags → strict `file:line` verification.
- **Evaluation Method:** `eval/run_eval.js` indexes the corpus into MySQL and measures **Recall@5** and **MRR** (Mean Reciprocal Rank) across three retrieval modes: `vector`, `keyword`, and `hybrid`.
- **Results:** Run `npm run eval` against your configured MySQL 8.0 instance and embedding provider to print the live `Recall@5` and `MRR` comparison table.

---

## Tech Stack

| Layer | Choice |
| --- | --- |
| Backend | Node.js, Express |
| Database | MySQL 8.0 (`mysql2/promise`, `FULLTEXT`, `JSON` embeddings) |
| Parsing | `tree-sitter`, `tree-sitter-python`, `tree-sitter-javascript` |
| ZIP Handling | `multer` (memory storage), `adm-zip` (no disk execution) |
| Frontend | EJS, Vanilla JavaScript, CSS, `highlight.js` (CDN) |
| AI Provider | Single OpenAI-compatible module (`src/ai/provider.js`) |
| Testing | Built-in `node:test` + `node:assert/strict` (30 tests) |

---

## Key Technical Decisions

- **No vector database:** Embeddings are stored as `JSON` in MySQL `chunks` rows and ranked in Node via `cosineSimilarity`, keeping infrastructure to Express + MySQL only.
- **AST-aware chunking:** `tree-sitter` parses `.py` and `.js` files into `function`, `class`, and `method` chunks with exact 1-based `start_line` and `end_line`, falling back to overlapping line windows for top-level code.
- **Grounded generation & prompt-injection defense:** Repository snippets are wrapped in `<retrieved_code>` tags as untrusted data. Every cited `filePath` and `startLine..endLine` is verified against `files.line_count` and the retrieved chunks before display.

---

## Setup & Environment Variables

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Create `.env` from `.env.example`:**

   | Variable | Description | Example |
   | --- | --- | --- |
   | `PORT` | Express server port | `3000` |
   | `DB_HOST` | MySQL host | `127.0.0.1` |
   | `DB_PORT` | MySQL port | `3306` |
   | `DB_USER` | MySQL username | `root` |
   | `DB_PASSWORD` | MySQL password | `your_password` |
   | `DB_NAME` | Database name | `devsage_ai` |
   | `DB_ALLOW_PUBLIC_KEY_RETRIEVAL` | Needed for local MySQL 8 `caching_sha2_password` | `true` |
   | `AI_BASE_URL` | OpenAI-compatible API base URL | `http://127.0.0.1:11434/v1` |
   | `AI_API_KEY` | Provider API key (blank for local Ollama) | `""` |
   | `EMBEDDING_MODEL` | Embedding model name | `nomic-embed-text` |
   | `LLM_MODEL` | Chat completion model name | `qwen2.5-coder:3b` |
   | `MAX_UPLOAD_MB` | Max ZIP upload size in MB | `10` |
   | `TOP_K_CHUNKS` | Top chunks sent to LLM | `8` |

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

```bash
npm test       # 30 unit & API route tests (node:test, no external DB/LLM required)
npm run eval   # Live Recall@5 and MRR evaluation (requires MySQL + embedding provider)
```

---

## Screenshots & Live Demo

- **Live Demo:** Local setup only (requires MySQL 8.0 and an LLM/embedding provider).
- **Screenshots:** *Add screenshots of the Workspace, Code Viewer modal, and "How I Found This" panel in `docs/`.*

---

## Limitations

- **Single-tenant, no auth:** Designed as a local tool without user accounts or multi-user access control.
- **Python & JavaScript only:** Other languages in an uploaded ZIP are skipped during indexing.
- **In-Node cosine scan:** Scanning all chunks of a repository in Node is fast for small/medium repos but would need an ANN index or `BLOB` packing at larger scale.
- **No auto-apply or GitHub sync:** Fixes are returned as downloadable `.patch` diffs for human review rather than committed automatically.
