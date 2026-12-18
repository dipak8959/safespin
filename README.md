# Song Decision Guard — Gemini Decision 2 Lab

**Live Demo (GitHub Pages):** https://dipak8959.github.io/song-decision-guard/

An open-source (MIT) educational React + FastAPI application demonstrating **Google Gemini Decision 2 (`gemini-decision-2`)** via the Decisions API (`v1beta`).

Evaluate whether a song contains foul language and estimate its kid-safety probability in a **single prefill pass with zero output tokens**—combining `noul` (yes/no), `choice` (age rating), and `score` (0–4 severity rubric) with deterministic, fail-closed safety rules.

## Two Ways to Run

1. **GitHub Pages (Live Static Demo):** Open https://dipak8959.github.io/song-decision-guard/
   - **Simulator Mode** works immediately with zero API key.
   - **Live API Mode (BYOK):** Paste your own free Google AI Studio key (kept strictly in browser `sessionStorage`, never stored on GitHub) to evaluate real hosted YouTube URLs directly via `gemini-decision-2`.
2. **Full-Stack Local Mode (FastAPI + React):** Run the Python backend with server-side `.env` secrets, rate limiting, and `google-genai >= 3.2.0`.

## Buffett & Munger Inversion Guardrails

- **Zero Copyrighted Media Storage:** Never downloads, rips, or stores YouTube audio or lyrics. Uses canonical hosted YouTube URLs, official `youtube-nocookie.com` embeds, and caches only numeric Decision 2 JSON scores in memory.
- **Fail-Closed 3-Zone Verdict Engine:** Separates AI probability scoring from code-side policy. Any low-confidence (`< 75%`) or ambiguous result escalates to **`NEEDS_REVIEW`** instead of falsely claiming **`KID_SAFE`**.
- **Margin of Safety:** Strict YouTube URL allowlist (SSRF protection), per-IP rate limiting (15 req/min on backend), pre-flight duration cap (`<= 10 min`), and `resolution="low"` on video inputs.

## Local Full-Stack Quick Start

### 1. Backend (FastAPI + `google-genai`)
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env  # Add GEMINI_API_KEY (and optional YOUTUBE_API_KEY)
uvicorn backend.main:app --reload --port 8000
```

### 2. Frontend (React + TypeScript + Vite)
```bash
cd frontend
npm install
npm run dev
```

### 3. Run Backend Unit Tests
```bash
PYTHONPATH=. .venv/bin/pytest -v
```
