# StitchLab AI — Website, SEO, GEO and Conversion Audit

**Audit date:** 8 December 2026  
**Repository:** `arslankhanwazir/Stitchlabai-`  
**Production site:** https://stitchlabai.space/  
**Implementation branch:** `feature/seo-geo-conversion-foundation`

## Executive decision

Preserve the existing lightweight static HTML/CSS/JavaScript site and its established visual system. The site's blue/violet gradients, neumorphic surfaces, animated assistant preview, local sample Q&A, project coverflow, project preview dialog and before/after interaction are differentiators. Improve the foundations around them; do not replace the site with a generic framework or a template redesign.

Prioritise, in this order:

1. Trust and conversion: an honest demo, a low-friction sample request, clear consent choices, consistent service scope and reliable enquiry delivery.
2. Technical SEO: one canonical URL per page, matching internal links and sitemap, distinct page metadata, structured data that accurately reflects the business, and preview deployment protection.
3. Search and GEO: crawlable, useful, original explanations of the specific problems solved, with visible evidence and clear author/business context. There is no supported Google shortcut for generative search.
4. Performance and accessibility: keep the existing static stack, optimise the assets actually loaded, retain reduced-motion behaviour, and validate keyboard/mobile flows.

This audit does **not** promise rankings, traffic, indexing, snippets or AI citations.

## Repository and current implementation findings

### Architecture and visual system

- The production site is a static Cloudflare Pages project; no frontend framework or package manager is present in the root.
- The root homepage is a long single-page experience with its CSS and interaction scripts inline. Secondary pages reuse much of that styling.
- Existing responsive image variants (WebP/AVIF) and a lazy video setup are already in place. Keep them.
- The homepage assistant typing sequence is scripted visual storytelling, while the “Try it” sample Q&A is a browser-side demo using fictional sample documents. Label the hero element as a **Workflow preview** so it is not mistaken for a live model-backed answer.
- A 3D carousel runs on larger screens; mobile switches to horizontal snap scrolling. Reduced-motion users receive a static layout. Preserve these fallbacks.
- The asset reference audit searched every current HTML page and JavaScript file. It found no references to `assets/hero-bg.mp4`, `assets/contact-bg.mp4` or `assets/contact-poster.jpg`; these three orphaned files (about 32 MB combined) were removed from this review branch only. The working `assets/carbg-demo.mp4` remains referenced with `preload="none"`.
- The root `touchtrace-app.png` and `assets/touchtrace-app.jpg` were byte-identical Git blobs. The duplicate `assets/touchtrace-app.jpg` was removed from this branch; the referenced root image and responsive AVIF/WebP derivatives remain.
- Smaller unreferenced assets such as `assets/live-demo-widget.png` and `assets/fiverr-gig-banner.png` were left in place because their intended external/future use is not established.
- `assets/stitchlab-agent.js` is not referenced by the current homepage. It contains a third-party webhook URL and local-storage session logic. Keep it inactive until the endpoint's ownership, authentication, abuse controls, privacy behaviour and intended product role have been reviewed.

### Positioning and offer boundaries

- The homepage's primary commercial offer is a private AI knowledge assistant for agencies, answering from approved company documents with source citations.
- The homepage already offers an interactive sample, a request form, booking, portfolio work, pricing and testimonials. Improve these existing paths before creating many new SEO pages.
- The agency-service price tiers are separate from Academy tuition: introductory service build USD 1,500, standard service build USD 2,500 and optional maintenance USD 1,000/month. Hosting and model usage are separately scoped.
- The Academy founding cohort is now integrated into this review branch. Its prices must remain **PKR 35,000 in Pakistan** and **USD 249 internationally**. Do not cross-apply either offer to the other.
- The Brightpath Media assistant is fictional sample content. SYNTELIO is not part of the current homepage offer; its separate Academy case-study copy must continue to describe it as an in-development, synthetic-data, non-clinical demonstrator.

## Academy integration and launch boundary

The Academy landing page is now included in this site-wide review branch. The homepage links to it through a secondary navigation item and a separate programme panel; the agency document-assistant offer remains the primary homepage conversion path.

The Academy page is canonical at `https://stitchlabai.space/academy/`, included in the sitemap, uses the same first-party analytics consent control, and links to the clean privacy and terms URLs. Its schema identifies one real course, one online course instance and two confirmed tuition offers: PKR 35,000 for Pakistan-based participants and USD 249 for international participants. The course instance describes the founding cohort dates and instructor. It does not add fictional courses or claim a Google course-list rich result.

Google's course-list rich-result documentation requires at least three actual courses and ItemList/Carousel markup. This site currently has one course, so it is not eligible for that specific feature. Do not invent additional courses to chase the rich result. The Course markup is retained to describe the actual course semantically.

The Academy privacy notice now lists the application information and admissions purpose. The Terms page clarifies that an application is not enrolment and that a written agreement must set out schedule, payment, cancellation and refund terms before any payment is requested. Actual refund/cancellation terms have not been supplied; deposits must not be accepted until they are finalised and included in the written offer.

The Academy application form uses the existing Web3Forms client-side access key. This is a public form integration identifier, not a server-side secret. Its domain restrictions, notification recipient and delivery behaviour still need verification in the owner's Web3Forms account; no test application has been submitted.

## Confirmed implementation decisions

### Canonical URLs and sitemap

Cloudflare Pages clean URLs remove the `.html` suffix on the public URL. The repository had `.html` canonical links and sitemap entries for secondary pages even though public navigation resolves to clean URLs. This is a direct mismatch between the preferred URL, internal linking and sitemap.

The implementation branch now aligns these paths:

| File in repository | Preferred public URL |
| --- | --- |
| `index.html` | `https://stitchlabai.space/` |
| `pricing.html` | `https://stitchlabai.space/pricing` |
| `faq.html` | `https://stitchlabai.space/faq` |
| `about.html` | `https://stitchlabai.space/about` |
| `vs-customgpt.html` | `https://stitchlabai.space/vs-customgpt` |
| `pages/privacy.html` | `https://stitchlabai.space/pages/privacy` |
| `pages/terms.html` | `https://stitchlabai.space/pages/terms` |

The sitemap is now limited to those preferred clean URLs. `changefreq` and `priority` were removed because Google ignores those values; `lastmod` is retained and must be changed only when the corresponding page content is actually modified.

### Structured data and local SEO

- Homepage structured data now describes a `WebSite`, `Organization` and `Person`, connected with stable `@id` values.
- It identifies Peshawar / Khyber Pakhtunkhwa and remote worldwide work as service context, without publishing a street address that has not been confirmed as a public business location.
- A `ProfessionalService`/LocalBusiness enhancement should be considered only after the business's real-world eligibility and public address are established. Do not use a home address or invent a location.
- Do not add review/rating markup for self-controlled testimonials. Do not add FAQ markup for the purpose of chasing rich results. Keep the FAQs for users.
- The Academy currently has one course. Google requires at least three real courses plus ItemList/Carousel markup for its course-list rich result; do not fabricate additional courses. The integrated page uses one Course and one CourseInstance to describe the actual cohort.

### Privacy, analytics and enquiry conversion

The original privacy policy described analytics tools as loading only after consent where required, but the homepage actually loaded Google Analytics and Clarity unconditionally. This branch removes those unconditional snippets and adds a first-party consent control.

- Analytics scripts are loaded only after an explicit “Accept analytics” choice. Rejection leaves both scripts unloaded.
- A footer “Cookie settings” control lets a visitor reopen the choice; withdrawal sends denied states to Google and Microsoft and reloads the page to stop the previously accepted scripts from remaining active.
- Google advertising consent categories remain denied. The site does not add advertising tags.
- The sample form now separates the required acknowledgement for processing the requested sample from a separate, optional marketing opt-in. The marketing checkbox is not preselected.
- The privacy text is updated to describe the actual behaviour. The owner must verify the provider account settings, actual data retention and contractual terms before treating the notice as legally final.

**Before enabling the Clarity tag in production:** verify that Clarity Consent Mode is enabled in the Clarity project settings. This implementation passes the Consent V2 signal, but project-level settings must also be checked.

### GEO and organic search

Use the same search fundamentals for Google and generative answer engines:

- Make each page useful for one clear intent. Keep the homepage focused on the agency document-assistant offer.
- Add original examples that show what is ingested, how a source is cited, what happens when no evidence exists, how access/permissions are handled, what is included in handover, and which limits apply. Publish only what the actual delivery process supports.
- Make the person, organisation, location, project state and contact route clear in visible content and corresponding structured data.
- Use project pages or deeper case studies only when a project has distinct evidence, permission to publish it and a non-confidential explanation of outcomes.
- Do not mass-generate city pages, keyword-stuffed FAQs, unverified statistics, fake comparison claims or empty “AI” content.
- An `llms.txt` file, artificial content chunking and GEO keyword repetition are not required by Google. Do not spend time on them as a ranking tactic.

### Conversion and trust

- Keep the two-step demo journey: try fictional sample documents first, then request a sample on the user's own materials.
- State clearly that the browser demo uses fictional sample content and does not query a real client knowledge base.
- Do not describe the hero typewriter animation as a live assistant. Its label now says “Workflow preview”.
- Do not remove the existing proof, project carousel, or before/after interaction. Confirm project status labels, client permissions and testimonial authenticity with the owner before publishing stronger claims.
- Sample requests should collect only what is needed to scope the sample. Marketing consent must be optional and separate.

## SEO content architecture decisions

Keep the current core pages and improve their distinct roles:

- **Homepage:** private AI knowledge assistant for agencies; source-cited document answers; sample CTA.
- **Pricing:** service build tiers, maintenance, what's excluded, hosting/model costs, scope agreement.
- **FAQ:** genuine buyer objections—sources, hallucination limits, document formats, access, data handling, ownership, deployment and timeline.
- **Comparison:** fair, dated and verifiable hosted-vs-custom comparison. Recheck competitors' current product and pricing before publishing precise feature/cost comparisons.
- **About:** verifiable founder background, delivery approach, Peshawar base and remote coverage.
- **Privacy / Terms:** clear operational wording, current providers, actual data flows, scope, ownership and limitations.

A separate n8n/AI automation landing page may be worthwhile only if it has its own offer, scope, examples, pricing logic and conversion path. Do not publish a thin page purely to target more keywords.

## Local search and Google Business Profile

The public website can truthfully describe StitchLab AI as based in Peshawar and serving remote clients. Do not invent a street address, fake office, map pin or walk-in hours.

A Google Business Profile should be used only if the business meets Google's in-person contact eligibility (for example, it visits customers or serves customers at a real location during stated hours). If this is effectively an online-only business, focus on organic site content, legitimate profiles and business directories instead. Do not create a fake storefront or rent a virtual address for ranking.

## Performance, accessibility and measurement — remaining QA

No Lighthouse, CrUX or PageSpeed score is asserted by this source-code audit. Run field and lab measurement after the preview deployment.

Targets to evaluate:
- Largest Contentful Paint (LCP): 2.5 seconds or less.
- Interaction to Next Paint (INP): 200 ms or less.
- Cumulative Layout Shift (CLS): 0.1 or less.

Test at mobile and desktop widths:
- primary sample-request completion and email delivery;
- Calendly popup and fallback;
- mobile navigation and carousel scroll;
- project dialog open/close, Escape key and focus restoration;
- before/after slider with keyboard and pointer;
- reduced-motion behaviour;
- images, video poster, font load and layout shift;
- consent accept, reject, remembered choice and withdrawal.

Cloudflare Pages automatically adds `X-Robots-Tag: noindex` to preview deployments, so no custom host-pattern rule is needed in `_headers`. The branch's `_headers` file is limited to general response hardening. The GitHub branch includes a dependency-free metadata/link/JSON-LD/sitemap validator and a GitHub Actions workflow. It does not replace browser QA or end-to-end form delivery testing.

## Public repository exposure review

The repository is now public. The current default-branch files were inspected and several targeted code searches for common private-key/token patterns returned no matches. This is **not** a complete scan of every commit and deleted file in Git history.

Additional owner action:
1. Run GitHub secret scanning / push protection (where available) and Gitleaks against the full Git history, not just current files.
2. Rotate any credential that may ever have been committed. Deleting a value from the current file does not invalidate a leaked credential.
3. Review public workflow logs, deployment artefacts and issue/PR attachments for accidental disclosure.
4. Keep webhook endpoints rate-limited and authenticated where they can trigger costly actions. The legacy `assets/stitchlab-agent.js` endpoint is not wired into the current homepage; review before activating it.
5. Treat public identifiers such as Google verification tokens, Analytics measurement IDs and client-side form-provider access keys as public configuration, not as server-side secrets.

## External references used

- Google AI search guidance (updated December 2026): crawlable pages and unique, helpful, expert-led content; no special `llms.txt`, keyword chunking or GEO shortcut is required: https://developers.google.com/search/docs/fundamentals/ai-optimization-guide
- Google Course structured data eligibility: at least three courses and ItemList/Carousel markup are required for the course-list rich result; one course does not qualify: https://developers.google.com/search/docs/appearance/structured-data/course
- Google Business Profile eligibility: online-only businesses without in-person customer contact are not eligible: https://support.google.com/business/answer/7039811


- Cloudflare Pages clean URL / serving behaviour: https://developers.cloudflare.com/pages/configuration/serving-pages/
- Cloudflare Pages headers and preview noindex patterns: https://developers.cloudflare.com/pages/configuration/headers/
- Google canonical signals: https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls
- Google sitemap guidance (accurate `lastmod`; `priority` and `changefreq` ignored): https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap
- Google's current AI optimisation guidance: https://developers.google.com/search/docs/fundamentals/ai-optimization-guide
- Google site-name structured data: https://developers.google.com/search/docs/appearance/site-names
- Google self-serving review snippets guidance: https://developers.google.com/search/docs/appearance/structured-data/review-snippet
- Google Business Profile eligibility: https://support.google.com/business/answer/3038177
- Google consent mode: https://developers.google.com/tag-platform/security/guides/consent
- Microsoft Clarity Consent V2: https://learn.microsoft.com/en-us/clarity/setup-and-installation/clarity-consent-api-v2

## Boundaries

This branch changes files only. It does not merge a PR, deploy production, create a Google Business Profile, send test form submissions, alter Google Analytics / Clarity account settings, or certify legal compliance. Those require owner-side access or confirmation.
