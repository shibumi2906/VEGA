# VEGA

**A creative production workspace for developing stories and producing finished publications.**

English · [Русская версия](README.ru.md)

VEGA brings AI-assisted creation, editing, story continuity and release preparation into one project. It is built for writers, small studios and teams developing a story across scripts, books, comics, educational materials and interactive narratives. Access is invitation-only, with project-specific permissions and an assigned approver.

Start with a pitch, a synopsis or existing documents. Specify the deliverables, develop them through reviewable revisions, and keep track of the sources and approvals behind each result. For example, one project can contain a **30-second short script and a 10-minute episode**, each with its own audience, style, scope and duration.

> **Status: local development preview.** Hosted text generation and versioned editing workflows are implemented. Production deployment, qualified real image/audio/video generators and external publishing integrations remain in progress. The repository includes explicitly identified synthetic provider adapters for testing.

## Product direction

VEGA is moving toward a server-hosted workspace that teams can access from a browser. Alongside scripts, series and other creative workflows, teams will be able to take an approved manuscript and artwork through layout and proofing to a finished publication.

| Planned deliverable | What the user receives |
|---|---|
| Illustrated book | A print interior PDF in a standard trim size, a separate cover file matched to the printer’s specifications, and a proof for approval. |
| Coloring book | A print PDF of approved line art, with a preview of page order and blank backs when single-sided printing is requested. |
| Comic | A lettered comic with approved artwork, an ordered print PDF and a digital package of page images. |
| Standalone images | Approved artwork files in the requested dimensions and format for digital delivery or print. |

Print releases will be checked against a named printer profile. [Production scope and acceptance criteria](docs/implementation/server-production.md).

## The author’s workflow

1. **Bring the idea.** Enter a topic or attach DOCX, TXT, Markdown or PDF. Scanned PDFs go through OCR; review the extracted text before using it.
2. **Choose the outputs.** Select up to six text formats per request and answer separate clarification questions for each.
3. **Develop the material.** Edit manually or request AI changes, compare before/after, accept or reject, and restore an earlier version as a new revision.
4. **Maintain continuity.** For a series, select the branch, season, episode and story time; confirm the facts and editorial lessons that should guide later work.
5. **Approve and prepare delivery.** Use the relevant studio’s validation, approval and export workflow. Previously approved source revisions stay intact.

## What is available

| Area | Current capabilities |
|---|---|
| Creative Studio | 12 text-output formats: short video script, screenplay, director’s plan, book outline/first chapter, comic script, storyboard descriptions, educational material, interactive story, visual brief, audio script, video plan and product brief. |
| Specialized studios | Editors for screenplay structure, director’s tables, manuscripts, comics, visual bibles, coloring and product layouts, learner/teacher materials, storyboards, timelines and branching narratives. Text-field refinement adapters cover 13 native document types. |
| Series and editorial memory | Versioned, human-confirmed story facts and reusable editorial lessons, scoped by project, format, series branch and story time. |
| Source documents | Text extraction and OCR with visible processing status, elapsed time, a cleanup preview and the original OCR for comparison. The creative attachment flow uses extracted text; it does not automatically add the original file to the asset library. |
| Collaboration and review | Shared text editing with Yjs/WebSocket, comments, tasks, version history, explicit approvals and source/dependency tracking. |
| Delivery and governance | Markdown from the Creative Studio; studio-specific exports such as JSON, CSV, DOCX, PDF and EPUB, subject to their checks. Rights metadata, protected assets, project permissions and organization isolation. |

The interface is currently Russian; the content workflow supports 19 language choices. A video plan or visual brief is a text deliverable. Finished media generation requires the separate provider work listed in the implementation plan. Interactive narrative exports are intended for an external game engine.

## How VEGA retains editorial experience

VEGA implements **memory-augmented generation with human-in-the-loop feedback**. An accepted text revision in the Creative Studio can propose a lesson containing the editor’s feedback, a before/after example and a source reference. An editor confirms or adjusts the lesson before later requests can retrieve it as context.

For instance, “express emotion through observable actions” can become a screenplay preference, while the series memory separately records approved events and character knowledge. Lessons remain editable and can be disabled. Model weights stay unchanged: adaptation happens through persistent memory and context engineering.

Each request records its selected context and rule versions. Confirmed rules also guide supported native text edits; automatic lesson proposals currently originate in the Creative Studio text-revision workflow. Technical behavior is tested; the effect on artistic quality and editing time still needs the [paired model/editor evaluation](docs/runbooks/memory-evaluation.md). [Mechanism, scope and installation notes](docs/implementation/editorial-memory-overview.md).

## Architecture

```mermaid
flowchart LR
    Web[React / TypeScript UI] -->|HTTPS and WebSocket| API[NestJS / Fastify API]
    API --> DB[(PostgreSQL)]
    API --> Jobs[Durable jobs and workers]
    API --> AI[Hosted text inference]
    API --> OCR[Isolated conversion and OCR]
    API --> Assets[Private object storage]
```

- **TypeScript workspace:** domain rules, application services, persistence, API and UI are separate packages. [Source layout](docs/20_Файловая_структура.md).
- **Data integrity:** immutable revisions, optimistic concurrency, exact-revision approvals, PostgreSQL transactions and RLS.
- **AI execution:** server-encrypted credentials, saved request/context snapshots, atomic token reservations and request deduplication. The Creative Studio shares a 200,000 input/output-token daily organization limit, resetting at 00:00 UTC.
- **Document processing:** bounded Docker converters, Tesseract/Poppler OCR and explicit review of uncertain extraction.

Useful code entry points: [generation service](packages/application/src/ai/creative/service.ts), [editorial memory](packages/application/src/ai/creative/memory.ts), [native adapters](packages/application/src/ai/native/adapters.ts), [collaboration](packages/application/src/collaboration/service.ts).

## Run locally

The documented development path is **Windows + PowerShell**, with **Node.js 24.18.0**, **Python 3.13.2**, Docker Desktop and Git for Windows/OpenSSL. pnpm **10.34.7** is pinned; the repository launcher avoids changing a global pnpm installation.

For a fresh checkout, from the repository root:

```powershell
npm.cmd install --prefix .tools/pnpm --no-package-lock --ignore-scripts --no-audit --no-fund pnpm@10.34.7
.\tools\dev\pnpm.ps1 install --frozen-lockfile
.\tools\dev\pnpm.ps1 toolchain:check
.\tools\dev\pnpm.ps1 build
.\tools\dev\pnpm.ps1 dev:up
.\tools\dev\pnpm.ps1 db:bootstrap
.\tools\dev\pnpm.ps1 db:migrate
docker build -f infra/containers/converter.Dockerfile -t vega-converter:local .
.\tools\dev\pnpm.ps1 dev:identity
```

Open **https://127.0.0.1:3443**. This uses a development TLS certificate. On later runs, reuse the installed dependencies and database; `dev:up` starts the services and `dev` builds and starts the application. Specialized rendering/export tools have additional dependencies documented in their runbooks.

**First access:** create the initial administrator with `.\tools\dev\pnpm.ps1 admin:bootstrap --email YOUR_EMAIL` through the repository launcher, then accept the invitation from local Mailpit at **http://127.0.0.1:18025**. Accounts are invitation-only. [Account setup](docs/runbooks/identity.md).

**Text generation:** configure your API key in **Администрирование → OpenAI** (Administration → OpenAI). Provider use can incur charges. [Key configuration and encryption](docs/runbooks/openai-credentials.md).

**Persistence:** keep PostgreSQL data and the generated secrets under `var/dev` together with the documented recovery process. Editorial memory is stored in PostgreSQL and survives application restarts; it requires migrations 0098–0100. Starting VEGA does not require a model-training step or a local LLM installation. Retrieved memory consumes normal input tokens. [Development setup](docs/runbooks/development.md).

## Verification and project status

```powershell
.\tools\dev\pnpm.ps1 quality:static
.\tools\dev\pnpm.ps1 quality:integration
```

Integration checks require the local services and use disposable test databases. Full security tests clear synthetic `vega_test` data; they must not be redirected to a user database. Local reports live under `artifacts/quality`; committed implementation evidence lives under `reviews/implementation`. Local test results are distinct from remote CI and user acceptance.

The implemented profile includes text generation, document editing, memory, permissions, protected assets and format-specific export paths. Production infrastructure, real media-provider qualification and final end-to-end product acceptance remain open. Current authority: [plan](docs/implementation/plan.json) and [status ledger](docs/implementation/status.json). [Detailed historical development notes](docs/implementation/readme-status-archive-2026-10-26.md).

## Documentation

- [Product and boundaries](docs/01_Продукт_и_границы.md) · [User workflows](docs/03_Пользовательские_процессы.md)
- [Creative Studio, series and source files](docs/runbooks/creative-evolution.md) · [Native document refinement](docs/runbooks/native-refinement.md)
- [Technical specification](docs/19_Техническая_спецификация.md) · [Architecture](docs/04_Архитектура.md)
- [Security and rights](docs/09_Безопасность_и_права.md) · [Infrastructure prerequisites](infra/environments/README.md)
