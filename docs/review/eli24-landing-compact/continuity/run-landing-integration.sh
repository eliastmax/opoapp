#!/usr/bin/env bash
# Local review only. Never pass the resulting fixture build to a deploy command.
set -euo pipefail
: "${ELI24_CHROMIUM:?Point to a local Chromium executable}"
: "${ELI25_PG_TEST_DEPS:?Point to the disposable PostgreSQL Node dependencies}"
export VITE_SUPABASE_URL=https://127.0.0.1:17943
export VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_isolated_fixture
export VITE_OPONEXUS_COMMERCIAL_COPY_REVIEW=enabled
export VITE_OPONEXUS_GUEST_UI=enabled
export VITE_OPONEXUS_TRIAL_RELEASE=disabled VITE_OPONEXUS_FREE_QUOTA=disabled
export VITE_OPONEXUS_LEGAL_RELEASE=disabled VITE_OPONEXUS_ATOMIC_MANUAL_PRACTICE=disabled
export VITE_OPONEXUS_PERSONALIZATION_REVIEW=disabled
export NITRO_PRESET=netlify ELI24_WITH_REVIEW_OFFER=1
node node_modules/vite/bin/vite.js build
node docs/review/eli24-landing-compact/continuity/guest-transfer-db.mjs --selector-browser
