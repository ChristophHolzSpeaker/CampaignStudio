# Artifact authoring workflow

Campaign Studio accepts complete HTML/CSS/media bundles through the bearer-authenticated public API. Artifact pages publish at `/{slug}`; existing section pages remain at `/speaker/{slug}`.

The deployed application publishes the client-facing sources of truth at:

- `/llms.txt` — concise LLM discovery index.
- `/llms-full.txt` — complete Markdown workflow and semantics.
- `/api/public/v1/openapi.json` — exact OpenAPI 3.1 HTTP contract.
- `/api/public/v1/authoring-contract` — runtime-derived JSON rules, limits, markup, fonts, fields, and lifecycle behavior.

These four read-only resources are public and contain no credentials or private campaign data. Creation, upload, preview discovery, lifecycle, reporting, and lead operations remain bearer-authenticated. The JSON contract is authoritative for changing artifact rules; OpenAPI is authoritative for HTTP shapes.

The authenticated campaign-write token is limited to 60 requests per minute and 5,000 per UTC day, counted per token across public API calls. Other tokens retain the 1,000-per-day limit. On HTTP 429, use `Retry-After` and `X-RateLimit-Reset` before retrying. Rejected requests also count against the window.

## Prerequisites

- A campaign created for the artifact or selected from `GET /api/public/v1/campaigns`.
- A bearer token with the `campaign-write` scope.
- A bundle with exactly one `index.html`, no author JavaScript, and only paths relative to the bundle root.

Read `GET /api/public/v1/authoring-contract` before deploying. It is the source of truth for limits, reserved slugs, allowed content, canonical lead fields and validation, supported `data-cs-*` attributes, runtime behavior, fonts, and widgets.

To create a campaign without manufacturing a legacy section page, post the artifact discriminator and campaign metadata:

```sh
curl -sS -X POST "$BASE_URL/api/public/v1/campaigns" \
  -H "Authorization: Bearer $CAMPAIGN_WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  --data '{"renderer_type":"artifact","campaign":{"name":"Future-ready leadership","audience":"Technology leaders","format":"Keynote campaign","topic":"Leadership in the age of AI","language":"English","geography":"Global"}}'
```

Retain the returned `campaignId`. The finalized artifact upload creates the first immutable page version.

## Deploy

Set `BASE_URL`, `CAMPAIGN_ID`, and `CAMPAIGN_WRITE_TOKEN` in the calling environment, then create a session:

```sh
curl -sS -X POST "$BASE_URL/api/public/v1/campaigns/$CAMPAIGN_ID/artifact-versions" \
  -H "Authorization: Bearer $CAMPAIGN_WRITE_TOKEN" \
  -H "Content-Type: application/json" \
  --data '{"slug":"future-ready-leadership"}'
```

The response contains an `artifactVersionId`. Upload every file with its correct media type; nested paths are supported:

```sh
curl -sS -X PUT "$BASE_URL/api/public/v1/artifact-versions/$ARTIFACT_VERSION_ID/files/index.html" \
  -H "Authorization: Bearer $CAMPAIGN_WRITE_TOKEN" \
  -H "Content-Type: text/html" \
  --data-binary @index.html

curl -sS -X PUT "$BASE_URL/api/public/v1/artifact-versions/$ARTIFACT_VERSION_ID/files/assets/site.css" \
  -H "Authorization: Bearer $CAMPAIGN_WRITE_TOKEN" \
  -H "Content-Type: text/css" \
  --data-binary @assets/site.css
```

Finalize only after all files are uploaded:

```sh
curl -sS -X POST "$BASE_URL/api/public/v1/artifact-versions/$ARTIFACT_VERSION_ID/finalize" \
  -H "Authorization: Bearer $CAMPAIGN_WRITE_TOKEN"
```

Finalization validates hashes, paths, types, HTML safety, and local references, then returns an immutable `campaignPageId` and tokenized `previewUrl`. Review that URL before publishing:

```sh
curl -sS -X POST "$BASE_URL/api/public/v1/artifact-versions/$CAMPAIGN_PAGE_ID/publish" \
  -H "Authorization: Bearer $CAMPAIGN_WRITE_TOKEN"
```

The response contains the canonical root `liveUrl`. Publishing an older finalized `campaignPageId` performs rollback without copying or modifying objects. To remove the active page:

```sh
curl -sS -X POST "$BASE_URL/api/public/v1/artifact-versions/$CAMPAIGN_PAGE_ID/unpublish" \
  -H "Authorization: Bearer $CAMPAIGN_WRITE_TOKEN"
```

## Runtime markup

Use server-supported markup only. Campaign/page IDs are injected by Campaign Studio and must not be authored into HTML.

### Platform fonts

Campaign Studio injects a versioned platform font stylesheet into every artifact document. Artifacts may use the same families as the maintained landing pages without bundling those font files:

```css
body {
	font-family: var(--cs-font-sans);
}

h1,
h2 {
	font-family: var(--cs-font-display);
}
```

The corresponding family names are `Bureau Grot` (weights 300 and 400) and `Bureau Grot Compressed` (weights 300, 400, 500, and 700). The stylesheet defines the faces and variables but does not override an artifact's authored typography.

```html
<a
	href="mailto:hello@example.com"
	data-cs-action="cta"
	data-cs-cta-type="email"
	data-cs-cta-key="hero-email"
	data-cs-cta-section="hero"
	>Contact us</a
>

<form data-cs-form="lead-intake" data-cs-form-key="hero-lead">
	<input name="email" type="email" required />
	<input name="name" />
	<input name="phone" />
	<input name="company" />
	<textarea name="scope" required></textarea>
	<button type="submit">Send</button>
	<p data-cs-form-status aria-live="polite"></p>
</form>

<div data-cs-widget="booking-calendar"></div>

<div
	data-cs-widget="youtube-video"
	data-cs-youtube-id="dQw4w9WgXcQ"
	data-cs-video-title="Campaign introduction"
></div>
```

For YouTube, provide only the exact 11-character video ID and an optional accessible title of up to 120 characters. Campaign Studio validates the ID at finalization. Runtime v4 initializes a sandboxed privacy-enhanced `www.youtube-nocookie.com` player directly in the placeholder when the page loads, with native controls, autoplay disabled, and inline playback enabled. This matches the section renderer's YouTube grid: the visitor clicks YouTube's own play control once, with no separate Campaign Studio load button. YouTube resources load before visitor activation. On the first confirmed playback, the runtime records a `cta_click` event with type `video`, key `video-<youtubeId>`, section `videos`, and the title (or video ID) as its label. Merely loading the player does not count as playback. Do not author YouTube URLs, iframes, player parameters, or API code.

Local HTML and CSS asset references are rewritten to immutable public storage URLs. External URLs remain explicit. Author scripts, inline event handlers, executable files, root-relative paths, missing references, and unsupported media types are rejected.

Place the YouTube placeholder directly in normal document flow inside a responsive 16:9 area. Do not wrap it in a modal, lightbox, overlay, or a separate thumbnail link. Do not add `data-cs-action="cta"` to the widget or its ancestors; the runtime records confirmed plays automatically.

Existing finalized artifacts retain their pinned runtime. To adopt v4, upload and finalize a new version, review its preview, then publish it at the existing slug. Keep the previous version for rollback. Runtime v3 already supports inline placement, but requires a separate player click and does not explicitly enable inline playback on iOS.

## V10 landing-page rollout

- Apply migrations 051 and 052 in sequence if missing before rollout. Keep the existing conversion cleanup schedule active. Deploy to staging first.
- GET /api/public/v1/campaigns?publishedOnly=true skips unpublished versions. The default list retains all versions. Retrying an identical file PUT in an open session is safe. A different file at the same path requires a new session.
- Use {{CS_PAGE_ID}} in v10 HTML text or a supported link, for example mailto:speakerlp+{{CS_PAGE_ID}}@christophholz.com. It resolves to the finalized page ID, including in preview.
- GET the full campaign tracking configuration before PUT. Preserve existing fields. Set indexableSlug to keynote-speaker-buchen on its campaign only. Verify the live robots meta, canonical and robots.txt. Remove the field to return to authored directives. Previews remain noindex. New campaigns start with https://speaker.christophholz.com/datenschutz and https://speaker.christophholz.com/impressum.
- Keep inquiryOptIn off in production. On a test campaign without form_submit mappings, enable it for a v10 page with a valid gclid, gbraid or wbraid in the URL. Confirm the unchecked German checkbox, a successful unchecked submission with no opt-in, and a checked submission with a separate inquiry_opt_ins record. The current 30-day expiry is provisional. Apply migrations 052 and 053 in order and deploy the updated relay before activation. Leave INQUIRY_ADS_CUSTOMER_ID, INQUIRY_ADS_ACTION_ID and INQUIRY_ADS_START_AT unset until a dedicated click import action is validated for customer 2354667197. Offline action 7966881538 is pending validation. The initial destination check returned NOT_FOUND. Retry with the updated relay and explicit adPersonalization denial before enabling delivery. Set INQUIRY_ADS_START_AT to the UTC activation timestamp to exclude earlier tests. Avoid parallel GTM conversions for the same submission. Verify the Ads action, retention, consent wording and duplicate prevention before enabling delivery.
- Compare cold and warm HTTPS GETs in Europe, both with a repeated URL and with different ad parameters. Verify x-vercel-cache, TTFB, visit counts, the first and returning visitor banner, rejection and withdrawal. Republish, change legal links, then unpublish and verify the next GET reflects each change. A purge failure is logged and cached HTML expires after 60 seconds.
