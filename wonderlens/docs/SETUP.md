# WonderLens — Full Setup Guide

## Prerequisites
- Node.js 18+
- Unity 2022.3 LTS (ARFoundation 5.x)
- Supabase account → [supabase.com](https://supabase.com)
- Cloudinary account → [cloudinary.com](https://cloudinary.com) (free tier works)
- Gemini API key → [aistudio.google.com](https://aistudio.google.com/app/apikey)
- Groq API key → [console.groq.com](https://console.groq.com/keys) (free, no credit card)

---

## 1. Supabase Project Setup

### Create Project
1. Go to [app.supabase.com](https://app.supabase.com)
2. New project → name: `wonderlens-prod`
3. Region: closest to your users
4. Save your **database password**

### Apply Migrations
Open **Supabase Dashboard → SQL Editor** and run in order:
```sql
-- 1. Core schema
-- Paste & run: backend/supabase/migrations/001_initial_schema.sql

-- 2. RLS policies
-- Paste & run: backend/supabase/migrations/002_rls_policies.sql

-- 3. Stored procedures & RPCs
-- Paste & run: backend/supabase/migrations/003_stored_procedures.sql

-- 4. Cloudinary media columns (NEW)
-- Paste & run: backend/supabase/migrations/004_cloudinary_media.sql
```

### Configure OAuth
1. Dashboard → Authentication → Providers → Google → Enable
2. Add Client ID + Secret from [Google Cloud Console](https://console.cloud.google.com)
3. Add redirect URL: `https://your-project.supabase.co/auth/v1/callback`
4. For admin dashboard: add `http://localhost:3000/auth/callback` and `https://admin.wonderlens.app/auth/callback`

### Create Admin User
```sql
-- Run in Supabase SQL Editor after your first user signs up:
UPDATE public.users SET role = 'admin' WHERE email = 'your@email.com';
```

### Get Your Keys
Dashboard → Settings → API:
- **Project URL** → `SUPABASE_URL`
- **anon public** → `SUPABASE_ANON_KEY`
- **service_role** → `SUPABASE_SERVICE_ROLE_KEY` (keep secret!)
- **JWT Secret** → Dashboard → Settings → API → JWT Settings → `SUPABASE_JWT_SECRET`

---

## 2. Cloudinary Setup (Media Storage & CDN)

Cloudinary handles **all media delivery**: 3D models, thumbnails, narrations, panoramas, offline packs.

### Create Account
1. Sign up at [cloudinary.com](https://cloudinary.com) (free tier: 25GB storage, 25GB bandwidth/month)
2. From your **Cloudinary Console** dashboard, copy:
   - **Cloud Name** → `CLOUDINARY_CLOUD_NAME`
   - **API Key** → `CLOUDINARY_API_KEY`
   - **API Secret** → `CLOUDINARY_API_SECRET`

### Configure Upload Settings
1. In Cloudinary Console → **Settings → Upload**
2. Create an **Upload Preset** named `wonderlens_uploads`
   - Signing mode: **Signed** (for security)
   - Allowed formats: `jpg,jpeg,png,webp,mp3,wav,glb,gltf,zip`
   - Max file size: 250MB
3. Add to `.env`: `CLOUDINARY_UPLOAD_PRESET=wonderlens_uploads`

### Folder Structure Created Automatically
```
wonderlens/
  models/          ← GLB/GLTF 3D files (raw resource type)
  thumbnails/      ← Monument preview images (image resource type)
  narrations/      ← Audio files, MP3/WAV (video resource type in Cloudinary)
  panoramas/       ← 360° panorama images (image resource type)
  offline-packs/   ← Zipped offline bundles (raw resource type)
  ai-images/       ← AI-generated artwork (image resource type)
```

> **Note:** Cloudinary uses "video" resource type for audio files — this is expected behavior.

### Asset Delivery Summary
| Asset Type | Resource Type | Access | URL Expiry |
|-----------|---------------|--------|------------|
| Thumbnails | image | Public CDN URL | Never |
| Panoramas | image | Public CDN URL | Never |
| AI Images | image | Public CDN URL | Never |
| Narrations (audio) | video | Signed URL | 1 hour |
| 3D Models (GLB) | raw | Signed URL | 2 hours |
| Offline Packs (zip) | raw | Signed URL | 24 hours |

---

## 3. AI Setup (Gemini + Groq Fallback)

WonderLens uses **Gemini as primary** and **Groq as automatic fallback**.

### Gemini API
1. Go to [Google AI Studio](https://aistudio.google.com/app/apikey)
2. Create API Key
3. Add to `.env`: `GEMINI_API_KEY=your-key`

Used for:
- Monument image detection (Vision API)
- Chatbot responses
- Quiz generation
- Narration script writing

### Groq API (Free Fallback)
1. Sign up at [console.groq.com](https://console.groq.com)
2. Create API Key (free, no credit card required)
3. Add to `.env`: `GROQ_API_KEY=your-key`

Groq automatically activates when Gemini:
- Hits rate limits (429)
- Returns server errors (5xx)
- Times out
- Quota is exhausted

Models used (Groq free tier):
- **Fast responses**: `llama3-8b-8192`
- **Quality responses** (quiz/narration): `llama-3.3-70b-versatile`

> **Note:** Groq does NOT support image input — monument *detection* (vision) requires Gemini.
> All text-based AI features (chat, quiz, narration) fall back to Groq seamlessly.

---

## 4. Backend API Setup

```bash
cd wonderlens/backend
cp .env.example .env
# Fill in: SUPABASE_*, CLOUDINARY_*, GEMINI_API_KEY, GROQ_API_KEY

npm install
npm run dev
# → http://localhost:8080
```

### Verify AI Providers Are Running
```bash
curl http://localhost:8080/api/v1/admin/health/ai \
  -H "Authorization: Bearer YOUR_ADMIN_JWT"
# Should return: { "gemini": true, "groq": true, "activeProvider": "gemini" }
```

### Deploy to Cloud Run
```bash
gcloud run deploy wonderlens-api \
  --source . \
  --platform managed \
  --region us-central1 \
  --allow-unauthenticated \
  --set-env-vars "NODE_ENV=production,SUPABASE_URL=...,SUPABASE_SERVICE_ROLE_KEY=...,GEMINI_API_KEY=...,GROQ_API_KEY=...,CLOUDINARY_CLOUD_NAME=...,CLOUDINARY_API_KEY=...,CLOUDINARY_API_SECRET=..."
```

---

## 5. Admin Dashboard Setup

```bash
cd wonderlens/admin
cp .env.example .env.local
# Fill in NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY

npm install
npm run dev
# → http://localhost:3000
```

### Deploy to Vercel
```bash
vercel --prod
# Add env vars in Vercel Dashboard:
# NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY
```

---

## 6. Unity Mobile Setup

### App Config
Edit `Assets/Config/AppConfig.asset` or set in AppManager Inspector:
- **Supabase URL**: `https://your-project.supabase.co`
- **Supabase Anon Key**: your anon key
- **API Base URL**: `https://your-api.run.app/api/v1`

### Required Unity Packages
- ARFoundation 5.x
- ARCore XR Plugin (Android)
- ARKit XR Plugin (iOS)
- GLTFast (KhronosGroup) — loads GLB from Cloudinary signed URLs
- SQLite-net-pcl (offline cache with Cloudinary URL storage)
- NativeGallery (gallery picker)
- WebSocketSharp (Realtime)

### Cloudinary Asset Loading Flow (Unity)
```
1. Monument detected → API returns Cloudinary signed URLs
2. OfflineSyncService checks SQLite for local copy
3. If local copy exists (same version) → load from file://
4. If not → download from Cloudinary CDN → cache locally
5. URLs refresh every 24h when online
```

### Deep Link Setup (for Google OAuth)
```xml
<!-- AndroidManifest.xml -->
<intent-filter>
  <action android:name="android.intent.action.VIEW" />
  <category android:name="android.intent.category.DEFAULT" />
  <category android:name="android.intent.category.BROWSABLE" />
  <data android:scheme="wonderlens" android:host="auth" />
</intent-filter>
```

---

## 7. Supabase Edge Functions Setup
```bash
npm install -g supabase

supabase login
supabase link --project-ref rezrtttwofykpakabaao

# Deploy functions
supabase functions deploy detect-monument
supabase functions deploy rebuild-leaderboard

# Set secrets
supabase secrets set GEMINI_API_KEY=your-key
supabase secrets set GROQ_API_KEY=your-key
supabase secrets set CLOUDINARY_CLOUD_NAME=your-cloud
supabase secrets set CLOUDINARY_API_KEY=your-key
supabase secrets set CLOUDINARY_API_SECRET=your-secret
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=your-key

# Schedule leaderboard rebuild
# Dashboard → Edge Functions → Schedules → "0 0 * * *" → rebuild-leaderboard
```

---

## 8. Environment Variable Reference

### Backend (`backend/.env`)
| Variable | Description |
|----------|-------------|
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_ANON_KEY` | Public anon key |
| `SUPABASE_SERVICE_ROLE_KEY` | Secret service role (server only!) |
| `SUPABASE_JWT_SECRET` | JWT signing secret |
| `CLOUDINARY_CLOUD_NAME` | Your Cloudinary cloud name |
| `CLOUDINARY_API_KEY` | Cloudinary API key |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret (server only!) |
| `GEMINI_API_KEY` | Gemini Vision + Pro API (primary AI) |
| `GROQ_API_KEY` | Groq free-tier API (fallback AI) |
| `GOOGLE_MAPS_API_KEY` | Maps SDK for map exploration |
| `GOOGLE_TTS_API_KEY` | Text-to-Speech for narration audio |

### Admin (`admin/.env.local`)
| Variable | Description |
|----------|-------------|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public anon key |
| `NEXT_PUBLIC_API_BASE_URL` | Backend API URL |

---

## 9. Seed Initial Monument Data

```javascript
// Run: node scripts/seedMonuments.js
const { createClient } = require('@supabase/supabase-js');
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

const monuments = [
  {
    name: 'Taj Mahal', country: 'India', city: 'Agra',
    latitude: 27.1751, longitude: 78.0421,
    year_built: 1653, historical_period: 'Mughal Empire',
    architect: 'Ustad Ahmad Lahauri',
    status: 'active', xp_reward: 50,
    fun_facts: ['Built over 22 years', 'Employs 20,000 artisans'],
    description: 'An ivory-white marble mausoleum...',
    architectural_style: 'Mughal Architecture',
  },
];

await supabase.from('monuments').insert(monuments);

// Then upload assets via admin panel:
// POST /api/v1/admin/monuments/:id/asset (assetType: "thumbnail", "model_3d", etc.)
// Files are uploaded directly to Cloudinary from the server
```

---

## 10. Architecture Overview

```
Mobile App (Unity)
   │  JWT (Supabase Auth)     REST API calls
   ├─────────────────────────────────────────→ Backend (Node.js/Express)
   │                                                    │
   │                                         ┌──────────┼──────────────┐
   │                                         │          │              │
   │                                    Supabase   Cloudinary       Gemini
   │  WebSocket (Realtime)              PostgreSQL    CDN           Vision
   ├─────────────────────────────────→  Auth       3D Models      +Groq text
   │                                    Realtime   Narrations     fallback
   │
   │  GLB Models via signed URL
   ├─────────────────────────────────────────→ Cloudinary CDN
   │  Audio narrations via signed URL               ↑ signed URLs
   │  Panoramas via CDN URL                    generated server-side
   │
   │  SQLite local cache
   └──── (offline-first: local assets > Cloudinary > stale cache)

Admin Dashboard (Next.js)
   │  @supabase/ssr           Direct queries
   └─────────────────────────────────────────→ Supabase PostgreSQL
   │  File uploads
   └─────────────────────────────────────────→ Backend API → Cloudinary
```
