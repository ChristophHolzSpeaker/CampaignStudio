## Runtime v10: YouTube playback on demand

Visitors can start a YouTube video using its play button without granting Marketing consent. Until they click, the runtime keeps the authored still and makes no YouTube player request. Playback connects the browser to YouTube; privacy-enhanced mode is not a promise that no data is sent. This action never changes Google Consent Mode or the stored category choices. Campaign Studio only emits its confirmed-play event when Marketing is granted. Existing v9 and earlier pages remain pinned until republished.

## Runtime v9: early consent and asynchronous form attribution

Runtime v9 keeps an explicit consent choice made while campaign settings load and applies it once the policy arrives. Consent remains denied until then; if settings cannot be loaded, visitors are asked to reload. Existing v8 pages stay pinned.

Runtime v8 introduced asynchronous form attribution, which v9 retains. After a successful lead submission, the runtime can link the exact form event to a delayed same-browser visit using a short-lived, page-bound receipt; it never waits for that link before submitting the form. Attribution is best effort, requires the current measurement or Marketing permission and browser ownership, and can fail if the browser closes or cookies or requests are blocked. Google click IDs still require Marketing consent. The v6/v7 consent decisions, v7 banner, GTM bridge and browser `form_submit` conversion remain unchanged. Existing versions stay pinned until republished. Do not add a server-side conversion for the form submission.

For a v8, v9 or v10 form submission, the server retains an explicit browser-reported Marketing choice, policy version and expiry until the choice expires. `GET /api/public/v1/lead-journeys/{id}/tracking` exposes `consentAtLatestSubmission` to authorized lead readers while evidence is current. `consentEvidenceStatus` is `recorded`, `unknown`, or `unavailable`; a null snapshot is not denial. The scheduled conversion processor deletes expired records in bounded batches; physical cleanup depends on scheduler availability. This snapshot is diagnostic, not legal proof or a grant for offline delivery, and it cannot establish whether an ad click ID was present. It does not capture a GCLID without Marketing consent or infer historic choices. Apply `supabase/migrations/051_form_consent_evidence.sql` before application deployment and confirm the privacy notice and retention settings with the owner/DPO.

## Runtime v7: floating consent banner

Runtime v7 introduced a floating, centered banner that retains the v6 consent choices, policy and Google bridge; the existing v6 GTM consent template continues to work. Previously finalized pages stay pinned to their runtime. Deploy the application, preview the new version, then republish each page to adopt v7. Validate the live HTTPS page with Tag Assistant and network inspection before broad rollout. Existing valid choices remain in effect.

## Runtime v6: consent, events, Google Tag Manager, and CRM conversions

Runtime v6 adds a platform-managed Consent Mode v2 banner. v1–v5 remain pinned and retain their behavior. Upload/finalize a new version, preview, then publish to adopt the current runtime. Existing live pages must be republished; deployment alone does not upgrade them. Do not add authored JavaScript, GTM snippets, iframe code, credentials, Google labels, or platform IDs to artifact HTML. Preview emits no measurement, loads no GTM, and submits no leads.

### Authoring attributes

```html
<section data-cs-section="booklet" data-cs-track-view="booklet_visible">
	<a href="#intake" data-cs-track="download_booklet" data-cs-event="booklet_interest"
		>Get the booklet</a
	>
</section>
<form data-cs-form="lead-intake" data-cs-form-key="booklet_request" data-cs-section="booklet">
	<!-- Use the documented lead-intake fields. Never put their values in tracking attributes. -->
</form>
```

- `data-cs-track`: stable action identifier on an interactive element. New sections/actions need no runtime or GTM changes.
- `data-cs-event`: optional custom click event name. This describes a click, not proof of a completed download, payment, or booking.
- `data-cs-section`: stable section identifier, inherited by descendants.
- `data-cs-track-view`: records `section_view` once when at least 25% of the element is visible. Put it on a compact heading/card for very tall sections.
- `data-cs-track-ignore`: suppresses generic click/input tracking in a subtree. Do not attach legacy CTA markers there if you also want to suppress legacy CS tracking.
- Event names: lowercase letter followed by lowercase letters, digits or underscores; max 40 characters. Action/section IDs: start with lowercase letter; then letters, digits, underscore or hyphen; max 64 characters. Keep IDs stable across edits. Never encode email, form text, IP addresses or other personal data in these identifiers.

Automatic events: `page_view`, `button_click`, `navigation_click`, `video_play`, `audio_play`, `booking_confirmed`, `form_start`, `form_input`, `form_submit`, `scroll_depth`, `active_time`, `section_view`, `page_exit`. Native links/buttons are detected even without attributes. Without a declared identifier, action can be absent; the runtime never scrapes visible text or URL queries for analytics. Custom attributes extend supported interactions; they do not introduce arbitrary new executable widget behavior.

YouTube `video_play` means the player confirmed PLAYING, once per widget per page load, never on load/pause/resume. Its default action is `video-<YouTubeId>`. Use the native inline YouTube widget. Do not wrap it in another tracked click target. Lead-intake `form_submit` fires only after the server accepts the submission. `form_input` is once per field per page load and contains no field value. The same-origin booking widget forwards button/link/form interactions and emits `booking_confirmed` only after its server submission succeeds. The parent checks both message origin and the specific widget iframe. Native HTML video/audio emit one confirmed play per element. Payment confirmation belongs to a confirmed CRM outcome, not a payment-link click. Avoid mapping the same booking both in the browser and via CRM to prevent double counting.

Scroll events fire once at 25/50/75/90/100%, using action `percent_25`, etc. Active time counts only while the document is visible, at 10/30/60/120 seconds, with action `seconds_10`, etc. `cs_metric` carries the milestone. `page_exit` carries visible time in milliseconds and is best-effort. Browser crashes/blocked scripts can lose exit signals; derive bounce from absence of engagement, not an authoritative "bounce conversion". These runtime page views are per document; legacy CS visits remain deduplicated for 30 minutes.

### One-time Google container setup and per-campaign registration

Register the owner-approved container `GTM-MCDDK28B` separately for every campaign through the campaign tracking API below. There is no global default or inheritance: missing configuration defaults to `gtmContainerId: null` and loads no GTM. All artifact versions in a campaign share these settings. Creating or republishing an artifact does not configure them. Read first, preserve all mappings, and save the container ID; Google Ads OAuth is not needed for this API operation. Do not overwrite a different container or deliberately disabled tracking without confirming intent.

Configure the container once, including the existing Google tag and Conversion Linker. Campaign Studio loads the configured container itself on published v5 artifacts and, subject to the owner consent mode, on v6. The platform CSP permits Google tag destinations; authored scripts remain prohibited. Test the actual container for additional vendor domains before deployment.

1. Create one Custom Event trigger matching exactly `cs_event`.
2. Create Data Layer Variables for `cs_event_name`, `cs_event_id`, `cs_campaign_id`, `cs_page_id`, `cs_action`, `cs_section`, `cs_metric`, `cs_ads_conversion_id`, `cs_ads_conversion_label`, `cs_value`, `cs_currency`.
3. Create one GA4 Event tag: Event Name = `{{cs_event_name}}`; map campaign/page/action/section/metric parameters to the corresponding variables. Trigger on `cs_event`. Register needed custom dimensions in GA4 for reporting. Avoid enabling overlapping automatic GA4 form/scroll/video events that would duplicate these measurements.
4. Create one Google Ads Conversion Tracking tag: Conversion ID = `{{cs_ads_conversion_id}}`, Conversion Label = `{{cs_ads_conversion_label}}`, Value = `{{cs_value}}`, Currency = `{{cs_currency}}`, Transaction ID = `{{cs_event_id}}`. Use a `cs_event` trigger filtered by `cs_ads_conversion_id` matching RegEx `^[0-9]+$` AND `cs_ads_conversion_label` matching RegEx `^[A-Za-z0-9_-]+$`. The data-layer conversion ID is digits only because this GTM tag adds `AW-` itself. Campaign configuration still stores the full `AW-...` ID; the runtime removes the prefix at the GTM boundary. This single tag routes all mapped browser events.
5. Runtime v6 sets all four Google consent signals to `denied`, with `wait_for_update: 500`, `ads_data_redaction: true` and `url_passthrough: true`, before loading GTM. Basic mode (default) loads GTM only after at least one optional category is accepted. Advanced mode allows cookieless Google pings while denied. Preview loads no tags and sends no consent records. Legacy v5 retains its owner-configured granted defaults; those are not visitor evidence. Audit the actual GTM container for consent overrides and additional consent checks.
6. Preview with Tag Assistant and check the destination network requests and Ads diagnostics. A dataLayer push or our HTTP 204 only confirms our side, not Google receipt. Do not import the same GA4 outcome into Ads while also reporting it directly unless deduplication has been explicitly designed.

Every push uses `event: "cs_event"` plus the fields above. Optional fields are explicitly cleared to null on each push, preventing a previous conversion label/value from leaking to the next interaction. Unknown/unmapped events still reach GA4; they do not fire the Ads conversion tag. No new GTM tag or trigger is needed for new event names or sections.

### Campaign mapping API (for Claude and the marketing team)

The consent banner's legal links can be set independently for each campaign. Use `PATCH /api/public/v1/campaigns/{id}/tracking` with the campaign-write token and this complete JSON body:

```json
{
	"consentBannerLinks": {
		"privacyUrl": "https://speaker.christophholz.com/datenschutz",
		"imprintUrl": "https://speaker.christophholz.com/impressum"
	}
}
```

Both links must be absolute HTTPS URLs without embedded credentials. This atomic update changes only `consentBannerLinks`; it does not replace the GTM container, consent settings or conversion mappings. Send `{ "consentBannerLinks": null }` to remove the override and restore the previous homepage links. The existing GET and full PUT remain available. The platform renders the configured links on the initial page and in previews for v6–v10 artifacts. Changes take effect on the next page load, without republishing the artifact or changing the consent policy version. These settings affect banner links only; authored footer links remain part of the page bundle.

Use `Authorization: Bearer <CAMPAIGN_WRITE_API_TOKEN>` server-side:

- `GET /api/public/v1/campaigns/{id}/tracking`: current configuration.
- `PUT /api/public/v1/campaigns/{id}/tracking`: replace the complete configuration. Read first and preserve unrelated mappings. An empty mappings array removes mappings; `gtmContainerId: null` disables container injection on subsequent loads.

```json
{
	"gtmContainerId": "GTM-MCDDK28B",
	"mappings": [
		{
			"event": "video_play",
			"channel": "browser",
			"conversionId": "AW-123456789",
			"conversionLabel": "ExampleLabel"
		},
		{
			"event": "booklet_interest",
			"action": "download_booklet",
			"channel": "browser",
			"conversionId": "AW-123456789",
			"conversionLabel": "AnotherLabel"
		},
		{
			"event": "sale_won",
			"channel": "offline",
			"customerId": "1234567890",
			"conversionActionId": "987654321"
		}
	]
}
```

IDs above are illustrative except the existing container ID; never copy example Ads IDs as real configuration. Optional `value` and `currency` must be provided together. An exact event/action mapping overrides the event-only fallback. Duplicate event/action/channel mappings are rejected. Changes apply on next page load without artifact republishing. Google destination labels are public identifiers; OAuth credentials and API tokens are never browser data.

Claude can create/select Google conversion actions through its separately authorized Google Ads integration, then register the returned identifiers here. Browser mappings use the Google tag's AW conversion ID and label. Offline mappings use the conversion-owning Ads customer ID (10 digits, no hyphens) and numeric conversion action ID, NOT its label. Use an eligible `UPLOAD_CLICKS` action for offline delivery. CS does not create Google accounts or actions, and does not set primary/secondary status, campaign goals, values, or bidding policy for the team. A new distinct Ads action still must exist in Google Ads; generic event names cannot create one automatically.

### CRM integration and click attribution

The existing read API remains compatible. Use the same journey UUID already received by the CRM; never infer a click or merge identities using reverse IP/company enrichment. A human may use a displayed company name to choose an exact visit; the visit API uses only click provenance recorded for that visit. The platform captures `gclid`, `gbraid`, and `wbraid` on visits and preserves their original capture times, including repeat arrivals in the same 30-minute visit. Direct returns do not erase these clicks. Known journey visits link to browser identifiers; no IP fingerprinting or automatic cross-device identity merge is introduced. Deleted cookies/new devices need an explicit known journey link. No historical click IDs can be recovered if they were never recorded.

`GET /api/public/v1/lead-journeys/{id}/tracking` uses `LEAD_READ_API_TOKEN` and returns click history, runtime/CRM events, and associated delivery status. `limit` defaults to 100 (max 200); pass the returned `pagination.nextCursor` as `cursor` to read older events without skipping timestamp ties. `GET /api/public/v1/campaigns/{id}/tracking/events` uses the same read token and pagination to expose all campaign measurements, including anonymous activity for the CRM dashboard. This is private data, not an endpoint for artifact JavaScript.

`POST /api/public/v1/lead-journeys/{id}/outcomes` requires a separate `CRM_WRITE_API_TOKEN`. Existing read tokens do not gain write privileges.

```json
{
	"externalEventId": "crm:sale:order-123:won",
	"name": "sale_won",
	"occurredAt": "2026-09-07T15:30:00Z",
	"value": 7500,
	"currency": "EUR",
	"adUserDataConsent": "GRANTED"
}
```

The owner-selected API default is `GRANTED` when `adUserDataConsent` is omitted. Send `DENIED` for an explicit denial. This default is configuration, not a recorded visitor choice; do not describe it as visitor evidence. Do not send personal data in event names or the external event ID. Time must include timezone and cannot be in the future. For appointments use a separately mapped name such as `appointment_confirmed`. CS does not change CRM sales stages when receiving these events.

The stable external event ID is idempotent within a journey. Repeating the same body returns the existing delivery; changing the body under that ID returns 409. Do not generate a new external ID on retry. The delivery snapshots the mapping/click/value at creation so retries cannot change destinations. Outcome value/currency override the mapping defaults. Missing journey returns 404; missing mapping returns 422 and should be configured before retry. HTTP 202 means recorded/queued, not Google delivery.

Offline attribution selects the most recent captured Google click linked to that journey at or before the outcome time. CS keeps all captured clicks for analysis. Missing/expired click IDs or denied consent produce a stored `blocked` outcome with the reason; they are not silently discarded. GCLID imports are subject to Google's 90-day limit and the configured conversion window. Older sales remain in CS reporting even when Google cannot attribute them.

`GET /api/public/v1/conversion-deliveries/{id}` polls one delivery with the read token. `POST` to the same URL with the CRM write token retries a failed delivery after the underlying problem is resolved; it keeps the original transaction and destination snapshot. For a never-uploaded blocked delivery, POST refreshes click/consent eligibility at the original outcome time, preserving the transaction, timestamp, destination and value. Remaining blockers keep the delivery blocked; visit readiness failures return 422. Pending/accepted/delivered records cannot be requeued through this endpoint.

Delivery states: `pending`, `processing` (leased worker), `accepted` (Google request ID received), `delivered` (Google ingestion diagnostics SUCCESS), `failed`, `blocked`. Delivered does not guarantee Google matched an ad click or counted it in bidding. `lastError` exposes a safe diagnostic code; Google request IDs support further inspection in Google diagnostics. No raw OAuth responses or CRM personal fields enter public diagnostics. Browser conversions are not automatically resent offline; use different business outcomes/actions to avoid double counting.

### Manually qualifying a genuine booking request after a form opt-in

Enable `inquiryOptIn` for the campaign after migration 054 and the v10 update. Verify the click-through conversion window for Google Ads action `7755799338` in account `2354667197` is 90 days. The unchecked inquiry option appears for eligible ad landings without marketing consent while the initial page proof is fresh (29 minutes). The visitor must submit on that page. The grant expires 90 days after landing. Google measures from the original click, which may be earlier. Submit promptly and allow for the 15-minute processing interval and retries.

1. On the CRM server read `GET /api/public/v1/lead-journeys/{id}/tracking`. Match the inquiry by `formEventId` in `bookingAttributions` and retain its `visitId`. A later visit can belong to a different click.
2. Check `GET /api/public/v1/campaign-visits/{id}/tracking?name=lead_marked_eligible` for this visit. Check `readiness.ready`, `bookingAttribution.scope` (`qualified_booking_request`), the form ID and expiry. General consent can remain denied. Check prior deliveries before enabling the button.
3. When the operator confirms a legitimate speaking request, POST to `/api/public/v1/campaign-visits/{id}/outcomes` using the CRM write token. Use `{"name":"lead_marked_eligible","externalEventId":"qualified:<formEventId>","occurredAt":"<qualification time in ISO 8601>"}`, replacing the placeholders. Save this exact payload for retries. Omit action, value and currency. Only `lead_marked_eligible` can use this permission. The existing `company_identified` mapping shares the Ads destination and must never be used as a second signal for the same request.
4. Poll `GET /api/public/v1/conversion-deliveries/{id}` and check Ads diagnostics. The processor rechecks permission before sending. A later explicit denial from the same linked browser revokes the grant. For a withdrawal without that browser, the database operator can delete the matching `booking_attribution_grants` row by verified form event ID before processing. Deletion cannot recall an already submitted conversion.

The checkbox reads “Ja, ich helfe Christoph Holz. Google darf diese Anfrage mitzählen.” A submission, automated classification or company lookup alone does not authorize this manual decision. Do not wait for a call or contract. Recording a win remains independent. Older records without a signed form grant are ineligible for this path. No new GTM tag or automatic inquiry processor is needed.

### Manual outcomes for an exact visit (including anonymous visits)

A lead journey is not required. The dashboard must retain the numeric `campaign_visits.id` behind each company row; an `ad_clicks.id`, cookie identifier, company ID or IP is not a visit ID. Company recognition is display context for a human decision only, never an attribution join or automatic qualification trigger.

1. Read `GET /api/public/v1/campaign-visits/{id}/tracking?name=company_identified` using `LEAD_READ_API_TOKEN` on your server. Optional `action` selects an exact action mapping; optional `occurredAt` evaluates click eligibility at that time. It returns `clicks[]` (`kind`, `capturedAt`, without raw click IDs), `consent`, `readiness`, and the latest 100 `deliveries` (with `deliveriesTruncated`). Poll previously saved delivery IDs directly if older entries are truncated.
2. Enable the button only when `data.readiness.ready` is true and your business-event idempotency store has no existing outcome for this company decision. Reasons include `missing_click_id`, `click_expired`, `consent_denied`, `missing_offline_mapping`, `crm_write_not_configured`, `google_not_configured`, `processor_not_configured`, `outcome_predates_visit` and `outcome_in_future`. Readiness verifies local data/configuration, not live Google access, click authenticity, scheduler health, matching or an Ads action's possibly shorter attribution window.
3. On an explicit click, persist the chosen visit ID, original timestamp and request body in your server's idempotency store. Post to `POST /api/public/v1/campaign-visits/{id}/outcomes` with `CRM_WRITE_API_TOKEN`. Keep credentials server-side. The body is the same as the journey API:

```json
{
	"externalEventId": "crm:company-identified:visit:123",
	"name": "company_identified",
	"occurredAt": "2026-09-25T10:00:00Z",
	"adUserDataConsent": "GRANTED"
}
```

4. HTTP 202 returns `{ "ok": true, "data": { "id": "<delivery UUID>", "eventId": "<event UUID>", "status": "pending", "attempts": 0, "googleRequestId": null, "lastError": null, "nextAttemptAt": "...", "updatedAt": "..." } }`. Save `data.id` and poll `/api/public/v1/conversion-deliveries/{id}` using the read token. Display queued/accepted/delivered/failed/blocked distinctly. Neither 202 nor Google ingestion success guarantees an attributed Ads conversion.

Identical retries return the same delivery. A changed body under the same visit/event ID returns 409. Unknown visits return 404. Missing prerequisites return 422 with `reasons[]` **before saving an outcome**, so that event ID remains available. Validation failures are 400. Missing server write authentication is 503. Retry an uncertain network response with the identical payload, including `occurredAt`. One stable ID per visit prevents duplicates per visit, not per company; the dashboard must enforce its own company-level rule without sending company data to Google. No GTM event should fire for this action.

Attribution selects the latest click explicitly captured on the selected visit at or before the outcome, with its original capture time retained. A later click from another visit on the same cookie cannot replace it. New `visit_ad_clicks` links survive clearing both IP-related visit columns. Migration 047 deliberately does not guess historical links from cookies/timestamps or reverse-IP enrichment: old unlinked visits return `missing_click_id`. Journey reporting retains its existing cookie lookup for known journey visitors, scoped to the journey campaign; the exact-visit endpoint never uses this fallback. Deleting the visit or click deletes its provenance links; IP-field redaction is not a complete deletion of advertising identifiers.

**Consent policy:** for visits pinned to v6, missing, expired or superseded consent defaults to `adUserDataConsent: "DENIED"`, `source: "owner_default"`, `recordedAt: null`. Withdrawal updates older v6 grants with the same policy owned by this browser as well. Current explicit browser decisions return `source: "visitor_record"`. The owner may change `consent.missingOfflineConsent`; the safe default is DENIED. Legacy visits retain their previous owner default. Denial blocks new uploads, including queued deliveries whose consent was withdrawn, for visit and journey outcomes. Already uploaded conversions cannot be withdrawn by this queue. Defaults are never fabricated into visitor records.

A platform-managed consent integration can record an explicit choice through `POST /api/runtime/v1/consent` with `{ "campaignPageId": 274, "visitId": 123, "adUserDataConsent": "DENIED", "evidenceRef": "cmp:choice:opaque-id", "policyVersion": "cs-consent-v1", "expiresAt": "2027-04-19T12:00:00Z" }`. This endpoint requires the owning browser's `cs_vid` cookie, same Origin, a published page, and rate limits. It is not a CRM-token endpoint. Opaque references must contain no personal data. It stores the server time and replaces the visit's current decision. Preview must never call it. Runtime v6 installs the platform banner; authored artifact JavaScript remains prohibited. V6 records require the current policyVersion and an expiry within the configured retention. A returning browser reuses the original choice evidence and expiry; browsing never extends consent.

The owner-selected defaults map both `company_identified` and `lead_marked_eligible` (offline channel) to Ads customer `2354667197`, conversion action `7755799338` (**CS | Lead Marked Eligible (manual)**). No new Ads action is required. The existing action's primary/secondary and bidding settings are unchanged. Submit **one** of these names per business decision, not both. These defaults do not automatically qualify visits or fire browser conversions.

Campaign-specific mappings override the defaults. To change one, use `GET` then `PUT /api/public/v1/campaigns/{id}/tracking` with the campaign-write token, preserving all unrelated configuration. An action-specific mapping overrides the event-only fallback. The read endpoint returns effective defaults as well as stored mappings.

### Operator setup and verification

Apply migrations 046 and 047 before deploying the app. Configure server secrets `CRM_WRITE_API_TOKEN`, `CRON_SECRET`, `GOOGLE_DATA_MANAGER_WORKER_URL` (the HTTPS worker origin), and `GOOGLE_DATA_MANAGER_WORKER_TOKEN`. Set the worker's dedicated `GOOGLE_DATA_MANAGER_TOKEN` to the same relay secret. Keep the existing `GOOGLE_SERVICE_ACCOUNT_EMAIL` and private key in the worker; Data Manager authenticates as that service account without Gmail/Calendar's delegated user. Enable the Data Manager API and grant that account access to the conversion-owning Ads customer. Optional `GOOGLE_DATA_MANAGER_LOGIN_ACCOUNT_ID` selects an explicitly configured manager account; do not guess one.

The worker exposes protected POST `/google/conversions/ingest`, `/google/conversions/status` (body `{ "requestId": "..." }`) and `/google/conversions/validate` (the same destination/event payload as ingestion, forced `validateOnly: true`). Only the dedicated relay secret authorizes these routes. Validation does not create a conversion or establish real click matching. Tokens and raw Google errors are not returned. The protected relay returns bounded, redacted validation diagnostics. CRM payloads use `eventSource: "OTHER"`; Google currently requires this field for these uploads. Legacy direct OAuth (`GOOGLE_DATA_MANAGER_CLIENT_ID`, `GOOGLE_DATA_MANAGER_CLIENT_SECRET`, `GOOGLE_DATA_MANAGER_REFRESH_TOKEN`) remains supported when no relay settings exist; partially configured relay settings fail closed.

The existing Cloudflare Worker cron runs every 15 minutes. Configure its `CONVERSION_PROCESSOR_URL` to the app’s HTTPS `/api/internal/conversions/process` URL and secret `CONVERSION_PROCESSOR_TOKEN` to the app’s `CRON_SECRET`. Deploy both app and Worker. An external scheduler can call the same endpoint with `Authorization: Bearer <CRON_SECRET>` instead. No extra Vercel cron plan is required. Each invocation handles up to 10 due deliveries. Failed network/transient requests retry with backoff, at most 20 attempts; diagnostics poll at 30-minute intervals. Stable transaction IDs protect against duplicates if a process fails after Google accepted an upload.

Verify in local development first: publish a v5 artifact, configure mock mappings, trigger interactions, inspect `cs_event`, query stored events, connect a lead to the visit, post a CRM outcome twice, and confirm one delivery. Mock Google ingestion/diagnostics for repeatable integration tests. Production verification additionally requires the actual GTM container configuration and authorized Google credentials; never report Google receipt based solely on local mocks.

Google references: https://developers.google.com/data-manager/api/devguides/events/send-events and https://developers.google.com/data-manager/api/devguides/diagnostics .

### Rollout (v6)

Apply `supabase/migrations/049_consent_expiry.sql` and `050_consent_measurement.sql` before deploying the application (the Drizzle schema and companion migrations define the same columns). The second migration excludes legacy consent-only ownership records from visit totals and downstream analytics views. The restored v6 baseline visit path records visits and IPs independently of consent and does not require a new migration. Then configure owner-approved consent settings, complete the GTM audit, and deploy v6. Existing pages keep their pinned runtime. Republish all 13 landing pages through new upload sessions with a Cookie-Einstellungen footer hook; do not alter finalized artifacts in place. Verify real cookie and `gcs` behavior in Tag Assistant after deployment. No production configuration, migration or publication is performed by this code change.

### Owner consent settings (v6)

Use the existing campaign-write configuration endpoint `GET/PUT /api/public/v1/campaigns/{id}/tracking`. GET first and preserve the mappings when PUT replaces the configuration. The `consent` object is:

```json
{
	"mode": "basic",
	"policyVersion": "cs-consent-v1",
	"retentionDays": 180,
	"ownMeasurement": "statistics",
	"missingOfflineConsent": "DENIED"
}
```

The owner/DPO chooses `mode` (`basic` or `advanced`), retention (180 or 365 days), own measurement (`statistics` or `necessary`), and the offline fallback (`DENIED` or `GRANTED`). These implementation defaults are provisional, not legal approval. Increment `policyVersion` whenever the policy changes; old browser choices and old server grants then cease to apply.

The banner follows the landing-page brand: platform Bureau Grot body and condensed display fonts, square controls, a white surface, and a restrained Christoph Holz red accent. “Alle akzeptieren”, “Nur notwendige”, and “Einstellungen” have equal visual weight. The compact white bar is separated from the page by a subtle shadow above it. On narrow screens, the information area is keyboard-scrollable and the action buttons remain visible. The banner stays open until the visitor accepts all, chooses necessary cookies only, or saves custom preferences. Outside clicks and Escape leave the banner open without recording a choice. The runtime still records the baseline visit and IP. With no previous choice all four signals remain denied; the footer hook reopens preferences. A new visit shows the banner again until a choice is saved. Necessary is always on; Statistik maps to analytics_storage, Marketing maps to ad_storage and ad_user_data, Personalisierung maps to ad_personalization. It links to https://www.christophholz.com/datenschutzerklarung and https://www.christophholz.com/impressum. Add this hook to every artifact footer:

```html
<button type="button" data-cs-consent-open>Cookie-Einstellungen</button>
```

Campaign Studio handles the click and updates consent without reloading. Do not add your own click handler. V6 reserves a bottom viewport area; the page body scrolls independently above it so the banner cannot overlay the lead form. Avoid depending on document/window scroll coordinates in authored CSS; runtime events use body scrolling. The preference panel scrolls inside the same area. Preview shows a disabled video placeholder without requesting YouTube resources. Live YouTube widgets wait for Marketing consent; without it they offer a platform-managed settings button. It is nonmodal and keyboard operable.

The host-only first-party `cs_consent` cookie remembers all categories, opaque evidence, policy version and the original expiry. It is SameSite=Lax and Secure on HTTPS. No cross-domain sharing or automatic import from Finsweet is implemented.

Published v6 pages record a baseline visit in the existing `campaign_visits` table immediately on load, independently of consent and GTM configuration. This restores the visit/IP data used by the external reverse-IP dashboard. The baseline contains campaign/page identity, slug, timestamp, IP, country and UTM parameters. It sets no `cs_vid` cookie, stores no visitor identifier, user agent, city or referrer, and captures no Google click IDs. Baseline visits count in existing reporting; unique visitors cannot be inferred from cookieless records. Preview records nothing.

The runtime keeps a signed page-scoped receipt only in memory (30-minute validity, never a cookie or URL). A later consent choice claims the same visit with this receipt instead of inserting another record. As before, an explicit choice establishes the consent-ownership `cs_vid` cookie; accepting Statistik also enables optional events, engagement, CTA telemetry, email references and additional visit metadata. `ownMeasurement` remains `statistics` by default; it does not control the baseline visit/IP path. Google click-ID capture still independently requires Marketing. GTM retains its configured basic/advanced mode and denied defaults. Withdrawal stops further optional collection and preserves the baseline record. Lead submission and booking remain available. Successful consent persistence retains ownership until the original choice expiry; restoration does not extend it.

This is raw-IP visit recording, not an IP-free organisation-only implementation. The external dashboard continues to own company resolution; no new organisation API or provider is introduced. Existing v6 pages receive the runtime fix after application deployment; no artifact republish is needed. Versions pinned to v1–v5 retain their existing behavior.

### Install the v6 Google consent template

Google requires `setDefaultConsentState` and `updateConsentState` for GTM-managed consent. A queued `gtag('consent','update', …)` is insufficient for reliable event ordering. The runtime sets a denied bootstrap before any container request, then publishes complete `cs_consent_update` snapshots. The template applies the current snapshot through Google's consent APIs before acknowledging it; only then does the runtime release `cs_event` messages. Without this template, the bootstrap remains denied and platform Google events stay buffered. Campaign Studio's consent evidence and permitted first-party statistics remain independent.

1. Download `/campaign-runtime/consent-v6.tpl` from Campaign Studio (local development: http://localhost:5173/campaign-runtime/consent-v6.tpl).
2. In `GTM-MCDDK28B`, open **Templates → Tag Templates → New → Import**, select that file and save. Review the narrow permissions: write four consent types, read the v6 snapshot, and call its acknowledgement function. It has no cookie or network permissions.
3. Create a tag named **Campaign Studio consent v6** from the template. Fire it on **Consent Initialization – All Pages** and a **Custom Event** trigger matching exactly `cs_consent_update`. Choose **No additional consent required** for this consent-management tag, so it can process rejections. Do not attach measurement tags to `cs_consent_update`.
4. Remove competing consent setters for v6. The template exits without changing consent on legacy pages; v1–v5 remain pinned and preserve their existing behavior. Audit Google and non-Google measurement tags individually before publishing the container.
5. Use GTM Preview / Tag Assistant on an HTTPS v6 page. Check default-denied before tag requests, each category combination, reload with a remembered choice, and withdrawal. Confirm the template executes successfully and consent changes precede `cs_event`.

The template has automated sandbox-API tests, but an actual GTM import and browser verification remain release checks. Updating this repository does not modify or publish your GTM container.

GTM deployment audit remains separate: inspect every published tag’s built-in/additional consent checks, remove hard-coded granted overrides, and resolve the reported GA4 `G-1234` placeholder. `_gcl_au`, `gcs` values and real Google receipt depend on the container, consent, browser and actual network traffic; runtime unit tests cannot certify them. Basic mode prevents initial GTM loading on rejection; after tags have already loaded, withdrawal sends denied updates and stops new platform tag events, but a running container must also respect that change. Cookie deletion is best effort for accessible Google cookies; it cannot erase HttpOnly or other-origin storage.

Expected impact: directly measured conversions fall with rejection; advanced mode may allow Google modelling. This feature does not improve the underlying lead quality signal or create missing form submissions.

Implementation reference: https://developers.google.com/tag-platform/security/guides/consent and https://developers.google.com/tag-platform/security/concepts/consent-mode .

## Published section pages (`/speaker/{slug}`)

Shared Svelte components emit the same `cs_event` envelope and use the same campaign browser mappings as runtime v5. Deploying these component changes covers existing published section versions: no republishing or document migration is required. The immutable artifact runtime is unchanged.

Set `gtmContainerId` and browser mappings on **each campaign** through the existing authenticated tracking configuration API. Section pages now load the configured container instead of a hard-coded container. A null container means no GTM loader; no browser mappings means no mapped conversion destination. Inspect `GET /api/runtime/v1/tracking?pageId={campaignPageId}` to verify the live configuration for either renderer. Never copy artifact-specific action mappings blindly: section actions are listed below. Do not overwrite unrelated or offline mappings.

| Interaction                           | `cs_event_name`     | `cs_action`                                                                          |
| ------------------------------------- | ------------------- | ------------------------------------------------------------------------------------ |
| Hero email link                       | `navigation_click`  | `hero_email`                                                                         |
| Hero availability link                | `navigation_click`  | `hero_booking`                                                                       |
| Other email / telephone links         | `navigation_click`  | `email` / `phone`                                                                    |
| PDF booklet link                      | `navigation_click`  | `booklet_download`                                                                   |
| Booking controls                      | `button_click`      | `booking_day_select`, `booking_slot_select`, `booking_slot_change`, `booking_submit` |
| Intake submit button (attempt only)   | `button_click`      | `lead_intake_submit`                                                                 |
| Other booking anchor links            | `navigation_click`  | `booking_open`                                                                       |
| Accepted standalone lead intake       | `form_submit`       | Component's configured `ctaKey`                                                      |
| Successfully confirmed inline booking | `booking_confirmed` | Component's configured `ctaKey`                                                      |
| YouTube player reports playback       | `video_play`        | `video-<YouTubeId>`                                                                  |

Other links/buttons emit `navigation_click`/`button_click`; explicitly declared `data-cs-track` takes precedence. Forms emit `form_start` and one `form_input` per field, without field values or inferred identifiers. Native media playback, page views/exits, visible time thresholds, scroll thresholds, and section visibility are also measured. Section names follow section types, with navigation using `landing_navigation`. Autoplay hero background video is not treated as a user playback conversion.

Booking submission attempts, validation errors and failed bookings do not emit `booking_confirmed`. Existing `mailto_clicked` and `calendar_booking_confirmed` events remain for compatibility: use either those legacy triggers or the new mapped `cs_event` for any one Google conversion, not both. Avoid adding an offline upload for the same browser-confirmed booking.

The speaker visit path already stores Google click IDs independently of visit deduplication, using its visitor cookie; intake/booking services retain journey attribution. Measurement requests use that visit and the existing same-origin, publication, rate-limit and visit-ownership checks. Editor previews do not install the new tracker. Navigation away from a speaker document loads a fresh document so loaded GTM tags cannot leak into another campaign or an editor preview; shallow modal navigation remains supported.

Google Consent Mode defaults match the owner-configured runtime v5 defaults. They are not visitor consent evidence. Manual visit outcomes use the separately documented owner-default policy and respect explicit denials.

For GTM Preview testing after deployment: verify the configured container request, `cs_event` identity/action/destination fields, and successful `/api/runtime/v1/events` responses. Test a rejected submission first (no success conversion), then a coordinated successful intake or booking; a successful booking test creates a real calendar booking. Confirm one destination request per conversion. Configuration updates take effect on the next page load; a local build or dataLayer push alone is not evidence of live Google delivery.

### Published GTM audit, 2026-10-21

Read-only inspection of the public `GTM-MCDDK28B` container script (resource version 4) confirmed:

- GA4 event tag 24 has `vtp_measurementIdOverride: "G-1234"` and fires on `cs_event`. Replace it with the approved real measurement ID, or disable the tag.
- Meta Pixel tag 11 has `vtp_consent: true` and a container-load trigger. Its template translates true to Meta consent `grant`; it is not a visitor decision. The artifact CSP currently blocks the Meta script/CAPI origins. Do not broaden that CSP before fixing consent gating.
- The resource contains Google tag, Ads conversion and Conversion Linker templates. Published source inspection cannot certify the authenticated workspace's “additional consent checks” settings or Tag Assistant/network behavior. An authorized container owner must complete that audit before release, including denial, mixed choices and withdrawal.

No Tag Manager configuration was changed by this implementation.
