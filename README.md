# VEGA

**A creative production workspace for developing stories and producing finished publications.**

English · [Русская версия](README.ru.md)

[Install](#installation) · [First account and keys](#first-account-and-api-keys) · [Operations and backups](#operation-and-data) · [Troubleshooting](#installation-checks-and-troubleshooting) · [Public server requirements](#public-domain-deployment)

VEGA brings AI-assisted creation, editing, story continuity and release preparation into one project. It is built for writers, small studios and teams developing a story across scripts, books, comics, educational materials and interactive narratives. The current launcher starts a personal workspace with password login and automatic project access. The underlying team profile also supports invitations, project permissions and approval roles.

Start with a pitch, a synopsis or existing documents. Specify the deliverables, develop them through reviewable revisions, and keep track of the sources and approvals behind each result. For example, one project can contain a **30-second short script and a 10-minute episode**, each with its own audience, style, scope and duration.

> **Status: development preview, suitable for a private pilot.** Hosted text generation, versioned editing and a real Gemini image adapter are implemented. Live image-provider acceptance, public server deployment, audio/video generation and external publishing integrations remain in progress. The repository also contains synthetic adapters for tests and some worker paths. See [installation](#installation) and [public-domain deployment](#public-domain-deployment) before choosing a hosting setup.

## Product direction

VEGA is moving toward a server-hosted workspace that teams can access from a browser. Alongside scripts, series and other creative workflows, teams will be able to take an approved manuscript and artwork through layout and proofing to a finished publication.

| Planned deliverable | What the user receives                                                                                                                 |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Illustrated book    | A print interior PDF in a standard trim size, a separate cover file matched to the printer’s specifications, and a proof for approval. |
| Coloring book       | A print PDF of approved line art, with a preview of page order and blank backs when single-sided printing is requested.                |
| Comic               | A lettered comic with approved artwork, an ordered print PDF and a digital package of page images.                                     |
| Standalone images   | Approved artwork files in the requested dimensions and format for digital delivery or print.                                           |

Print releases will be checked against a named printer profile. [Production scope and acceptance criteria](docs/implementation/server-production.md).

## The author’s workflow

1. **Bring the idea.** Enter a topic or attach DOCX, TXT, Markdown or PDF. Scanned PDFs go through OCR; review the extracted text before using it.
2. **Choose the outputs.** Select up to six text formats per request and answer separate clarification questions for each.
3. **Develop the material.** Edit manually or request AI changes, compare before/after, accept or reject, and restore an earlier version as a new revision. For a comic, create and review the script first, then generate panel images from it. Panel images and print-ready lettered pages have separate workflows.
4. **Maintain continuity.** For a series, select the branch, season, episode and story time; confirm the facts and editorial lessons that should guide later work.
5. **Approve and prepare delivery.** Use the relevant studio’s validation, approval and export workflow. Previously approved source revisions stay intact.

## What is available

| Area                        | Current capabilities                                                                                                                                                                                                                                              |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Creative Studio             | 12 text-output formats: short video script, screenplay, director’s plan, book outline/first chapter, comic script, storyboard descriptions, educational material, interactive story, visual brief, audio script, video plan and product brief.                    |
| Specialized studios         | Editors for screenplay structure, director’s tables, manuscripts, comics, visual bibles, coloring and product layouts, learner/teacher materials, storyboards, timelines and branching narratives. Text-field refinement adapters cover 13 native document types. |
| Series and editorial memory | Versioned, human-confirmed story facts and reusable editorial lessons, scoped by project, format, series branch and story time.                                                                                                                                   |
| Source documents            | Text extraction and OCR with visible processing status, elapsed time, a cleanup preview and the original OCR for comparison. The creative attachment flow uses extracted text; it does not automatically add the original file to the asset library.              |
| Collaboration and review    | Shared text editing with Yjs/WebSocket, comments, tasks, version history, explicit approvals and source/dependency tracking.                                                                                                                                      |
| Delivery and governance     | Markdown from the Creative Studio; studio-specific exports such as JSON, CSV, DOCX, PDF and EPUB, subject to their checks. Rights metadata, protected assets, project permissions and organization isolation.                                                     |

The interface is currently Russian; the content workflow supports 19 language choices. A video plan or visual brief is a text deliverable. The Creative Studio can request comic panel images through Gemini and save PNG previews as project assets. End-to-end image quality and paid-provider acceptance remain to be verified. Interactive narrative exports are intended for an external game engine.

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
    API --> AI[Hosted text and image inference]
    API --> OCR[Isolated conversion and OCR]
    API --> Assets[Private object storage]
```

- **TypeScript workspace:** domain rules, application services, persistence, API and UI are separate packages. [Source layout](docs/20_Файловая_структура.md).
- **Data integrity:** immutable revisions, optimistic concurrency, exact-revision approvals, PostgreSQL transactions and RLS.
- **AI execution:** server-encrypted credentials, saved request/context snapshots, atomic token reservations and request deduplication. The personal launcher disables the application’s daily token cap. Provider quotas, account balance and project budgets still apply. The team profile retains its daily organization cap.
- **Document processing:** bounded Docker converters, Tesseract/Poppler OCR and explicit review of uncertain extraction.

Useful code entry points: [generation service](packages/application/src/ai/creative/service.ts), [editorial memory](packages/application/src/ai/creative/memory.ts), [native adapters](packages/application/src/ai/native/adapters.ts), [collaboration](packages/application/src/collaboration/service.ts).

## Installation

For a **single Linux server with HTTPS and 1–2 invited users**, use the [internal server runbook (Russian)](docs/runbooks/internal-server.md). The server launcher, worker and systemd templates are included; qualify the installation on the target host before inviting users. The local/tunnel instructions below remain available.

The server profile targets `https://vega.vcpath.us` with basic auth, an IP allowlist and Brevo mail. Configure the team's actual IPs, password hashes and Brevo API key on the host; users can access the service in a browser without an SSH tunnel.

### Handoff to the server operator

For an installation handoff, record the server OS/architecture, checkout path, service account, SSH address, chosen access profile, backup location and person responsible for AI billing. Supply credentials through a private channel. This repository contains source code and migrations; existing documents, assets, users and saved provider keys require the separate backup set described below.

The current layout runs **Node.js and the built web application directly on the host**. Compose runs **PostgreSQL, MinIO and Mailpit**. Conversion/media tools run in additional Docker containers on demand. `docker compose up` alone does not start the VEGA application.

Commands in the installation sections run **on the server**, inside the checkout, except the SSH tunnel command, which runs **on the operator’s computer**. Use a second server terminal for account bootstrap and diagnostics while the application occupies the first terminal. The browser opens on the operator’s computer through the tunnel.

An installation is accepted when the operator can restart services, log in, reopen saved work, download an asset and restore a backup on a separate host. AI generation and queued exports have additional acceptance checks below. Agree on responsibility for supervised startup and public-domain implementation before handing over an unattended/shared service.

### Choose a deployment profile

| Profile                          | Current support                                                                                                                                                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local computer                   | The documented Windows/PowerShell path below starts the complete personal workspace.                                                                                                                                            |
| Private server pilot             | Run the same workspace on the server and connect through an SSH tunnel. All services remain on loopback. Windows is the documented host; Linux commands are provided below but have not been qualified on a fresh Linux server. |
| Internal Linux server, 1–2 users | Server launcher, worker, HTTPS proxy, systemd and cold backup are provided. See the [runbook](docs/runbooks/internal-server.md); target-host acceptance is still required.                                                      |
| Public domain / multiple users   | Requires a production launcher, deployment configuration and operational acceptance. See [the remaining work](#public-domain-deployment). There is no turnkey production Compose stack in this repository.                      |

The server needs outbound HTTPS to package/image registries during installation and to the configured AI providers during generation. Local model weights and a GPU are not required. A useful **initial pilot estimate** is 4 CPU cores, 8 GB RAM and 40 GB free SSD space, with additional capacity for assets, Docker images and backups. This is a planning estimate, not a measured capacity guarantee. Measure OCR/export workloads and growth before sizing production.

### Prerequisites

| Dependency    | Required version or purpose                                                                                                                                                                           |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Git           | Clone and update the source, including committed rendering fonts.                                                                                                                                     |
| Node.js       | **24.18.0**, exactly as pinned in `toolchain.lock.json`.                                                                                                                                              |
| pnpm          | **10.34.7**, installed privately below.                                                                                                                                                               |
| Python        | **3.13.2** for repository checks and tooling.                                                                                                                                                         |
| Docker        | Docker Desktop using Linux containers on Windows, or Docker Engine on Linux; Compose v2 and a running daemon. The application account must be able to run Docker for conversion and media processing. |
| OpenSSL       | Git for Windows normally supplies `C:/Program Files/Git/usr/bin/openssl.exe`; on Linux install `openssl` on PATH. A custom binary can be selected with `VEGA_OPENSSL`.                                |
| Google Chrome | Required on the API/worker host for browser-based PDF/layout exports; renderers use Playwright’s `chrome` channel. Install through Playwright below if absent.                                        |

Run commands from the repository root. Stop on a nonzero exit code and resolve the error before continuing. Keep the same checkout path and service account for subsequent starts. The application reads relative files from this working directory.

Before installation, run `node --version`, `python --version`, `docker version` and `docker compose version`. Node/Python must match the pins above, Docker must report a reachable server, and Compose must be v2. The repository enforces exact Node.js versions, so a newer globally installed Node may also fail. On Windows, if PowerShell blocks `.ps1` execution, use `node .tools/pnpm/node_modules/pnpm/bin/pnpm.cjs` instead of `.\tools\dev\pnpm.ps1` until dependencies are installed; afterwards use `node node_modules/pnpm/bin/pnpm.cjs`. These execute the same pinned CLI without changing machine-wide execution policy.

### First installation — Windows / PowerShell

```powershell
git clone https://github.com/shibumi2906/VEGA.git
Set-Location VEGA
npm.cmd install --prefix .tools/pnpm --no-package-lock --ignore-scripts --no-audit --no-fund pnpm@10.34.7
.\tools\dev\pnpm.ps1 install --frozen-lockfile
.\tools\dev\pnpm.ps1 toolchain:check
.\tools\dev\pnpm.ps1 build
```

The project is also available at [Path-animation/VEGA](https://github.com/Path-animation/VEGA). To deploy that copy, substitute `https://github.com/Path-animation/VEGA.git` in the clone command. Keep one source remote for updates and record the deployed commit with `git rev-parse HEAD`.

Pull the exact images used by [the dependency stack](infra/compose/compose.dev.yaml). Its `pull_policy: never` means a fresh host needs this explicit step.

```powershell
docker pull postgres@sha256:742f40ea20b9ff2ff31db5458d127452988a2164df9e17441e191f3b72252193
docker pull minio/minio@sha256:14cea493d9a34af32f524e538b8346cf79f3321eff8e708c1e2960462bd8936e
docker pull axllent/mailpit@sha256:94f6b70c1436defae6799d9ac7ff0eeff9540465b842026d5cdb018f1c0234ea
.\tools\dev\pnpm.ps1 dev:up
.\tools\dev\pnpm.ps1 db:bootstrap
.\tools\dev\pnpm.ps1 db:migrate
```

`dev:up` creates `var/dev/services.env` with random service passwords. `db:bootstrap` creates database roles and databases; `db:migrate` applies migrations to `vega_dev`. Reuse these files and volumes on later starts.

Build document/OCR and media tools. The media image is also used when converting generated comic images to PNG.

```powershell
docker build -f infra/containers/converter.Dockerfile -t vega-converter:local .
docker build -f infra/containers/media.Dockerfile -t vega-media:local .
.\tools\dev\pnpm.ps1 exec playwright install chrome
.\tools\dev\pnpm.ps1 dev:identity
```

Keep the last process running. Open **https://127.0.0.1:3443**. The generated development certificate is self-signed and valid for 30 days; browsers need to trust this local certificate. The [TLS helper](tools/testing/tls.mjs) validates expiry at startup. Certificate renewal is described under troubleshooting. This certificate is for the private pilot.

### Linux private pilot — command equivalents

Install the pinned runtimes, Docker/Compose, OpenSSL and Chrome’s operating-system dependencies first. This path follows the same scripts; fresh Linux installation and service supervision remain to be verified. Run as a dedicated account with access to Docker, from the checkout root.

```bash
npm install --prefix .tools/pnpm --no-package-lock --ignore-scripts --no-audit --no-fund pnpm@10.34.7
node .tools/pnpm/node_modules/pnpm/bin/pnpm.cjs install --frozen-lockfile
node node_modules/pnpm/bin/pnpm.cjs toolchain:check
node node_modules/pnpm/bin/pnpm.cjs build
```

Run the three `docker pull` commands above, then:

```bash
node node_modules/pnpm/bin/pnpm.cjs dev:up
node node_modules/pnpm/bin/pnpm.cjs db:bootstrap
node node_modules/pnpm/bin/pnpm.cjs db:migrate
docker build -f infra/containers/converter.Dockerfile -t vega-converter:local .
docker build -f infra/containers/media.Dockerfile -t vega-media:local .
node node_modules/pnpm/bin/pnpm.cjs exec playwright install chrome
node node_modules/pnpm/bin/pnpm.cjs dev:identity
```

Use the same `node node_modules/pnpm/bin/pnpm.cjs` prefix for later pnpm commands in this README. On Linux, restrict `var/dev` to the service account, for example with `chmod -R go-rwx var/dev`. On Windows, use NTFS permissions for that account. These files include encryption keys and passwords.

### Private access to a remote server

From your own computer, replace `USER` and `SERVER` with the SSH account and server address:

```bash
ssh -N -o ExitOnForwardFailure=yes -L 3443:127.0.0.1:3443 -L 18025:127.0.0.1:18025 USER@SERVER
```

Keep the tunnel open and visit **https://127.0.0.1:3443** locally. Mailpit is available at **http://127.0.0.1:18025** during first-account setup. Use the exact application URL, including `127.0.0.1`; it matches the configured origin, invitation links and secure cookies. The server only needs its restricted SSH ingress for this profile. Keep database, object storage and Mailpit private. The local ports on your computer must be free.

### First account and API keys

With the services and application running, use a second terminal in the repository root:

```powershell
.\tools\dev\pnpm.ps1 admin:bootstrap --email you@example.com
```

Open Mailpit at **http://127.0.0.1:18025**, find the invitation, follow its link and set your password. Mailpit captures mail locally; no external email is sent. There is no default login/password. `admin:bootstrap` is the internal name of the one-time account setup command. The personal UI automatically grants project access and does not require assigning an administrator or project permissions.

Replace `you@example.com` with the email address you intend to use as the login. On an existing installation, keep the existing account. `BOOTSTRAP_ALREADY_COMPLETED` means the initial invitation/account already exists; check Mailpit or use the password-reset flow rather than deleting database data.

In **Настройки ИИ** (AI settings), save the provider keys separately:

| Setting | Current use                                                                                                                          |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| OpenAI  | Creative text generation; model ID in the current adapter is `gpt-6.1-sol`.                                                          |
| Gemini  | Image generation; current API model ID is `gemini-3.1-flash-image` (Nano Banana 2). Some interface labels still say Nano Banana 2.1. |

A successful save clears the input and updates the saved-key status. Reload the page and confirm the status persists. The stored key itself is never displayed. In the personal profile Gemini credentials are shared across the organization’s projects. Keys are encrypted in PostgreSQL using `var/dev/ai-credential-key`; retain both together. Provider billing and access to the configured model must be enabled. Saving a key confirms storage, not a successful generation request. Source of truth: [OpenAI adapter](apps/api/src/adapters/openai-creative.ts), [Gemini adapter](apps/worker/src/adapters/gemini-image.ts).

The launcher reads service credentials from **`var/dev/services.env`**. It does not load an arbitrary root `.env` or provide a `DATABASE_URL` switch. AI keys are entered in the UI. Never place them in frontend source, commits or screenshots.

## Operation and data

### Ports and persistent storage

All published ports bind to `127.0.0.1` in this profile.

| Service                         | Host port                | Data/configuration                                                                                                                               |
| ------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| HTTPS application and WebSocket | 3443                     | Build in `apps/web/dist`; launcher `tools/dev/identity-server.ts`.                                                                               |
| PostgreSQL                      | 15432                    | Named Docker volume `vega-dev_postgres-data`; user data in `vega_dev`. Includes documents, memory, jobs, account records and encrypted API keys. |
| S3-compatible MinIO             | 19000 API, 19001 console | Volume `vega-dev_object-data`; application bucket `vega-assets`.                                                                                 |
| Mailpit                         | 11025 SMTP, 18025 web    | Volume `vega-dev_mail-data`; local invitations and password emails.                                                                              |
| Service secrets                 | No port                  | `var/dev/services.env`, `mfa-key`, `csrf-secret`, `ai-credential-key`.                                                                           |
| Development TLS                 | No port                  | `var/dev/tls/localhost.key` and `localhost.crt`.                                                                                                 |

`var/dev` is excluded from Git. Docker volumes live in Docker-managed storage, separately from the checkout. Moving or cloning the repository alone does not move user data. Do not regenerate service passwords or encryption keys while keeping an existing database. Bootstrap does not rotate existing database-role passwords.

### Start, stop and background jobs

For a normal start, run `dev:up`, then `dev:identity` from the built checkout. Run `build` again after source changes, or use `dev` to build and launch together. Stop the foreground application with Ctrl+C. `dev:down` stops dependencies and keeps volumes. Avoid `down --volumes`, volume removal and global Docker cleanup on a machine holding user data.

The repository includes a bounded operator worker, rather than a continuously supervised worker service:

```powershell
.\tools\dev\pnpm.ps1 worker:once --organization ORGANIZATION_UUID --user USER_UUID --limit 10
```

Supply real active organization/user IDs from the installation. It processes at most the requested number of jobs and exits; the accepted range is 1–100. It uses the team permission profile, so the personal UI’s automatic access is not sufficient for every queued action. Some handlers use `FakeProvider`, while Gemini has a real image adapter. Check [the worker wiring](tools/operator/run-safe-worker.ts) for the intended job type before relying on an export or generated asset. The HTTP launcher does not automatically start this operator worker.

For unattended operation, a host service manager still needs a service definition with a fixed working directory, service account, Docker access, restart policy, graceful shutdown and log rotation. There are no supplied systemd/Windows service units or tested production worker supervisor.

### Backup and recovery

Back up **PostgreSQL, object storage and `var/dev` as one recoverable set**. Mailpit is useful to retain during a pilot. Keep the source commit ID and image digests with each backup. Copy encrypted backups off the server and restrict access to the encryption keys.

A simple cold backup for this single-host pilot is below. It stops services briefly and archives all three existing volumes. Run in PowerShell from the checkout root after stopping the application and every operator worker. The directory must be outside the checkout and have enough free space. Adjust its location for your server.

```powershell
$backupRoot = Join-Path (Split-Path (Get-Location).Path -Parent) ('VEGA-backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $backupRoot -ErrorAction Stop | Out-Null
.\tools\dev\pnpm.ps1 dev:down
if ($LASTEXITCODE -ne 0) { throw 'Stop failed; do not copy live volumes' }
$backupImage = 'postgres@sha256:742f40ea20b9ff2ff31db5458d127452988a2164df9e17441e191f3b72252193'
foreach ($volume in @('vega-dev_postgres-data', 'vega-dev_object-data', 'vega-dev_mail-data')) {
    docker volume inspect $volume | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Missing volume $volume" }
    docker run --rm --network none --entrypoint tar --mount "type=volume,src=$volume,dst=/source,readonly" --mount "type=bind,src=$backupRoot,dst=/backup" $backupImage -C /source -czf "/backup/$volume.tar.gz" .
    if ($LASTEXITCODE -ne 0) { throw "Backup failed for $volume" }
}
Copy-Item -LiteralPath var/dev -Destination (Join-Path $backupRoot 'dev') -Recurse -ErrorAction Stop
git rev-parse HEAD | Set-Content -LiteralPath (Join-Path $backupRoot 'commit.txt')
Get-ChildItem -LiteralPath $backupRoot -Recurse -File | Get-FileHash -Algorithm SHA256 | Select-Object Hash, @{Name='Path';Expression={$_.Path.Substring($backupRoot.Length + 1)}} | Export-Csv -LiteralPath (Join-Path $backupRoot 'sha256.csv') -NoTypeInformation
.\tools\dev\pnpm.ps1 dev:up
```

Restart the application separately. A failure leaves the pilot stopped for investigation. This is a cold, same-profile snapshot; it does not establish production RPO/RTO or replace scheduled backups.

**Restore on an isolated replacement host** using the recorded source commit and pinned images. Before starting Compose or running database bootstrap, create the three named volumes, restore each archive into its corresponding empty volume, and copy the backed-up `dev` directory to `var/dev`. A volume restore command has this shape, after verifying the destination volume is new and empty:

```powershell
# Set $backupRoot to the absolute backup directory and $backupImage to the pinned image above.
foreach ($entry in (Import-Csv -LiteralPath (Join-Path $backupRoot 'sha256.csv'))) {
    $actual = Get-FileHash -LiteralPath (Join-Path $backupRoot $entry.Path) -Algorithm SHA256 -ErrorAction Stop
    if ($actual.Hash -ne $entry.Hash) { throw "Checksum mismatch for $($entry.Path)" }
}
docker volume create vega-dev_postgres-data
docker run --rm --network none --entrypoint tar --mount 'type=volume,src=vega-dev_postgres-data,dst=/target' --mount "type=bind,src=$backupRoot,dst=/backup,readonly" $backupImage -C /target -xzf /backup/vega-dev_postgres-data.tar.gz
```

Repeat for `vega-dev_object-data` and `vega-dev_mail-data` with the matching archives. Do not extract into a live or populated volume. Verify the recorded checksums, retain original file ownership inside volumes, restore secret-file permissions, then run `dev:up` and `dev:identity` from the recorded build. Test login, an old document, editorial memory, an asset download and saved-key status. Run migrations only when subsequently upgrading. PostgreSQL’s physical volume requires the compatible pinned PostgreSQL image and host architecture. A version/platform change needs a separately tested logical dump/restore procedure. Rehearse recovery before trusting a backup.

### Updating the installation

1. Record the running commit and finish or stop active generation/jobs. Take and verify a complete backup.
2. With the application stopped, `git pull --ff-only` in a clean checkout. Review changed runtime pins, image digests and migrations.
3. Install with `install --frozen-lockfile`, run `toolchain:check`, rebuild with `build`, and pull/rebuild changed Docker images.
4. Run `dev:up`, then `db:migrate`. Run `db:bootstrap` only when the installation needs newly introduced roles/databases.
5. Start `dev:identity` and repeat the checks below. Keep the backup until acceptance.

Applied migrations have recorded checksums; editing old SQL files breaks verification. There is no automatic down-migration. A rollback after schema changes requires a tested compatible version or restoration of the full pre-update backup, including assets and keys. Restoring that backup discards writes made afterwards.

## Installation checks and troubleshooting

After startup, check `dev:status`, open the UI, sign in, create a project, edit and reopen a document, attach a PDF and inspect extracted text. Confirm saved-key status after reload. A small text request and a comic image request are separate **paid provider checks**; inspect both results and provider usage. Check the required studio’s export and queued worker path separately.

For a concrete process/database check, run from a second Windows terminal on the server, or locally with the SSH tunnel open:

```powershell
curl.exe --fail --silent --show-error --insecure https://127.0.0.1:3443/health
curl.exe --fail --silent --show-error --insecure https://127.0.0.1:3443/ready
```

On Linux use `curl` in place of `curl.exe`. Expect HTTP 200 with `{"status":"ok","service":"vega-api"}` and `{"status":"ready","service":"vega-api"}` respectively. `--insecure` is limited here to the known loopback pilot with its self-signed certificate. Public HTTPS checks must validate the trusted domain certificate. If the readiness endpoint returns 503, inspect PostgreSQL status, migration results and the matching service secrets.

`GET /health` indicates the API process is responding. `GET /ready` in the full launcher checks its identity database connection. Neither proves working MinIO, converters, workers, provider billing or print output. The standalone `dev:api` / `apps/api/dist/main.js` entry only starts the API foundation without wiring identity, storage and the full web workspace. Use `dev:identity` for this pilot.

| Symptom                                                  | Check / action                                                                                                                                                                                        |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Missing Docker image on `dev:up`                         | Pull the three pinned images above; the stack deliberately uses `pull_policy: never`.                                                                                                                 |
| Build of the converter fails on an apt/version assertion | The Dockerfile pins system-package versions. Retain an already validated image or qualify updated pins; removing checks changes the toolchain.                                                        |
| Login, cookies or invitation link fails                  | Keep `https://127.0.0.1:3443` in the browser, working SSH forwards, the same `var/dev`, and the trusted local certificate. `localhost`, HTTP and a server IP are different origins.                   |
| Certificate expired                                      | Stop the app, move only `var/dev/tls/localhost.key` and `localhost.crt` to a restricted archive, then restart to generate a matching pair and trust the replacement. Preserve the other secret files. |
| Key input becomes empty                                  | Successful save clears it. Verify the saved status after reload. If absent, check the request response and server log without exposing the key.                                                       |
| OpenAI `credit_balance_exhausted` / `insufficient_quota` | Check that API account/project’s billing and credits. Removing a VEGA limit does not change provider balance.                                                                                         |
| OpenAI rate limit                                        | Inspect the provider error code and request rate. A 429 alone does not identify exhausted credits.                                                                                                    |
| Image request fails                                      | Confirm the Gemini key, billed project, access to the model ID in the adapter, outbound HTTPS and `vega-media:local`. A text script alone does not create images.                                     |
| Empty/garbled PDF text                                   | Confirm `vega-converter:local`, Docker access and OCR status. Compare the original/extracted text and correct uncertain OCR before generation.                                                        |
| Export stays queued or Chrome is missing                 | Check the worker path/permissions, required renderer and installed Google Chrome on the process host.                                                                                                 |
| Password authentication or decryption fails after moving | Restore the matching database, `services.env`, `mfa-key` and `ai-credential-key`. Generating replacement secrets does not recover the original encrypted values.                                      |

Repository checks, preferably on a disposable installation rather than a user server:

```powershell
.\tools\dev\pnpm.ps1 quality:static
.\tools\dev\pnpm.ps1 quality:integration
.\tools\dev\pnpm.ps1 production:readiness
```

Integration/security checks create and clear synthetic test data in the fixed test databases; never point them at user data. Reports are under `artifacts/quality`. `production:readiness` reports missing deployment decisions from [pending-decisions.json](infra/environments/pending-decisions.json); a successful manifest check alone is not a deployment or acceptance test.

## Public-domain deployment

Before exposing a shared service, implement and qualify these parts. A reverse proxy alone does not change the hardcoded development origin.

| Concern            | Required implementation / decision                                                                                                                                                                                                                                                           |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Application entry  | A production launcher wiring identity, content DB, private storage, encrypted credentials, built web files and readiness. Current reference is [identity-server.ts](tools/dev/identity-server.ts); `main.ts` is the foundation entry.                                                        |
| Configuration      | Replace fixed loopback endpoints/ports, `vega_dev` and file-based secrets with validated deployment configuration. `PORT`/`HOST` currently apply to the foundation entry; `DATABASE_URL`, `PUBLIC_ORIGIN`, S3 and provider environment switches are not implemented configuration contracts. |
| Access profile     | Choose the personal/private or team authentication policy explicitly. The pilot sets `localWorkspace: true` and `localPasswordOnly: true`; shared-service identity and access must be tested separately.                                                                                     |
| Domain and TLS     | DNS, trusted certificate and renewal, proxy forwarding, exact `publicOrigin` for origin/CSRF checks, cookie behavior and WebSocket upgrades. Match invitation/password links to the public URL.                                                                                              |
| Email              | Replace `LocalSmtpMail`/Mailpit with a real delivery adapter and configured sender. The current mailer has a fixed loopback SMTP target and no external SMTP/TLS configuration.                                                                                                              |
| Jobs and assets    | Supervised worker dispatch with real adapters for advertised outputs; health checks, retries, restart recovery, Docker sandbox access and private object storage.                                                                                                                            |
| Operations         | Process/container packaging, service startup after reboot, secrets distribution, restricted networking, monitoring/log rotation, scheduled encrypted backups and a demonstrated restore.                                                                                                     |
| Release acceptance | Qualified provider calls, manuscript/comic/image flow, rights and print-profile checks, load/capacity measurements and release rollback rehearsal.                                                                                                                                           |

[Deployment](docs/runbooks/deployment.md), [cloud](infra/cloud/README.md) and [backup infrastructure](infra/backup/README.md) currently contain preparation placeholders. They do not supply a production stack. Select the hosting provider, region, budget, retention and recovery targets in the implementation plan before committing to a public launch. The installation commands above document the existing private pilot; public deployment still requires code and infrastructure work.

## Documentation and project status

The [implementation plan](docs/implementation/plan.json) and [status ledger](docs/implementation/status.json) track staged work and evidence. Older runbooks may describe an earlier permission profile or a foundation-only launch; use this README for the current pilot setup and check the referenced code when extending it.

- [Product and boundaries](docs/01_Продукт_и_границы.md) · [User workflows](docs/03_Пользовательские_процессы.md)
- [Server product scope and print acceptance](docs/implementation/server-production.md)
- [Creative Studio, series and source files](docs/runbooks/creative-evolution.md) · [Native refinement](docs/runbooks/native-refinement.md)
- [Editorial memory](docs/implementation/editorial-memory-overview.md) · [Evaluation](docs/runbooks/memory-evaluation.md)
- [Technical specification](docs/19_Техническая_спецификация.md) · [Architecture](docs/04_Архитектура.md)
- [Historical implementation notes](docs/implementation/readme-status-archive-2026-10-26.md)
