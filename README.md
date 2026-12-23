# SENGRA AI

**From Image to Reality.**

SENGRA AI is a full-stack AAA 3D character generation and inspection platform combining:

- **AI Vision Analysis** (server-side Gemini Vision via `@google/genai` Interactions API) for face structure, body proportions, hair, layered clothing, PBR roughness/metalness estimates, rigging bone targets, and topology plans.
- **Pluggable Image-to-3D Engine Adapters** for **Hunyuan3D**, **Tripo3D (OpenAPI v2)**, and any compatible custom REST 3D engine (Meshy, Rodin, Trellis, InstantMesh).
- **Interactive Three.js PBR Studio** with studio `RoomEnvironment` reflections, three-point lighting presets, wireframe/normals/clay/UV grid inspection, humanoid skeleton rig overlay, `A-Pose` / `Idle` / `Walk` / `Run` animation preview, and direct local `.glb` / `.gltf` / `.obj` import.
- **Real Multi-Format Export** generating genuine binary `.glb`, JSON `.gltf`, Wavefront `.obj`, ASCII `.fbx` (7.4), and a ready-to-run Blender Python look-dev setup script (`.py`).
- **Project Library & History** backed by persistent storage on the Node.js Express server.

---

## Hosting Architecture (Important)

GitHub Pages **only hosts static frontend files** (HTML, CSS, JavaScript, images). It cannot execute Python or Node.js servers, hold API secrets, or run background 3D generation workers.

Because of this, SENGRA AI cleanly separates deployment into two parts:

1. **Static Frontend → GitHub Pages** (automatically built & deployed by `.github/workflows/deploy.yml`).
   - Runs the Three.js 3D viewport, camera/shading/lighting controls, rig overlay, local 3D model import, and GLB/GLTF/OBJ/FBX/Blender exporters directly in the browser.
2. **Backend API → Node.js Hosting (Docker / Render / Railway / Fly.io / Cloud Run)**
   - Handles image upload validation, Gemini Vision analysis, Tripo3D / Hunyuan3D / Custom API requests, job status polling, and persistent project storage.
   - Keeps all API keys strictly on the server.

---

## Required Environment Variables

Never commit real secrets to GitHub. Configure backend variables in your hosting platform's secret manager (or a local `.env` copied from `.env.example`).

| Variable | Where | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Backend only | Enables real AI character image analysis (`POST /api/analyze`). |
| `HUNYUAN3D_API_URL` | Backend only | Base URL for a self-hosted or cloud Hunyuan3D API (`POST /generate`, `GET /status/:id`). |
| `HUNYUAN3D_API_KEY` | Backend only (optional) | Bearer token sent to your Hunyuan3D worker. |
| `TRIPO_API_KEY` | Backend only | Tripo3D OpenAPI v2 key for image/multiview to PBR `.glb` generation. |
| `TRIPO_API_BASE_URL` | Backend only (optional) | Defaults to `https://api.tripo3d.ai/v2/openapi`. |
| `CUSTOM_3D_API_URL` | Backend only | REST endpoint for compatible external 3D engines (`POST /jobs`, `GET /jobs/:id`). |
| `CUSTOM_3D_API_KEY` | Backend only (optional) | API key sent via `CUSTOM_3D_AUTH_HEADER` (default `Authorization`). |
| `ALLOWED_ORIGINS` | Backend only | Comma-separated frontend origins allowed by CORS (e.g. `https://<username>.github.io`). |
| `DATA_DIR` | Backend only (optional) | Persistent disk volume path for project JSON, uploads, and generated `.glb` files (default `./data`). |
| `VITE_API_BASE_URL` | Frontend build (GitHub Variable) | Public HTTPS URL of your deployed backend when hosting frontend on GitHub Pages. |
| `VITE_BASE_PATH` | Frontend build (auto-set in Actions) | Subpath base for GitHub Pages (`/<repo-name>/`, or `/` for custom domains). |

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
```

---

## Deploying to GitHub Pages (Automated via Actions)

1. Push this repository to GitHub with default branch `main`.
2. In GitHub: **Settings → Pages → Build and deployment → Source → GitHub Actions**.
3. *(Optional, to connect your deployed backend)* In **Settings → Secrets and variables → Actions → Variables**, add:
   - `VITE_API_BASE_URL` = `https://your-backend-service.example.com`
4. Push any commit to `main` (or trigger **Actions → Deploy SENGRA AI to GitHub Pages → Run workflow**).
5. The workflow runs `npm ci`, `npm run lint`, `npm run build` with `VITE_BASE_PATH=/<repo-name>/`, verifies `dist/index.html`, and deploys to GitHub Pages.

> **Custom domain or `username.github.io` user site:** Change `VITE_BASE_PATH` in `.github/workflows/deploy.yml` to `"/"`.

---

## Deploying the Standalone Backend (Docker)

Deploy the included `Dockerfile` to Render, Railway, Fly.io, Google Cloud Run, or any container host:

```bash
docker build -t sengra-ai-backend .
docker run -p 3000:3000 \
  -e GEMINI_API_KEY="your-key" \
  -e TRIPO_API_KEY="your-tripo-key" \
  -e ALLOWED_ORIGINS="https://your-username.github.io" \
  -v sengra-data:/app/data \
  sengra-ai-backend
```

Verify connectivity at `GET /api/health` and inspect engine readiness at `GET /api/engines` (or inside the app's **Deploy** tab).

---

## Project Structure

```
.github/workflows/deploy.yml   # GitHub Pages automated CI/CD workflow
server.ts                      # Express API server & Vite dev integration
server/
  gemini.ts                    # Server-side @google/genai character analysis
  storage.ts                   # Path-confined uploads, models & JSON store
  adapters/
    types.ts                   # ThreeDEngineAdapter interface
    hunyuan3d.ts               # Real Hunyuan3D HTTP API adapter
    tripo.ts                   # Real Tripo3D OpenAPI v2 adapter
    custom.ts                  # Generic REST 3D engine adapter
    registry.ts                # Adapter registry & SSRF-guarded asset fetcher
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
    GeneratorView.tsx          # Multi-image uploader, AI analysis & job tracking
    ProjectsView.tsx           # Persistent project library & downloads
    DeployView.tsx             # Live backend diagnostics & deployment guide
```
