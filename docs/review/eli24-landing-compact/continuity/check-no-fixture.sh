#!/usr/bin/env bash
# Run from the repository root against a local, release-shaped Netlify build.
set -euo pipefail
roots=(dist .netlify/functions-internal/server)
for dir in "${roots[@]}"; do
  test -d "$dir"
done
test -f dist/index.html || test -d dist/assets
test -f .netlify/functions-internal/server/server.mjs
for marker in '__fixture_confirm' 'fixture_response_lost' 'guest-browser-test@example.invalid' \
              'sb_secret_review_fixture_only' 'Enunciado ficticio' 'fixture-schema.sql' 'check-account-isolation'; do
  if rg --no-ignore --hidden -l -F -- "$marker" "${roots[@]}"; then
    echo "Unexpected review marker: $marker" >&2
    exit 1
  else
    result=$?
    test "$result" -eq 1
  fi
done
env -u OPONEXUS_GUEST_EVAL -u OPONEXUS_GUEST_ORIGIN -u OPONEXUS_GUEST_SUPABASE_KEY \
  -u OPONEXUS_GUEST_IDENTITY_KEY node --input-type=module <<'JS'
import assert from "node:assert/strict";
let requests=0;
globalThis.fetch=async()=>{requests++;throw new Error("No outbound calls in isolated build check")};
const {default:serve}=await import("./.netlify/functions-internal/server/server.mjs");
const handle=(path,options)=>serve(new Request("https://127.0.0.1:17943"+path,options));
assert.equal((await handle("/")).status,200);
const guest=await handle("/api/guest-assessment");
assert.equal(guest.status,503);
assert.equal((await guest.json()).available,false);
const testPath=await handle("/__fixture_confirm",{method:"POST"});
assert.ok([404,405].includes(testPath.status));
assert.equal(requests,0);
console.log("PASS: compilation starts; review data, adapters and simulated confirmation absent; no outbound calls.");
process.exit(0);
JS
