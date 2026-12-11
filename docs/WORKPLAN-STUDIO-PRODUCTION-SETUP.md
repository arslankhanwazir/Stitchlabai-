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

## Payment approval dashboard and automatic code email

The customer payment form writes a pending order to D1 and continues to send the existing Web3Forms notification to the configured owner inbox. Payment is still verified manually in the JazzCash/U-Paisa or Payoneer account. The owner then uses the private dashboard:

- Open **https://stitchlabai.space/payments-admin.html** and sign in using the Production `PAYMENT_ADMIN_SECRET`.
- Review the submitted customer email, plan, payment method and transaction reference against the actual payment account.
- For Pro Studio Pass, select **Approve & email Pro code**. The server creates a fresh one-time code, stores only its hash in `pro_access_codes`, stores an encrypted copy for safe resend, and sends the code through the existing Zoho Mail mailbox using Zoho's HTTPS Mail API.
- If the email provider fails, the order remains approved and the dashboard exposes **Retry code email**. A retry reuses the same encrypted code; it does not create another entitlement. Zoho Mail does not expose a provider-side idempotency key, so an uncertain network timeout can result in the same code email being delivered twice, but the code remains one-time redeemable.
- For Architect + Audit, **Mark payment verified** records the payment approval without issuing a Pro code. Project scheduling and delivery remain a manual service workflow.
- Rejected or approved orders cannot be approved a second time. Every state transition is recorded in `payment_order_events`.

### One-time setup for the payment dashboard

1. Apply `migrations/0002_payment_orders.sql` to the existing `stitchlabai-pro-access` D1 database. This migration has already been applied in Production. Keep the existing `PRO_ACCESS_DB` binding and `PRO_TOKEN_SECRET`.
2. In the Zoho API Console, select **Server-based Applications** (not Self Client) because Zoho Mail documents the server-side Authorization Code flow for web applications with a backend. Register:
   - Client Name: `StitchLab AI`
   - Homepage URL: `https://stitchlabai.space`
   - Authorized Redirect URI: `https://stitchlabai.space/` (add this as an additional authorized URI in the existing client Settings; it is already live and can receive the temporary authorization callback before the dashboard is deployed). Keep the dashboard URI too if it is already registered.
3. From the repository root, run `node scripts/create-zoho-refresh-token.mjs`. Enter the exact Zoho sender mailbox and the Client ID/Client Secret from the Zoho console. The helper detects your Zoho data center from existing public MX records.
4. The helper prints an authorization link. Open it, sign in to Zoho and approve the two minimal scopes: `ZohoMail.accounts.READ` (read the sender mailbox account ID) and `ZohoMail.messages.CREATE` (send customer emails). Zoho redirects to the live StitchLab homepage. Copy the **full redirected URL** from the browser address bar into the helper. It validates the callback and state, exchanges the short-lived authorization code and prints the refresh token. The helper hides credential inputs and does not write tokens to disk.
5. In Cloudflare Pages project `stitchlabai`, open Settings → Variables and Secrets → Production. Add these as **Secrets (Encrypt)**: `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`, and `PAYMENT_ADMIN_SECRET`. Add `PAYMENT_FROM_EMAIL` as a plain-text Production variable using the exact mailbox address, for example `arslan@stitchlabai.space`. No Zoho region variables are needed; the backend detects the region from public MX records.
6. Generate a high-entropy admin password on a trusted computer using:
   `node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"`
   Add its output as the Production secret `PAYMENT_ADMIN_SECRET`. Do not commit it or send it in chat.
7. Merge and deploy only after the PR has passed checks and you approve the production change. Then open `/payments-admin.html`, sign in and confirm the queue loads. Submit one small test order and test approval/email delivery to an address you control before processing real customer payments.
Required Production config for automatic delivery:
- Existing: `PRO_ACCESS_DB`, `PRO_TOKEN_SECRET`
- New secrets: `PAYMENT_ADMIN_SECRET`, `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`
- New text variable: `PAYMENT_FROM_EMAIL`
- Optional paired overrides: `ZOHO_ACCOUNTS_BASE_URL`, `ZOHO_MAIL_API_BASE_URL`

No DNS changes or additional email provider are required. The helper and production backend infer the Zoho data center from the mailbox domain's existing MX records. The backend refreshes Zoho's short-lived access token automatically and finds the matching mailbox account ID before sending.
The admin password is issued as an eight-hour, HttpOnly, Secure, SameSite=Strict cookie scoped to `/api/admin`. The dashboard page itself is public but contains no payment records or admin secret; all data and actions are protected by the API session.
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
## Plan entitlement and source-workplan import

- Free Builder unlocks milestone 1.
- Pro Studio Pass unlocks all detected milestones and its unlimited self-service export features while the subscription is active.
- Architect + Audit unlocks the first four milestones and project ZIP/PDF exports for the one approved project while the service session is active. It does not issue a Pro access code or become an unlimited subscription.
- The Workplan Studio file picker accepts PDF, TXT, Markdown and ZIP. ZIPs are inspected locally in the browser and may contain a Workplan Studio project bundle with project/manifest.json or supported PDF/Markdown/TXT/CSV workplan files. The importer does not upload archive contents to the server and does not perform a source-code security audit on an arbitrary repository ZIP.
- A source-code audit requires read-only repository access or a separately agreed secure, sanitized archive transfer. Do not send credentials or production customer data in ordinary email.
