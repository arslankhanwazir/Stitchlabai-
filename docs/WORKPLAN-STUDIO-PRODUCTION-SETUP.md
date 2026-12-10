# Workplan Studio production setup

Workplan Studio uses Cloudflare Pages Functions and Cloudflare D1. It does not require Supabase, Gemini, Grok or an external AI inference API. The existing website stays static apart from the small /api/pro/* endpoints.

## Pro activation setup (free Cloudflare plan)

1. In Cloudflare Dashboard, open **Workers & Pages → D1 SQL Database** and create a database named \`stitchlabai-pro-access\`.
2. Open the database Console and execute \`migrations/0001_pro_access.sql\`.
3. Open **Workers & Pages → Pages → stitchlabai → Settings → Bindings**. Add a D1 database binding named exactly \`PRO_ACCESS_DB\` and select \`stitchlabai-pro-access\`. Save and redeploy.
4. On a trusted machine, run \`node scripts/generate-pro-credentials.mjs\`. This creates a Git-ignored \`private-pro-credentials/\` directory.
5. Execute the generated \`private-pro-credentials/seed.sql\` in the D1 database Console. It contains only SHA-256 hashes, not plaintext access codes.
6. Add the contents of \`private-pro-credentials/token-secret.txt\` as the Cloudflare Pages **Production secret** named \`PRO_TOKEN_SECRET\`.
7. Redeploy the branch after binding and secret configuration. Verify one valid activation, a second attempt with the same code (must fail), an invalid code, session refresh, expiry and revocation.

Cloudflare's current D1 Free allowance includes 5 million rows read per day, 100,000 rows written per day, 5 GB total storage and up to 10 databases. The verifier uses one conditional atomic database update to redeem a code, avoiding the read-then-write race. It also uses a D1-backed per-client attempt counter. See Cloudflare's [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) and [atomic update guidance](https://developers.cloudflare.com/d1/best-practices/query-d1/).

## Access-code lifecycle

- The generator creates 32 random 128-bit access codes by default.
- Codes are redeemable once and expire if not activated within 90 days.
- Successful redemption creates a 30-day Pro entitlement and a signed HttpOnly session cookie.
- The session endpoint checks the D1 entitlement on every refresh. Revoking a customer is done by setting their \`revoked_at\` value in \`pro_access_codes\`; expiry is enforced against the database record.
- When a paid month is renewed, generate a fresh code batch or an individual replacement code and insert its hash into D1. Do not reuse an already redeemed code.
- The old 32 codes were exposed in public HTML/Git history and must be treated as compromised. Generate and privately distribute replacement codes to verified paid customers.

Keep \`codes-to-issue.txt\`, \`seed.sql\` and \`token-secret.txt\` outside Git and public hosting. The script refuses to overwrite private output unless \`--force\` is passed.

## Security boundary

This backend removes reusable access codes from browser source and prevents a localStorage flag from granting Pro. It supports one-time code redemption, 30-day entitlements and database-backed revocation.

However, the premium spec, PDF and ZIP outputs are still generated in the visitor's browser. A determined user can modify client-side JavaScript in DevTools and bypass presentation gates or reconstruct the generated formats. This implementation is not DRM or tamper-proof licensing. Strong enforcement of premium deliverables requires moving premium compilation/export behind authenticated server endpoints. The Pro activation mechanism itself is server-verified.

## PDF and requirement analysis

PDF text extraction, table reconstruction, OCR and semantic similarity run in the visitor's browser. The workplan itself is not sent to StitchLab AI or an AI provider. OCR/semantic code and model assets are downloaded on demand. Semantic matches are review candidates, not automatic merges. EARS criteria are requirement-specific drafts derived from provided text and heuristic classification; owners must confirm measurable outcomes, boundaries and failure behaviour.

## Commercial flow preservation

The Free Builder, Pro Studio Pass and Architect + Audit prices, JazzCash/U-Paisa details, both Payoneer destinations, Web3Forms key, payment form and submission endpoint remain unchanged. The owner confirmed that payment inbox delivery and Payoneer transactions work; no payment integration changes were made.
