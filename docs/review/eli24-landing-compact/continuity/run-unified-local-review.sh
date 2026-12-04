#!/usr/bin/env bash
# Local review only. The build references an origin for client feature checks, but the
# browser intercepts it and sends requests exclusively to loopback with fictitious keys.
set -euo pipefail
: "${ELI24_CHROMIUM:?Point to a local Chromium executable}"
: "${ELI25_PG_TEST_DEPS:?Point to disposable PostgreSQL Node dependencies}"
export ELI24_FULLLOCAL=1 NITRO_PRESET=netlify
export VITE_SUPABASE_URL=https://kimswvynzehmilqydcgz.supabase.co
export VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_isolated_fixture
export VITE_OPONEXUS_COMMERCIAL_COPY_REVIEW=enabled VITE_OPONEXUS_GUEST_UI=enabled
export VITE_OPONEXUS_PERSONALIZATION_REVIEW=enabled VITE_OPONEXUS_TRIAL_RELEASE=enabled
export VITE_OPONEXUS_LEGAL_RELEASE=disabled VITE_OPONEXUS_FREE_QUOTA=disabled
export VITE_OPONEXUS_ATOMIC_MANUAL_PRACTICE=disabled
node node_modules/vite/bin/vite.js build
node docs/review/eli24-landing-compact/continuity/guest-transfer-db.mjs
