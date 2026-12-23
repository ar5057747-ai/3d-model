# SENGRA AI

**From Image to Reality.**

SENGRA AI is a full-stack AAA 3D character generation and inspection platform combining:

- **AI Vision Analysis** (server-side Gemini Vision via `@google/genai` Interactions API) for face structure, body proportions, hair, layered clothing, PBR roughness/metalness estimates, rigging bone targets, and topology plans.
- **Pluggable Image-to-3D Engine Adapters** for **Hunyuan3D**, **Tripo3D (OpenAPI v2)**, and any compatible custom REST 3D engine (Meshy, Rodin, Trellis, InstantMesh).
- **Interactive Three.js PBR Studio** with studio `RoomEnvironment` reflections, three-point lighting presets, wireframe/normals/clay/UV grid inspection, humanoid skeleton rig overlay, `A-Pose` / `Idle` / `Walk` / `Run` animation preview, and direct local `.glb` / `.gltf` / `.obj` import.
- **Real Multi-Format Export** generating genuine binary `.glb`, JSON `.gltf`, Wavefront `.obj`, ASCII `.fbx` (7.4), and a ready-to-run Blender Python look-dev setup script (`.py`).
- **Project Library & History** backed by persistent storage on the Node.js Express server.

---

## Universal Hosting Architecture

SENGRA AI runs cleanly across major hosting platforms with GitHub-connected automatic deploys:

- **Full-Stack (Recommended):** **Render** (`render.yaml`) or **Docker** (`Dockerfile`) hosts both the React/Three.js frontend and the Node.js Express backend (API routes, Tripo/Hunyuan3D/Custom adapters, webhook receiver, and persistent storage) under one HTTPS origin.
- **Split Frontend + Backend:** Deploy the static frontend on **Vercel** (`vercel.json`), **Netlify** (`netlify.toml`), or **GitHub Pages** (`.github/workflows/deploy.yml`) and point `VITE_API_BASE_URL` at your deployed backend service (Render, Railway, Fly.io, or Cloud Run).

Static hosts (Vercel static output, Netlify static output, GitHub Pages) cannot run long-lived backend servers or hold private API keys—keep all secrets on the backend host only.

---

## Required Environment Variables

Never commit real secrets to GitHub. Copy `.env.example` to `.env` for local runs and configure production keys in your hosting provider's secret manager.

| Variable | Where | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Backend only | Enables real AI character image analysis (`POST /api/analyze`). |
| `TRIPO_API_KEY` | Backend only | Tripo3D OpenAPI v2 key for image-to-3D and text-to-3D PBR `.glb` generation. |
| `TRIPO_API_BASE_URL` | Backend only (optional) | Defaults to `https://api.tripo3d.ai/v2/openapi`. |
| `TRIPO_WEBHOOK_SECRET` | Backend only | HMAC-SHA256 signing secret used to verify `POST /api/webhooks/tripo` requests. |
| `HUNYUAN3D_API_URL` | Backend only | Base URL for a self-hosted or cloud Hunyuan3D API (`POST /generate`, `GET /status/:id`). |
| `HUNYUAN3D_API_KEY` | Backend only (optional) | Bearer token sent to your Hunyuan3D worker. |
| `CUSTOM_3D_API_URL` | Backend only | REST endpoint for compatible external 3D engines (`POST /jobs`, `GET /jobs/:id`). |
| `CUSTOM_3D_API_KEY` | Backend only (optional) | API key sent via `CUSTOM_3D_AUTH_HEADER` (default `Authorization`). |
| `PUBLIC_BACKEND_URL` | Backend only | Public HTTPS URL of your backend (e.g. `https://sengra-ai.onrender.com`). Used to compose the webhook URL shown in the Deploy dashboard. Never use `localhost` in production. |
| `PUBLIC_FRONTEND_URL` | Backend only | Public HTTPS URL of your frontend (e.g. `https://your-app.vercel.app`). |
| `ALLOWED_ORIGINS` | Backend only | Comma-separated frontend origins allowed by CORS. |
| `DATA_DIR` | Backend only (optional) | Persistent disk volume path for project JSON, uploads, webhook logs, and `.glb` files (default `./data`). |
| `VITE_API_BASE_URL` | Frontend build | Public HTTPS URL of your deployed backend when hosting frontend separately (Vercel, Netlify, GitHub Pages). Leave empty for single-origin Render/Docker. |
| `VITE_BASE_PATH` | Frontend build | `/` for Render, Vercel, Netlify, and custom domains; `/<repo-name>/` for GitHub Pages project sites (auto-set in GitHub Actions). |

---

## Backend API Endpoints

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Service health, uptime, storage status, and configuration flags. |
| `GET` | `/api/engines` | Availability of Hunyuan3D, Tripo3D, and Custom REST adapters. |
| `GET` | `/api/deployment/status` | Live deployment diagnostics, public URLs, webhook readiness, and recent error/event logs. |
| `POST` | `/api/analyze` | Server-side Gemini Vision analysis of an uploaded character reference. |
| `POST` | `/api/jobs` | Submit an **image-to-3D** generation job to the selected engine adapter. |
| `POST` | `/api/jobs/text-to-3d` | Submit a **text-to-3D** generation job to Tripo3D OpenAPI v2. |
| `GET` | `/api/jobs/:projectId/:jobId` | Poll live engine task status and sync completed `.glb` models. |
| `GET` | `/api/projects` | List saved projects and generation history. |
| `GET` | `/api/projects/:id/download` | Download a project's generated `.glb` file (path-confined). |
| `DELETE` | `/api/projects/:id` | Delete a project and its stored artifacts. |
| `POST` | `/api/webhooks/tripo` | Public HTTPS webhook receiver for Tripo task completion/failure events (HMAC-SHA256 verified). |

---

## Tripo AI Webhook Setup

1. Deploy your backend to a public HTTPS host (e.g. Render).
2. Set `PUBLIC_BACKEND_URL` to your live HTTPS backend origin (never `localhost` or a placeholder).
3. Generate a strong random secret and save it as `TRIPO_WEBHOOK_SECRET` in your backend environment.
4. Register the webhook URL in your Tripo developer dashboard:
   ```
   https://<your-backend-host>/api/webhooks/tripo
   ```
5. Every incoming webhook request is verified using HMAC-SHA256 over the raw JSON body (`x-tripo-signature` / `x-webhook-signature` / `x-signature` with constant-time comparison). Requests fail with `503` if `TRIPO_WEBHOOK_SECRET` is unset, or `401` if the signature is missing or invalid.
6. On `success` / `completed`, the server downloads the generated `.glb` (with host allowlist checks), stores it inside `DATA_DIR`, updates the matching project record, and records the event in the **Deploy** dashboard logs.

---

## Local Development

```bash
cp .env.example .env
# Fill in GEMINI_API_KEY and any 3D engine credentials you have

npm install
npm run dev
```

The Express API server and Vite middleware start together at `http://localhost:3000`.

### Production Build Check

```bash
npm run lint          # TypeScript check
npm run build         # Builds static frontend into dist/
npm run build:server  # Bundles Node backend into dist-server/server.js
npm run build:render  # Full-stack build (VITE_BASE_PATH=/ + server bundle)
```

---

## Deploying to Render (Recommended Full-Stack)

SENGRA AI includes a `render.yaml` Blueprint that hosts both the frontend and backend Express API together as a single Render Web Service with automatic deploys on every push to `main`.

### Option A: Blueprint
1. Push this repository to GitHub.
2. Open [Render Dashboard](https://dashboard.render.com) → **New** → **Blueprint** and select this repository.
3. Add your secrets in Render's **Environment** tab: `GEMINI_API_KEY`, `TRIPO_API_KEY`, `TRIPO_WEBHOOK_SECRET`, `PUBLIC_BACKEND_URL`, `PUBLIC_FRONTEND_URL` (and `HUNYUAN3D_*` / `CUSTOM_3D_*` if used).
4. Health checks run automatically at `/api/health`.

### Option B: Manual Render Web Service
- **Runtime:** Node (22+)
- **Build Command:** `npm ci --include=dev && npm run build:render`
- **Start Command:** `npm start`
- **Health Check Path:** `/api/health`
- **Environment:** `NODE_ENV=production`, `VITE_BASE_PATH=/`, `DATA_DIR=./data`

> **Persistent storage note:** On Render's Free plan, files written to `./data` reset on redeploy or sleep/restart. For permanent storage of uploads, generated `.glb` files, projects, and webhook logs, attach a **Render Disk** mounted at `/var/data` and set `DATA_DIR=/var/data` (commented template included in `render.yaml`).

---

## Deploying Frontend to Vercel

`vercel.json` is preconfigured with SPA rewrites, immutable asset caching, and security headers.

1. Import this GitHub repository in Vercel (auto-deploys on every push).
2. Confirm settings: **Build Command** `npm run build`, **Output Directory** `dist`.
3. Add environment variables in Vercel:
   - `VITE_BASE_PATH` = `/`
   - `VITE_API_BASE_URL` = `https://<your-deployed-backend-url>`
4. Add your Vercel production URL to `ALLOWED_ORIGINS` and `PUBLIC_FRONTEND_URL` on your backend host.

---

## Deploying Frontend to Netlify

`netlify.toml` is preconfigured for Node 22, SPA fallback routing (`/* -> /index.html 200`), and security headers.

1. Import this GitHub repository in Netlify (auto-deploys on every push).
2. Set environment variable `VITE_API_BASE_URL` = `https://<your-deployed-backend-url>` in Netlify Site Settings.
3. Add your Netlify production URL to `ALLOWED_ORIGINS` and `PUBLIC_FRONTEND_URL` on your backend host.

---

## Deploying Frontend to GitHub Pages

1. Push this repository to GitHub with default branch `main`.
2. In GitHub: **Settings → Pages → Build and deployment → Source → GitHub Actions**.
3. *(Optional, to connect your deployed backend)* In **Settings → Secrets and variables → Actions → Variables**, add `VITE_API_BASE_URL` = `https://<your-deployed-backend-url>`.
4. Push any commit to `main` (or run **Actions → Deploy SENGRA AI to GitHub Pages** manually).

> **Custom domain or `username.github.io` user site:** Change `VITE_BASE_PATH` in `.github/workflows/deploy.yml` to `"/"`.

---

## Deploying the Standalone Backend (Docker)

Deploy the included `Dockerfile` to Render, Railway, Fly.io, Google Cloud Run, or any container host:

```bash
docker build -t sengra-ai-backend .
docker run -p 3000:3000 \
  -e GEMINI_API_KEY="your-key" \
  -e TRIPO_API_KEY="your-tripo-key" \
  -e TRIPO_WEBHOOK_SECRET="your-webhook-secret" \
  -e PUBLIC_BACKEND_URL="https://api.example.com" \
  -e PUBLIC_FRONTEND_URL="https://app.example.com" \
  -e ALLOWED_ORIGINS="https://app.example.com" \
  -v sengra-data:/app/data \
  sengra-ai-backend
```

Verify live status at `GET /api/health`, `GET /api/deployment/status`, and inside the app's **Deploy** tab.

---

## Project Structure

```
render.yaml                    # Render full-stack Blueprint
vercel.json                    # Vercel SPA routing & headers
netlify.toml                   # Netlify SPA routing & headers
Dockerfile                     # Production container for standalone backend
.github/workflows/deploy.yml   # GitHub Pages automated CI/CD workflow
server.ts                      # Express API server, webhook receiver & Vite dev integration
server/
  gemini.ts                    # Server-side @google/genai character analysis
  storage.ts                   # Path-confined uploads, models, JSON store & webhook logs
  adapters/
    types.ts                   # ThreeDEngineAdapter interface
    hunyuan3d.ts               # Real Hunyuan3D HTTP API adapter
    tripo.ts                   # Real Tripo3D OpenAPI v2 adapter (image-to-3D & text-to-3D)
    custom.ts                  # Generic REST 3D engine adapter
    registry.ts                # Adapter registry & allowlist-guarded asset fetcher
src/
  shared/types.ts              # Shared TypeScript contracts
  lib/
    api.ts                     # Typed API client with configurable base URL
    characterBuilder.ts        # Articulated rigged 3D character blockout builder
    proceduralTextures.ts      # Procedural PBR CanvasTexture generator
    exporters.ts               # Real GLB, GLTF, OBJ, ASCII FBX & Blender (.py) export
    presets.ts                 # Bundled studio reference turnaround presets
  components/
    Viewport3D.tsx             # Interactive Three.js studio viewport & bottom dock
    StudioView.tsx             # Refinement, inspection, import & export rail
    GeneratorView.tsx          # Image-to-3D & Text-to-3D generator, analysis & tracking
    ProjectsView.tsx           # Persistent project library & downloads
    DeployView.tsx             # Deployment Dashboard, webhook URLs, logs & env reference
```
