# Workplan Studio production setup

Workplan Studio uses Cloudflare Pages Functions and Cloudflare D1. It does not require Supabase, Gemini, Grok or an external AI inference API. The main site remains static; only the two Pro API routes invoke Pages Functions.

## Pro activation setup

1. In Cloudflare Dashboard, open Workers & Pages, then D1 SQL Database. Create a database named **stitchlabai-pro-access**.
2. Execute the contents of migrations/0001_pro_access.sql in that D1 database.
3. Open Workers & Pages, select the Pages project stitchlabai, then Settings → Bindings. Add a D1 binding named **PRO_ACCESS_DB** and select the new database. Configure this for Production, then redeploy.
4. On a trusted machine, run **node scripts/generate-pro-credentials.mjs** from the repository root. It creates a Git-ignored private-pro-credentials directory.
5. Execute private-pro-credentials/seed.sql in D1. It contains record IDs and SHA-256 hashes, never plaintext access codes.
6. Add the contents of private-pro-credentials/token-secret.txt as the Cloudflare Pages Production secret named **PRO_TOKEN_SECRET**.
7. Redeploy and verify a first redemption, a second attempt with the same code (must fail), an invalid code, session refresh, expiry and revocation.

Do not put the Production token secret or Production D1 binding into an untrusted Preview environment. Preview Pro access should remain fail-closed unless a separate Preview D1 database and Preview-only secret are configured.

Cloudflare documents Pages D1 bindings and the requirement to redeploy after adding a binding in its official [Bindings guide](https://developers.cloudflare.com/pages/functions/bindings/).

## Access-code lifecycle and customer support

- The generator creates 32 random 128-bit Pro codes by default. Codes expire if not activated within 90 days.
- Each successful one-time redemption creates a 30-day Pro entitlement and a signed HttpOnly, Secure, SameSite cookie.
- D1 stores only code hashes. The private customer-register.csv maps each plaintext code to its D1 record ID for support and revocation.
- To revoke a customer, find their code_id in the private register and run this statement in D1, replacing the placeholder with that ID:

  UPDATE pro_access_codes SET revoked_at = unixepoch() WHERE id = 'CUSTOMER_CODE_ID';

- To issue an additional code for a renewal without rotating the live signing secret, run the generator from a fresh temporary working directory, apply that run's seed.sql to the existing D1 database and privately send the new code. Keep the already-configured Production PRO_TOKEN_SECRET unchanged.
- Do not use the generator's --force option for routine renewals. It archives the previous private customer register, adds an SQL statement to revoke every existing D1 Pro entitlement, creates a replacement code batch and creates a new signing secret. Applying that seed revokes previous entitlements; changing the Production secret invalidates existing sessions.
- The original 32 codes were exposed in public HTML/Git history and must be treated as compromised. Do not reuse them. Privately issue replacement codes only to verified paid customers.

Keep codes-to-issue.txt, customer-register.csv, seed.sql and token-secret.txt outside Git and public hosting. The generator creates them in the Git-ignored private directory, with restrictive local file permissions. It refuses to overwrite existing output unless --force is explicitly supplied.

## Security boundary

The new backend removes reusable codes from browser source and prevents a localStorage flag from granting Pro. It supports one-time redemption, 30-day entitlements, attempt throttling and database-backed revocation.

The premium specifications, PDFs and ZIP bundles are still assembled in the visitor's browser. A determined user can modify client-side JavaScript and bypass presentation gates or reconstruct generated formats. This is not DRM or tamper-proof licensing. Full enforcement of premium deliverables requires moving premium compilation/export behind authenticated server endpoints.

## PDF and requirement analysis

PDF text extraction, table reconstruction, OCR and semantic similarity run in the visitor's browser. Workplan content is not sent to StitchLab AI or an AI inference API. OCR and semantic libraries/model assets download on demand. Similarity matches are review candidates, not automatic merges. EARS criteria are requirement-specific drafts derived from supplied text and heuristic classification; owners must confirm measurable outcomes, boundaries and failure behaviour.

## Commercial flow preservation

The Free Builder, Pro Studio Pass and Architect + Audit pricing, JazzCash/U-Paisa details, both Payoneer destinations, Web3Forms key, payment form and submission endpoint remain unchanged. The site owner confirmed payment inbox delivery and Payoneer transactions work; no payment integration changes were made.