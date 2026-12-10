# Workplan Studio production setup

This implementation uses Cloudflare Pages Functions and Workers KV. It does not require Supabase, Gemini, Grok, or an AI-provider API key.

## Pro activation configuration

The frontend calls the same-origin /api/pro/verify endpoint. That endpoint compares a SHA-256 digest against the PRO_ACCESS_CODES_SHA256 server-side secret and returns a signed 30-day session token. The /api/pro/session endpoint validates the signature and expiry.

Before enabling Pro on production:

1. In Cloudflare Dashboard, open Workers & Pages, select the Pages project, then Settings > Bindings.
2. Create a Workers KV namespace and add a KV namespace binding named exactly PRO_ACCESS_LIMITS. Redeploy after creating the binding.
3. On a trusted machine, run: node scripts/generate-pro-credentials.mjs
4. Set the full JSON array in private-pro-credentials/hashes.json as the Pages secret PRO_ACCESS_CODES_SHA256.
5. Set the contents of private-pro-credentials/token-secret.txt as the Pages secret PRO_TOKEN_SECRET.
6. Set both secrets in the Production environment (and Preview only if paid-access preview testing is required).
7. Deploy the reviewed branch after configuring bindings and secrets. Verify one valid code, one invalid code, the 15-minute attempt throttle and a valid session refresh.

Current Cloudflare documentation lists 100,000 Workers requests/day on the Free plan and Workers KV free allowances of 100,000 reads/day, 1,000 writes/day and 1 GB storage. The KV throttle is eventually consistent; it is an abuse deterrent, not a globally atomic rate limiter.

## Mandatory access-code rotation

The previous 32 access codes were shipped in public HTML and are exposed in public repository history. Treat all of them as compromised. Do not reuse them. Generate a fresh set, verify paid-customer entitlements and distribute replacement codes privately. Keep codes-to-issue.txt, hashes.json and token-secret.txt outside Git and public hosting. The generator refuses to overwrite existing private files unless --force is passed.

## Security boundary

This backend removes reusable codes from browser source and stops a simple localStorage boolean from counting as a valid session. However, the page still compiles some premium specs, ZIP files and PDFs in the browser. A determined visitor can modify client-side JavaScript in DevTools and bypass presentation gates. This is not DRM or tamper-proof licensing. Strong enforcement requires moving premium document and ZIP generation/data paths behind authenticated server endpoints.

## PDF and requirement analysis

PDF text extraction, table reconstruction, optional OCR and optional semantic similarity run in the visitor's browser. Workplan text is not sent to StitchLab AI or an AI provider by these features. OCR and semantic model assets are downloaded from public CDNs only when those tools are invoked; the workplan itself remains local.

Semantic duplicate candidates are review aids, not automatic merge decisions. EARS criteria are requirement-specific drafts generated from source wording and heuristic classification, not AI-authored specifications. Requirement owners must confirm trigger, outcome, limits and failure behaviour.

## Commercial flow preservation

Pricing tiers, JazzCash/U-Paisa details, both Payoneer destinations, the Web3Forms key, payment form fields and submission endpoint are outside the implementation scope and must remain unchanged. The owner confirmed payment inbox delivery and Payoneer transaction flow work; automated payment testing is not claimed.
