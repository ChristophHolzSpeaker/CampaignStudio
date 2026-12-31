CREATE TABLE engagement_wins (
 journey_id uuid PRIMARY KEY REFERENCES lead_journeys(id) ON DELETE CASCADE,
 form_event_id uuid NOT NULL UNIQUE REFERENCES lead_events(id) ON DELETE CASCADE,
 won_on date NOT NULL,
 amount_cents integer NOT NULL CONSTRAINT engagement_positive_value CHECK (amount_cents > 0),
 recorded_by uuid NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE engagement_wins ENABLE ROW LEVEL SECURITY;

-- Freeze historical labels only from the form's existing same-page visit.
-- A later journey touch or a reused slug is never evidence of an ad.
WITH history AS (
 SELECT e.id, e.campaign_id, e.campaign_page_id, p.version_number,
 coalesce(e.event_payload #>> '{attribution,page_slug}',p.slug) AS slug,
 CASE WHEN v.utm_campaign ~ '^[1-9][0-9]{0,19}$' THEN v.utm_campaign END AS campaign,
 CASE WHEN v.utm_content ~ '^[1-9][0-9]{0,19}$' THEN v.utm_content END AS creative
 FROM lead_events e
 LEFT JOIN campaign_pages p ON p.id=e.campaign_page_id AND p.campaign_id=e.campaign_id
 LEFT JOIN campaign_visits v ON v.id=e.campaign_visit_id
 AND v.campaign_page_id=e.campaign_page_id AND v.campaign_id=e.campaign_id
 AND v.visited_at<=e.occurred_at AND v.utm_source='google' AND v.utm_medium='cpc'
 WHERE e.event_type='form_submitted' AND e.event_source='sveltekit.artifact_lead_intake'
 AND NOT (e.event_payload ? 'inquirySource')
)
UPDATE lead_events e SET event_payload=e.event_payload || jsonb_build_object('inquirySource',
 jsonb_build_object('campaignId',h.campaign_id,'pageId',h.campaign_page_id,'slug',h.slug,
 'version',h.version_number,'campaign',h.campaign,'creative',h.creative,
 'evidence',CASE WHEN h.campaign IS NULL AND h.creative IS NULL THEN 'page_only' ELSE 'linked_visit' END))
FROM history h WHERE e.id=h.id;
