param([switch]$VerifyOnly,[switch]$BuildOnly)
$ErrorActionPreference='Stop'
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../../../..')).Path
Set-Location -LiteralPath $repo
$py=Get-ChildItem -LiteralPath "$HOME\AppData\Local\Programs\Python" -Filter python.exe -File -Recurse | Where-Object FullName -NotMatch 'Scripts|venv' | Select-Object -First 1
if(!$py){throw 'Python no disponible'}
$env:PATH=$py.DirectoryName+';C:\Program Files\Git\usr\bin;'+$env:PATH
$env:PYTHONPATH=Join-Path $repo '.review-python'
$env:ELI25_PG_TEST_DEPS=Join-Path $repo '.review-node'
$env:ELI24_CHROMIUM='C:\Program Files\Google\Chrome\Application\chrome.exe'
$env:ELI24_FULLLOCAL='1'
$env:ELI24_WINDOWS_DOCKER='1'
$env:ELI24_REVIEW_INTERACTIVE=if($VerifyOnly){'0'}else{'1'}
$env:NITRO_PRESET='netlify'
$env:VITE_SUPABASE_URL='https://kimswvynzehmilqydcgz.supabase.co'
$env:VITE_SUPABASE_PUBLISHABLE_KEY='sb_publishable_isolated_fixture'
$env:VITE_OPONEXUS_COMMERCIAL_COPY_REVIEW='enabled'
$env:VITE_OPONEXUS_GUEST_UI='enabled'
$env:VITE_OPONEXUS_PERSONALIZATION_REVIEW='enabled'
$env:VITE_OPONEXUS_TRIAL_RELEASE='enabled'
$env:VITE_OPONEXUS_LEGAL_RELEASE='disabled'
$env:VITE_OPONEXUS_FREE_QUOTA='disabled'
$env:VITE_OPONEXUS_ATOMIC_MANUAL_PRACTICE='disabled'
$env:PYTHONUTF8='1'
if($BuildOnly){ node node_modules/vite/bin/vite.js build; exit $LASTEXITCODE }
if(!(Test-Path -LiteralPath (Join-Path $repo '.netlify/functions-internal/server/server.mjs'))){ throw 'Compila primero con -BuildOnly.' }
node docs/review/eli24-landing-compact/continuity/guest-transfer-db.mjs
exit $LASTEXITCODE
