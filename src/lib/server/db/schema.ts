import {
	pgTable,
	date,
	check,
	primaryKey,
	serial,
	integer,
	text,
	timestamp,
	jsonb,
	boolean,
	uuid,
	real,
	index,
	uniqueIndex,
	pgView,
	type AnyPgColumn,
	pgEnum
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const booking_type = pgEnum('booking_type', ['lead', 'general']);
export const booking_status = pgEnum('booking_status', [
	'pending_calendar_sync',
	'confirmed',
	'calendar_sync_failed',
	'cancelled'
]);
export const booking_reschedule_actor = pgEnum('booking_reschedule_actor', [
	'lead',
	'admin',
	'system'
]);
export const keynote_status = pgEnum('keynote_status', [
	'active',
	'draft',
	'review',
	'archived',
	'alt'
]);
export const page_renderer_type = pgEnum('page_renderer_type', ['sections', 'artifact']);
export const artifact_upload_status = pgEnum('artifact_upload_status', [
	'pending',
	'uploaded',
	'finalizing',
	'finalized',
	'failed'
]);

export const campaigns = pgTable('campaigns', {
	id: serial('id').primaryKey(),
	name: text('name').notNull(),
	audience: text('audience').notNull(),
	format: text('format').notNull(),
	topic: text('topic').notNull(),
	language: text('language').notNull(),
	geography: text('geography').notNull(),
	notes: text('notes'),
	status: text('status').notNull().default('draft'),
	created_at: timestamp('created_at').notNull().defaultNow(),
	updated_at: timestamp('updated_at').notNull().defaultNow(),
	created_by: text('created_by') // Could reference user ID from auth system
});

export const profiles = pgTable('profiles', {
	id: uuid('id').primaryKey(),
	display_name: text('display_name').notNull(),
	avatar_bucket: text('avatar_bucket').notNull().default('avatars'),
	avatar_path: text('avatar_path'),
	created_at: timestamp('created_at').notNull().defaultNow(),
	updated_at: timestamp('updated_at').notNull().defaultNow()
});

export const campaign_pages = pgTable(
	'campaign_pages',
	{
		id: serial('id').primaryKey(),
		campaign_id: integer('campaign_id')
			.notNull()
			.references(() => campaigns.id),
		version_number: integer('version_number').notNull().default(1),
		renderer_type: page_renderer_type('renderer_type').notNull().default('sections'),
		structured_content_json: jsonb('structured_content_json'),
		change_note: text('change_note'),
		slug: text('slug').notNull(),
		is_published: boolean('is_published').notNull().default(false),
		published_at: timestamp('published_at'),
		created_at: timestamp('created_at').notNull().defaultNow(),
		updated_at: timestamp('updated_at').notNull().defaultNow()
	},
	(table) => ({
		publishedSlugUniqueIdx: uniqueIndex('campaign_pages_published_slug_unique_idx')
			.on(table.slug)
			.where(sql`${table.is_published} = true`)
	})
);

export const artifact_upload_sessions = pgTable(
	'artifact_upload_sessions',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		campaign_id: integer('campaign_id')
			.notNull()
			.references(() => campaigns.id, { onDelete: 'cascade' }),
		slug: text('slug').notNull(),
		status: artifact_upload_status('status').notNull().default('pending'),
		error_json: jsonb('error_json'),
		finalized_campaign_page_id: integer('finalized_campaign_page_id').references(
			() => campaign_pages.id,
			{ onDelete: 'set null' }
		),
		created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
		updated_at: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
		expires_at: timestamp('expires_at', { withTimezone: true }).notNull()
	},
	(table) => ({
		campaignIdx: index('artifact_upload_sessions_campaign_id_idx').on(table.campaign_id),
		finalizedPageIdx: index('artifact_upload_sessions_finalized_page_id_idx').on(
			table.finalized_campaign_page_id
		),
		statusExpiryIdx: index('artifact_upload_sessions_status_expires_idx').on(
			table.status,
			table.expires_at
		)
	})
);

export const artifact_upload_files = pgTable(
	'artifact_upload_files',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		upload_session_id: uuid('upload_session_id')
			.notNull()
			.references(() => artifact_upload_sessions.id, { onDelete: 'cascade' }),
		path: text('path').notNull(),
		media_type: text('media_type').notNull(),
		byte_size: integer('byte_size').notNull(),
		sha256: text('sha256').notNull(),
		storage_path: text('storage_path').notNull(),
		created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => ({
		sessionIdx: index('artifact_upload_files_session_id_idx').on(table.upload_session_id),
		sessionPathUniqueIdx: uniqueIndex('artifact_upload_files_session_path_unique_idx').on(
			table.upload_session_id,
			table.path
		)
	})
);

export const page_artifacts = pgTable(
	'page_artifacts',
	{
		id: uuid('id').primaryKey().defaultRandom(),
		campaign_page_id: integer('campaign_page_id')
			.notNull()
			.references(() => campaign_pages.id, { onDelete: 'cascade' }),
		source_bucket: text('source_bucket').notNull(),
		source_path: text('source_path').notNull(),
		asset_bucket: text('asset_bucket').notNull(),
		asset_prefix: text('asset_prefix').notNull(),
		entrypoint: text('entrypoint').notNull().default('index.html'),
		manifest_json: jsonb('manifest_json').notNull(),
		content_sha256: text('content_sha256').notNull(),
		runtime_version: text('runtime_version').notNull().default('v1'),
		created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
	},
	(table) => ({
		campaignPageUniqueIdx: uniqueIndex('page_artifacts_campaign_page_id_unique_idx').on(
			table.campaign_page_id
		),
		contentHashIdx: index('page_artifacts_content_sha256_idx').on(table.content_sha256)
	})
);

export const campaign_visits = pgTable('campaign_visits', {
	is_consent_only: boolean('is_consent_only').notNull().default(false),
	id: serial('id').primaryKey(),
	campaign_id: integer('campaign_id')
		.notNull()
		.references(() => campaigns.id),
	campaign_page_id: integer('campaign_page_id').references(() => campaign_pages.id),
	slug: text('slug').notNull(),
	visited_at: timestamp('visited_at').notNull().defaultNow(),
	referrer: text('referrer'),
	utm_source: text('utm_source'),
	utm_medium: text('utm_medium'),
	utm_campaign: text('utm_campaign'),
	utm_term: text('utm_term'),
	utm_content: text('utm_content'),
	user_agent: text('user_agent'),
	ip_address: text('ip_address'),
	country: text('country'),
	city: text('city'),
	bounced: boolean('bounced').notNull().default(true),
	engaged_at: timestamp('engaged_at'),
	engagement_duration_ms: integer('engagement_duration_ms'),
	ip_hash_or_session_identifier: text('ip_hash_or_session_identifier')
});

export const email_visit_references = pgTable(
	'email_visit_references',
	{
		token: uuid('token').defaultRandom().primaryKey(),
		campaign_visit_id: integer('campaign_visit_id')
			.notNull()
			.references(() => campaign_visits.id, { onDelete: 'cascade' }),
		created_at: timestamp('created_at').notNull().defaultNow()
	},
	(table) => ({
		visitUniqueIdx: uniqueIndex('email_visit_references_visit_idx').on(table.campaign_visit_id)
	})
).enableRLS();

export const campaign_visit_metrics = pgView('campaign_visit_metrics', {
	campaign_id: integer('campaign_id'),
	visit_count: integer('visit_count'),
	unique_visitor_count: integer('unique_visitor_count'),
	last_visited_at: timestamp('last_visited_at')
}).existing();

export const vw_visit_enriched = pgView('vw_visit_enriched', {
	visit_id: integer('visit_id'),
	visited_at: timestamp('visited_at'),
	campaign_id: integer('campaign_id'),
	campaign_name: text('campaign_name'),
	page_id: integer('page_id'),
	page_slug: text('page_slug'),
	visit_slug: text('visit_slug'),
	visitor_identifier: text('visitor_identifier'),
	utm_source: text('utm_source'),
	utm_medium: text('utm_medium'),
	utm_campaign: text('utm_campaign'),
	utm_term: text('utm_term'),
	utm_content: text('utm_content'),
	referrer: text('referrer'),
	user_agent: text('user_agent'),
	ip_address: text('ip_address'),
	country: text('country'),
	city: text('city'),
	bounced: boolean('bounced'),
	engaged_at: timestamp('engaged_at'),
	engagement_duration_ms: integer('engagement_duration_ms')
}).existing();

export const vw_lead_journey_enriched = pgView('vw_lead_journey_enriched', {
	journey_id: uuid('journey_id'),
	journey_created_at: timestamp('journey_created_at'),
	journey_updated_at: timestamp('journey_updated_at'),
	current_stage: text('current_stage'),
	outcome: text('outcome'),
	contact_email: text('contact_email'),
	contact_name: text('contact_name'),
	first_touch_type: text('first_touch_type'),
	first_touch_at: timestamp('first_touch_at'),
	journey_campaign_id: integer('journey_campaign_id'),
	journey_campaign_name: text('journey_campaign_name'),
	journey_page_id: integer('journey_page_id'),
	journey_page_slug: text('journey_page_slug'),
	first_visit_id: integer('first_visit_id'),
	first_campaign_id: integer('first_campaign_id'),
	first_campaign_name: text('first_campaign_name'),
	first_page_id: integer('first_page_id'),
	first_page_slug: text('first_page_slug'),
	first_utm_source: text('first_utm_source'),
	first_utm_medium: text('first_utm_medium'),
	first_utm_campaign: text('first_utm_campaign'),
	first_referrer: text('first_referrer'),
	first_cta_key: text('first_cta_key'),
	first_seen_at: timestamp('first_seen_at'),
	last_visit_id: integer('last_visit_id'),
	last_campaign_id: integer('last_campaign_id'),
	last_campaign_name: text('last_campaign_name'),
	last_page_id: integer('last_page_id'),
	last_page_slug: text('last_page_slug'),
	last_utm_source: text('last_utm_source'),
	last_utm_medium: text('last_utm_medium'),
	last_utm_campaign: text('last_utm_campaign'),
	last_referrer: text('last_referrer'),
	last_cta_key: text('last_cta_key'),
	last_seen_at: timestamp('last_seen_at'),
	attribution_model_version: text('attribution_model_version')
}).existing();

export const vw_lead_event_enriched = pgView('vw_lead_event_enriched', {
	lead_event_id: uuid('lead_event_id'),
	occurred_at: timestamp('occurred_at'),
	event_type: text('event_type'),
	event_source: text('event_source'),
	event_payload: jsonb('event_payload'),
	session_id: text('session_id'),
	anonymous_id: text('anonymous_id'),
	cta_key: text('cta_key'),
	cta_label: text('cta_label'),
	cta_section: text('cta_section'),
	cta_variant: text('cta_variant'),
	journey_id: uuid('journey_id'),
	event_campaign_id: integer('event_campaign_id'),
	event_campaign_name: text('event_campaign_name'),
	event_page_id: integer('event_page_id'),
	event_page_slug: text('event_page_slug'),
	journey_campaign_id: integer('journey_campaign_id'),
	journey_campaign_name: text('journey_campaign_name'),
	journey_page_id: integer('journey_page_id'),
	journey_page_slug: text('journey_page_slug'),
	resolved_campaign_id: integer('resolved_campaign_id'),
	resolved_campaign_name: text('resolved_campaign_name'),
	resolved_page_id: integer('resolved_page_id'),
	resolved_page_slug: text('resolved_page_slug'),
	journey_first_utm_source: text('journey_first_utm_source'),
	journey_first_utm_medium: text('journey_first_utm_medium'),
	journey_first_utm_campaign: text('journey_first_utm_campaign'),
	journey_last_utm_source: text('journey_last_utm_source'),
	journey_last_utm_medium: text('journey_last_utm_medium'),
	journey_last_utm_campaign: text('journey_last_utm_campaign'),
	journey_first_seen_at: timestamp('journey_first_seen_at'),
	journey_last_seen_at: timestamp('journey_last_seen_at'),
	journey_attribution_model_version: text('journey_attribution_model_version'),
	campaign_visit_id: integer('campaign_visit_id'),
	action_visit_at: timestamp('action_visit_at'),
	action_visitor_identifier: text('action_visitor_identifier'),
	action_utm_source: text('action_utm_source'),
	action_utm_medium: text('action_utm_medium'),
	action_utm_campaign: text('action_utm_campaign'),
	action_utm_term: text('action_utm_term'),
	action_utm_content: text('action_utm_content'),
	action_referrer: text('action_referrer')
}).existing();

export const vw_booking_enriched = pgView('vw_booking_enriched', {
	booking_id: uuid('booking_id'),
	booking_type: booking_type('booking_type'),
	booking_status: booking_status('booking_status'),
	booking_created_at: timestamp('booking_created_at'),
	booking_updated_at: timestamp('booking_updated_at'),
	starts_at: timestamp('starts_at'),
	ends_at: timestamp('ends_at'),
	is_repeat_interaction: boolean('is_repeat_interaction'),
	email: text('email'),
	name: text('name'),
	company: text('company'),
	scope: text('scope'),
	journey_id: uuid('journey_id'),
	journey_current_stage: text('journey_current_stage'),
	journey_outcome: text('journey_outcome'),
	journey_campaign_id: integer('journey_campaign_id'),
	journey_campaign_name: text('journey_campaign_name'),
	journey_page_id: integer('journey_page_id'),
	journey_page_slug: text('journey_page_slug'),
	first_visit_id: integer('first_visit_id'),
	first_campaign_id: integer('first_campaign_id'),
	first_campaign_name: text('first_campaign_name'),
	first_page_id: integer('first_page_id'),
	first_page_slug: text('first_page_slug'),
	first_utm_source: text('first_utm_source'),
	first_utm_medium: text('first_utm_medium'),
	first_utm_campaign: text('first_utm_campaign'),
	first_referrer: text('first_referrer'),
	first_cta_key: text('first_cta_key'),
	first_seen_at: timestamp('first_seen_at'),
	last_visit_id: integer('last_visit_id'),
	last_campaign_id: integer('last_campaign_id'),
	last_campaign_name: text('last_campaign_name'),
	last_page_id: integer('last_page_id'),
	last_page_slug: text('last_page_slug'),
	last_utm_source: text('last_utm_source'),
	last_utm_medium: text('last_utm_medium'),
	last_utm_campaign: text('last_utm_campaign'),
	last_referrer: text('last_referrer'),
	last_cta_key: text('last_cta_key'),
	last_seen_at: timestamp('last_seen_at'),
	attribution_model_version: text('attribution_model_version'),
	first_touch_type: text('first_touch_type')
}).existing();

export const vw_funnel_daily = pgView('vw_funnel_daily', {
	report_date: timestamp('report_date'),
	visits: integer('visits'),
	unique_visitors: integer('unique_visitors'),
	journeys_created: integer('journeys_created'),
	identified_leads: integer('identified_leads'),
	inbound_messages: integer('inbound_messages'),
	booking_link_clicked: integer('booking_link_clicked'),
	bookings_completed: integer('bookings_completed'),
	visit_to_lead_rate: real('visit_to_lead_rate'),
	lead_to_booking_rate: real('lead_to_booking_rate'),
	visit_to_booking_rate: real('visit_to_booking_rate')
}).existing();

export const vw_direct_email_funnel_daily = pgView('vw_direct_email_funnel_daily', {
	report_date: timestamp('report_date'),
	visits: integer('visits'),
	direct_email_cta_clicks: integer('direct_email_cta_clicks'),
	alias_inbound_messages: integer('alias_inbound_messages'),
	direct_email_entries: integer('direct_email_entries'),
	email_first_touch_bookings: integer('email_first_touch_bookings'),
	visit_to_direct_email_rate: real('visit_to_direct_email_rate'),
	email_to_booking_rate: real('email_to_booking_rate')
}).existing();

export const vw_campaign_conversion_summary = pgView('vw_campaign_conversion_summary', {
	campaign_id: integer('campaign_id'),
	campaign_name: text('campaign_name'),
	visit_campaign_visits: integer('visit_campaign_visits'),
	journey_campaign_leads: integer('journey_campaign_leads'),
	first_touch_leads: integer('first_touch_leads'),
	first_touch_bookings: integer('first_touch_bookings'),
	visit_to_journey_lead_rate: real('visit_to_journey_lead_rate'),
	visit_to_first_touch_lead_rate: real('visit_to_first_touch_lead_rate'),
	first_touch_lead_to_booking_rate: real('first_touch_lead_to_booking_rate'),
	visit_to_first_touch_booking_rate: real('visit_to_first_touch_booking_rate')
}).existing();

export const vw_source_medium_performance = pgView('vw_source_medium_performance', {
	utm_source: text('utm_source'),
	utm_medium: text('utm_medium'),
	visit_touch_visits: integer('visit_touch_visits'),
	first_touch_leads: integer('first_touch_leads'),
	first_touch_bookings: integer('first_touch_bookings'),
	visit_to_first_touch_lead_rate: real('visit_to_first_touch_lead_rate'),
	first_touch_lead_to_booking_rate: real('first_touch_lead_to_booking_rate'),
	visit_to_first_touch_booking_rate: real('visit_to_first_touch_booking_rate')
}).existing();

export const vw_cta_performance = pgView('vw_cta_performance', {
	cta_key: text('cta_key'),
	cta_label: text('cta_label'),
	cta_section: text('cta_section'),
	cta_variant: text('cta_variant'),
	clicks: integer('clicks'),
	first_touch_leads: integer('first_touch_leads'),
	first_touch_bookings: integer('first_touch_bookings'),
	click_to_first_touch_lead_rate: real('click_to_first_touch_lead_rate'),
	click_to_first_touch_booking_rate: real('click_to_first_touch_booking_rate')
}).existing();

export const generation_jobs = pgTable('generation_jobs', {
	id: serial('id').primaryKey(),
	campaign_id: integer('campaign_id')
		.notNull()
		.references(() => campaigns.id),
	status: text('status').notNull().default('pending'), // pending, processing, completed, failed
	input_payload: jsonb('input_payload'),
	output_payload: jsonb('output_payload'),
	error_message: text('error_message'),
	created_at: timestamp('created_at').notNull().defaultNow(),
	completed_at: timestamp('completed_at')
});

export const campaign_ad_packages = pgTable('campaign_ad_packages', {
	id: serial('id').primaryKey(),
	campaign_id: integer('campaign_id')
		.notNull()
		.references(() => campaigns.id),
	version_number: integer('version_number').notNull().default(1),
	channel: text('channel').notNull().default('google_ads_search'),
	status: text('status').notNull().default('draft'),
	strategy_json: jsonb('strategy_json').notNull().default({}),
	created_at: timestamp('created_at').notNull().defaultNow(),
	updated_at: timestamp('updated_at').notNull().defaultNow()
});

export const campaign_ad_groups = pgTable('campaign_ad_groups', {
	id: serial('id').primaryKey(),
	ad_package_id: integer('ad_package_id')
		.notNull()
		.references(() => campaign_ad_packages.id),
	campaign_page_id: integer('campaign_page_id').references(() => campaign_pages.id),
	name: text('name').notNull(),
	intent_summary: text('intent_summary'),
	position: integer('position').notNull().default(0),
	created_at: timestamp('created_at').notNull().defaultNow(),
	updated_at: timestamp('updated_at').notNull().defaultNow()
});

export const campaign_keywords = pgTable('campaign_keywords', {
	id: serial('id').primaryKey(),
	ad_group_id: integer('ad_group_id')
		.notNull()
		.references(() => campaign_ad_groups.id),
	keyword_text: text('keyword_text').notNull(),
	match_type: text('match_type').notNull(),
	is_negative: boolean('is_negative').notNull().default(false),
	rationale: text('rationale'),
	position: integer('position').notNull().default(0),
	created_at: timestamp('created_at').notNull().defaultNow(),
	updated_at: timestamp('updated_at').notNull().defaultNow()
});

export const campaign_ads = pgTable('campaign_ads', {
	id: serial('id').primaryKey(),
	ad_group_id: integer('ad_group_id')
		.notNull()
		.references(() => campaign_ad_groups.id),
	ad_type: text('ad_type').notNull().default('responsive_search_ad'),
	headlines_json: jsonb('headlines_json').notNull().default([]),
	descriptions_json: jsonb('descriptions_json').notNull().default([]),
	path_1: text('path_1'),
	path_2: text('path_2'),
	created_at: timestamp('created_at').notNull().defaultNow(),
	updated_at: timestamp('updated_at').notNull().defaultNow()
});

export const lead_journeys = pgTable(
	'lead_journeys',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		campaign_id: integer('campaign_id').references(() => campaigns.id, { onDelete: 'set null' }),
		campaign_page_id: integer('campaign_page_id').references(() => campaign_pages.id, {
			onDelete: 'set null'
		}),
		first_visit_id: integer('first_visit_id').references(() => campaign_visits.id, {
			onDelete: 'set null'
		}),
		first_campaign_id: integer('first_campaign_id').references(() => campaigns.id, {
			onDelete: 'set null'
		}),
		first_page_id: integer('first_page_id').references(() => campaign_pages.id, {
			onDelete: 'set null'
		}),
		first_utm_source: text('first_utm_source'),
		first_utm_medium: text('first_utm_medium'),
		first_utm_campaign: text('first_utm_campaign'),
		first_referrer: text('first_referrer'),
		first_cta_key: text('first_cta_key'),
		first_seen_at: timestamp('first_seen_at'),
		last_visit_id: integer('last_visit_id').references(() => campaign_visits.id, {
			onDelete: 'set null'
		}),
		last_campaign_id: integer('last_campaign_id').references(() => campaigns.id, {
			onDelete: 'set null'
		}),
		last_page_id: integer('last_page_id').references(() => campaign_pages.id, {
			onDelete: 'set null'
		}),
		last_utm_source: text('last_utm_source'),
		last_utm_medium: text('last_utm_medium'),
		last_utm_campaign: text('last_utm_campaign'),
		last_referrer: text('last_referrer'),
		last_cta_key: text('last_cta_key'),
		last_seen_at: timestamp('last_seen_at'),
		attribution_model_version: text('attribution_model_version')
			.notNull()
			.default('journey_attribution_v1'),
		first_touch_type: text('first_touch_type').notNull(),
		first_touch_at: timestamp('first_touch_at').notNull().defaultNow(),
		contact_email: text('contact_email'),
		contact_name: text('contact_name'),
		current_stage: text('current_stage').notNull().default('new'),
		hubspot_contact_id: text('hubspot_contact_id'),
		hubspot_deal_id: text('hubspot_deal_id'),
		auto_response_sent_at: timestamp('auto_response_sent_at'),
		auto_response_message_id: uuid('auto_response_message_id').references(
			(): AnyPgColumn => lead_messages.id,
			{
				onDelete: 'set null'
			}
		),
		booking_link_invite_email_sent_at: timestamp('booking_link_invite_email_sent_at'),
		booking_link_invite_email_provider_message_id: text(
			'booking_link_invite_email_provider_message_id'
		),
		outcome: text('outcome'),
		created_at: timestamp('created_at').notNull().defaultNow(),
		updated_at: timestamp('updated_at').notNull().defaultNow()
	},
	(table) => ({
		journeyLookupIdx: index('lead_journeys_contact_campaign_updated_idx').on(
			table.contact_email,
			table.campaign_id,
			table.updated_at
		),
		journeyStageIdx: index('lead_journeys_stage_idx').on(table.current_stage)
	})
);

export const lead_events = pgTable(
	'lead_events',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		lead_journey_id: uuid('lead_journey_id').references(() => lead_journeys.id, {
			onDelete: 'set null'
		}),
		campaign_visit_id: integer('campaign_visit_id').references(() => campaign_visits.id, {
			onDelete: 'set null'
		}),
		campaign_id: integer('campaign_id').references(() => campaigns.id, { onDelete: 'set null' }),
		campaign_page_id: integer('campaign_page_id').references(() => campaign_pages.id, {
			onDelete: 'set null'
		}),
		event_type: text('event_type').notNull(),
		event_source: text('event_source').notNull(),
		event_payload: jsonb('event_payload').notNull().default({}),
		cta_key: text('cta_key'),
		cta_label: text('cta_label'),
		cta_section: text('cta_section'),
		cta_variant: text('cta_variant'),
		experiment_id: uuid('experiment_id').references((): AnyPgColumn => ab_experiments.id, {
			onDelete: 'set null'
		}),
		variant_id: uuid('variant_id').references((): AnyPgColumn => ab_variants.id, {
			onDelete: 'set null'
		}),
		session_id: text('session_id'),
		anonymous_id: text('anonymous_id'),
		occurred_at: timestamp('occurred_at').notNull().defaultNow()
	},
	(table) => ({
		nativeOutcomeIdx: index('lead_events_native_outcome_idx').on(
			table.event_type,
			table.occurred_at,
			table.lead_journey_id
		),
		eventJourneyOccurredIdx: index('lead_events_journey_occurred_idx').on(
			table.lead_journey_id,
			table.occurred_at
		),
		eventCampaignPageOccurredIdx: index('lead_events_campaign_page_occurred_idx').on(
			table.campaign_id,
			table.campaign_page_id,
			table.occurred_at
		),
		eventCampaignVisitIdx: index('lead_events_campaign_visit_id_idx').on(table.campaign_visit_id),
		eventSessionIdx: index('lead_events_session_idx').on(table.session_id),
		eventAnonymousIdx: index('lead_events_anonymous_idx').on(table.anonymous_id),
		experimentVariantEventIdx: index('lead_events_experiment_variant_event_idx').on(
			table.experiment_id,
			table.variant_id,
			table.event_type,
			table.occurred_at
		)
	})
);

export const booking_attribution_grants = pgTable(
	'booking_attribution_grants',
	{
		form_event_id: uuid('form_event_id')
			.primaryKey()
			.references(() => lead_events.id, { onDelete: 'cascade' }),
		campaign_visit_id: integer('campaign_visit_id')
			.notNull()
			.unique()
			.references(() => campaign_visits.id, { onDelete: 'cascade' }),
		consent_text: text('consent_text').notNull(),
		policy_version: text('policy_version').notNull(),
		evidence_ref: text('evidence_ref'),
		click_kind: text('click_kind').notNull(),
		click_id: text('click_id').notNull(),
		observed_at: timestamp('observed_at', { withTimezone: true }).notNull().defaultNow(),
		expires_at: timestamp('expires_at', { withTimezone: true }).notNull()
	},
	(t) => [index('booking_grants_expiry_idx').on(t.expires_at)]
).enableRLS();

// A minimal, time-limited snapshot of an explicit browser-reported Marketing choice.
// Missing rows mean unknown, not denial; this is not an authorization for advertising.
export const inquiry_opt_ins = pgTable(
	'inquiry_opt_ins',
	{
		form_event_id: uuid('form_event_id')
			.primaryKey()
			.references(() => lead_events.id, { onDelete: 'cascade' }),
		consent_text: text('consent_text').notNull(),
		observed_at: timestamp('observed_at', { withTimezone: true }).notNull().defaultNow(),
		click_kind: text('click_kind').notNull(),
		click_id: text('click_id').notNull(),
		delivery_status: text('delivery_status').notNull().default('pending'),
		request_id: text('request_id'),
		attempts: integer('attempts').notNull().default(0),
		next_attempt_at: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
		expires_at: timestamp('expires_at', { withTimezone: true }).notNull()
	},
	(table) => ({
		deliveryIdx: index('inquiry_delivery_idx').on(table.delivery_status, table.next_attempt_at),
		expiryIdx: index('inquiry_opt_ins_expiry_idx').on(table.expires_at)
	})
).enableRLS();

export const form_consent_evidence = pgTable(
	'form_consent_evidence',
	{
		form_event_id: uuid('form_event_id')
			.primaryKey()
			.references(() => lead_events.id, { onDelete: 'cascade' }),
		marketing_allowed: boolean('marketing_allowed').notNull(),
		policy_version: text('policy_version').notNull(),
		evidence_ref: text('evidence_ref').notNull(),
		observed_at: timestamp('observed_at', { withTimezone: true }).notNull().defaultNow(),
		expires_at: timestamp('expires_at', { withTimezone: true }).notNull()
	},
	(table) => ({ expiryIdx: index('form_consent_evidence_expiry_idx').on(table.expires_at) })
).enableRLS();

export const ab_experiments = pgTable(
	'ab_experiments',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		key: text('key').notNull(),
		name: text('name').notNull(),
		route_pattern: text('route_pattern').notNull(),
		status: text('status').notNull().default('draft'),
		goal_event: text('goal_event'),
		traffic_allocation: integer('traffic_allocation').notNull().default(100),
		started_at: timestamp('started_at', { withTimezone: true }),
		ended_at: timestamp('ended_at', { withTimezone: true }),
		created_at: timestamp('created_at').notNull().defaultNow(),
		updated_at: timestamp('updated_at').notNull().defaultNow()
	},
	(table) => ({
		keyUniqueIdx: uniqueIndex('ab_experiments_key_key').on(table.key),
		statusIdx: index('ab_experiments_status_idx').on(table.status)
	})
);

export const ab_variants = pgTable(
	'ab_variants',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		experiment_id: uuid('experiment_id')
			.notNull()
			.references(() => ab_experiments.id, { onDelete: 'cascade' }),
		key: text('key').notNull(),
		name: text('name').notNull(),
		weight: integer('weight').notNull().default(50),
		config: jsonb('config').notNull().default({}),
		is_control: boolean('is_control').notNull().default(false),
		created_at: timestamp('created_at').notNull().defaultNow()
	},
	(table) => ({
		experimentKeyUniqueIdx: uniqueIndex('ab_variants_experiment_id_key_key').on(
			table.experiment_id,
			table.key
		),
		experimentIdx: index('ab_variants_experiment_id_idx').on(table.experiment_id)
	})
);

export const ab_visitor_assignments = pgTable(
	'ab_visitor_assignments',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		experiment_id: uuid('experiment_id')
			.notNull()
			.references(() => ab_experiments.id, { onDelete: 'cascade' }),
		variant_id: uuid('variant_id')
			.notNull()
			.references(() => ab_variants.id, { onDelete: 'cascade' }),
		visitor_id: text('visitor_id').notNull(),
		assigned_at: timestamp('assigned_at').notNull().defaultNow()
	},
	(table) => ({
		experimentVisitorUniqueIdx: uniqueIndex('ab_visitor_assignments_experiment_visitor_key').on(
			table.experiment_id,
			table.visitor_id
		),
		experimentIdx: index('ab_visitor_assignments_experiment_idx').on(table.experiment_id),
		variantIdx: index('ab_visitor_assignments_variant_idx').on(table.variant_id)
	})
);

export const ab_events = pgTable(
	'ab_events',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		experiment_id: uuid('experiment_id').references(() => ab_experiments.id, {
			onDelete: 'set null'
		}),
		variant_id: uuid('variant_id').references(() => ab_variants.id, { onDelete: 'set null' }),
		campaign_page_id: integer('campaign_page_id').references(() => campaign_pages.id, {
			onDelete: 'set null'
		}),
		visitor_id: text('visitor_id'),
		session_id: text('session_id'),
		event_type: text('event_type').notNull(),
		route: text('route'),
		slug: text('slug'),
		metadata: jsonb('metadata').notNull().default({}),
		created_at: timestamp('created_at').notNull().defaultNow()
	},
	(table) => ({
		experimentVariantEventCreatedIdx: index('ab_events_experiment_variant_event_created_idx').on(
			table.experiment_id,
			table.variant_id,
			table.event_type,
			table.created_at
		),
		slugCreatedIdx: index('ab_events_slug_created_idx').on(table.slug, table.created_at),
		campaignPageCreatedIdx: index('ab_events_campaign_page_created_idx').on(
			table.campaign_page_id,
			table.created_at
		),
		visitorIdx: index('ab_events_visitor_idx').on(table.visitor_id)
	})
);

export const booking_links = pgTable(
	'booking_links',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		lead_journey_id: uuid('lead_journey_id').references((): AnyPgColumn => lead_journeys.id, {
			onDelete: 'cascade'
		}),
		campaign_id: integer('campaign_id').references(() => campaigns.id, { onDelete: 'cascade' }),
		token: text('token').notNull(),
		booking_type: booking_type('booking_type').notNull().default('lead'),
		expires_at: timestamp('expires_at').notNull(),
		clicked_at: timestamp('clicked_at'),
		booked_at: timestamp('booked_at'),
		metadata: jsonb('metadata'),
		created_at: timestamp('created_at').notNull().defaultNow(),
		updated_at: timestamp('updated_at').notNull().defaultNow()
	},
	(table) => ({
		tokenUniqueIdx: uniqueIndex('booking_links_token_key').on(table.token),
		expiresAtIdx: index('booking_links_expires_at_idx').on(table.expires_at)
	})
);

export const bookings = pgTable(
	'bookings',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		booking_type: booking_type('booking_type').notNull(),
		lead_journey_id: uuid('lead_journey_id').references((): AnyPgColumn => lead_journeys.id, {
			onDelete: 'set null'
		}),
		email: text('email').notNull(),
		name: text('name'),
		phone: text('phone'),
		company: text('company'),
		scope: text('scope').notNull(),
		status: booking_status('status').notNull().default('pending_calendar_sync'),
		starts_at: timestamp('starts_at').notNull(),
		ends_at: timestamp('ends_at').notNull(),
		google_calendar_event_id: text('google_calendar_event_id'),
		calendar_sync_error: text('calendar_sync_error'),
		booking_confirmation_email_sent_at: timestamp('booking_confirmation_email_sent_at'),
		booking_confirmation_email_provider_message_id: text(
			'booking_confirmation_email_provider_message_id'
		),
		reschedule_token: text('reschedule_token'),
		is_repeat_interaction: boolean('is_repeat_interaction').notNull().default(false),
		created_at: timestamp('created_at').notNull().defaultNow(),
		updated_at: timestamp('updated_at').notNull().defaultNow()
	},
	(table) => ({
		emailIdx: index('bookings_email_idx').on(table.email),
		leadJourneyIdx: index('bookings_lead_journey_id_idx').on(table.lead_journey_id),
		startsAtIdx: index('bookings_starts_at_idx').on(table.starts_at),
		rescheduleTokenUniqueIdx: uniqueIndex('bookings_reschedule_token_key').on(
			table.reschedule_token
		)
	})
);

export const booking_rules = pgTable(
	'booking_rules',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		booking_type: booking_type('booking_type').notNull(),
		advance_notice_minutes: integer('advance_notice_minutes').notNull(),
		slot_duration_minutes: integer('slot_duration_minutes').notNull(),
		slot_interval_minutes: integer('slot_interval_minutes').notNull(),
		is_enabled: boolean('is_enabled').notNull().default(true),
		created_at: timestamp('created_at').notNull().defaultNow(),
		updated_at: timestamp('updated_at').notNull().defaultNow()
	},
	(table) => ({
		bookingTypeUniqueIdx: uniqueIndex('booking_rules_booking_type_key').on(table.booking_type)
	})
);

export const booking_settings = pgTable('booking_settings', {
	id: uuid('id').defaultRandom().primaryKey(),
	is_paused: boolean('is_paused').notNull().default(false),
	pause_message: text('pause_message'),
	created_at: timestamp('created_at').notNull().defaultNow(),
	updated_at: timestamp('updated_at').notNull().defaultNow()
});

export const booking_reschedules = pgTable(
	'booking_reschedules',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		booking_id: uuid('booking_id')
			.notNull()
			.references(() => bookings.id, { onDelete: 'cascade' }),
		old_starts_at: timestamp('old_starts_at').notNull(),
		old_ends_at: timestamp('old_ends_at').notNull(),
		new_starts_at: timestamp('new_starts_at').notNull(),
		new_ends_at: timestamp('new_ends_at').notNull(),
		changed_by: booking_reschedule_actor('changed_by').notNull(),
		changed_at: timestamp('changed_at').notNull().defaultNow()
	},
	(table) => ({
		bookingIdIdx: index('booking_reschedules_booking_id_idx').on(table.booking_id),
		changedAtIdx: index('booking_reschedules_changed_at_idx').on(table.changed_at)
	})
);

export const mailbox_cursors = pgTable(
	'mailbox_cursors',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		gmail_user: text('gmail_user').notNull(),
		last_processed_history_id: text('last_processed_history_id').notNull(),
		watch_expiration: timestamp('watch_expiration').notNull(),
		last_watch_renewed_at: timestamp('last_watch_renewed_at'),
		last_push_received_at: timestamp('last_push_received_at'),
		last_sync_at: timestamp('last_sync_at'),
		sync_status: text('sync_status').notNull().default('idle'),
		created_at: timestamp('created_at').notNull().defaultNow(),
		updated_at: timestamp('updated_at').notNull().defaultNow()
	},
	(table) => ({
		gmailUserUniqueIdx: uniqueIndex('mailbox_cursors_gmail_user_key').on(table.gmail_user)
	})
);

export const lead_messages = pgTable(
	'lead_messages',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		lead_journey_id: uuid('lead_journey_id')
			.notNull()
			.references(() => lead_journeys.id, { onDelete: 'cascade' }),
		direction: text('direction').notNull(),
		provider: text('provider').notNull().default('gmail'),
		provider_message_id: text('provider_message_id').notNull(),
		provider_thread_id: text('provider_thread_id').notNull(),
		from_email: text('from_email').notNull(),
		to_email: text('to_email').notNull(),
		subject: text('subject').notNull(),
		body_text: text('body_text').notNull(),
		body_html: text('body_html'),
		classification: text('classification'),
		classification_confidence: real('classification_confidence'),
		auto_response_decision: text('auto_response_decision'),
		auto_response_sent_at: timestamp('auto_response_sent_at'),
		received_at: timestamp('received_at'),
		sent_at: timestamp('sent_at'),
		raw_metadata: jsonb('raw_metadata').notNull().default({}),
		created_at: timestamp('created_at').notNull().defaultNow(),
		updated_at: timestamp('updated_at').notNull().defaultNow()
	},
	(table) => ({
		providerMessageUniqueIdx: uniqueIndex('lead_messages_provider_message_id_key').on(
			table.provider_message_id
		),
		journeyIdx: index('lead_messages_lead_journey_id_idx').on(table.lead_journey_id),
		threadIdx: index('lead_messages_provider_thread_id_idx').on(table.provider_thread_id),
		receivedAtIdx: index('lead_messages_received_at_idx').on(table.received_at),
		sentAtIdx: index('lead_messages_sent_at_idx').on(table.sent_at)
	})
);

export const public_api_rate_limits = pgTable(
	'public_api_rate_limits',
	{
		id: serial('id').primaryKey(),
		token_fingerprint: text('token_fingerprint').notNull(),
		window_name: text('window_name').notNull(),
		window_start: timestamp('window_start').notNull(),
		request_count: integer('request_count').notNull().default(0),
		created_at: timestamp('created_at').notNull().defaultNow(),
		updated_at: timestamp('updated_at').notNull().defaultNow()
	},
	(table) => ({
		windowUniqueIdx: uniqueIndex('public_api_rate_limits_window_unique_idx').on(
			table.token_fingerprint,
			table.window_name,
			table.window_start
		),
		windowStartIdx: index('public_api_rate_limits_window_start_idx').on(table.window_start)
	})
);

export const prompts = pgTable('prompts', {
	id: serial('id').primaryKey(),
	name: text('name').notNull(),
	purpose: text('purpose').notNull(),
	audience: text('audience').notNull(),
	format: text('format').notNull(),
	topic: text('topic').notNull().default(''),
	model: text('model').notNull(),
	system_prompt: text('system_prompt').notNull(),
	user_prompt_template: text('user_prompt_template').notNull(),
	metadata: jsonb('metadata'),
	is_active: boolean('is_active').notNull().default(true),
	created_at: timestamp('created_at').notNull().defaultNow(),
	updated_at: timestamp('updated_at').notNull().defaultNow()
});

export const logos = pgTable(
	'logos',
	{
		id: text('id').primaryKey(),
		name: text('name').notNull(),
		logo_url: text('logo_url').notNull(),
		logo_bucket: text('logo_bucket'),
		logo_path: text('logo_path'),
		logo_alt: text('logo_alt').notNull(),
		is_active: boolean('is_active').notNull().default(true),
		priority: integer('priority').notNull().default(100),
		created_at: timestamp('created_at').notNull().defaultNow(),
		updated_at: timestamp('updated_at').notNull().defaultNow()
	},
	(table) => ({
		activeIdx: index('logos_active_idx').on(table.is_active),
		priorityIdx: index('logos_priority_idx').on(table.priority)
	})
);

export const keynotes = pgTable(
	'keynotes',
	{
		id: text('id').primaryKey(),
		keynote_title: text('keynote_title').notNull(),
		theme: text('theme'),
		audience: text('audience'),
		language: text('language'),
		subtitle: text('subtitle'),
		moderation: text('moderation'),
		keynote_long: text('keynote_long'),
		keynote_short: text('keynote_short'),
		status: keynote_status('status').notNull().default('draft'),
		speaker: text('speaker'),
		video_script: text('video_script'),
		image_url: text('image_url').notNull(),
		image_bucket: text('image_bucket'),
		image_path: text('image_path'),
		image_alt: text('image_alt').notNull(),
		is_active: boolean('is_active').notNull().default(true),
		created_at: timestamp('created_at').notNull().defaultNow(),
		updated_at: timestamp('updated_at').notNull().defaultNow()
	},
	(table) => ({
		activeIdx: index('keynotes_active_idx').on(table.is_active)
	})
);

export const media_assets = pgTable(
	'media_assets',
	{
		id: text('id').primaryKey(),
		kind: text('kind').notNull(),
		title: text('title').notNull(),
		description: text('description').notNull(),
		usage_notes: text('usage_notes').notNull(),
		avoid_notes: text('avoid_notes'),
		primary_url: text('primary_url').notNull(),
		thumbnail_url: text('thumbnail_url'),
		thumbnail_alt: text('thumbnail_alt'),
		subject_position: jsonb('subject_position'),
		subject_facing: text('subject_facing'),
		section_types: text('section_types')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		topics: text('topics')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		audiences: text('audiences')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		formats: text('formats')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		intent_tags: text('intent_tags')
			.array()
			.notNull()
			.default(sql`'{}'::text[]`),
		is_active: boolean('is_active').notNull().default(true),
		priority: integer('priority').notNull().default(100),
		created_at: timestamp('created_at').notNull().defaultNow(),
		updated_at: timestamp('updated_at').notNull().defaultNow()
	},
	(table) => ({
		activeIdx: index('media_assets_active_idx').on(table.is_active),
		priorityIdx: index('media_assets_priority_idx').on(table.priority),
		kindIdx: index('media_assets_kind_idx').on(table.kind)
	})
);

export const landing_page_asset_sets = pgTable(
	'landing_page_asset_sets',
	{
		id: serial('id').primaryKey(),
		asset_key: text('asset_key').notNull(),
		assets_json: jsonb('assets_json').notNull(),
		is_active: boolean('is_active').notNull().default(true),
		created_at: timestamp('created_at').notNull().defaultNow(),
		updated_at: timestamp('updated_at').notNull().defaultNow()
	},
	(table) => ({
		assetKeyUniqueIdx: uniqueIndex('landing_page_asset_sets_asset_key_key').on(table.asset_key),
		activeSetIdx: uniqueIndex('landing_page_asset_sets_single_active_idx')
			.on(table.is_active)
			.where(sql`${table.is_active} = true`)
	})
);

// Keep the old task table for now (can be removed later)
export const task = pgTable('task', {
	id: serial('id').primaryKey(),
	title: text('title').notNull(),
	priority: integer('priority').notNull().default(1)
});

// Temporarily commented out until auth schema is generated
// export * from './auth.schema';

// Runtime measurement and CRM delivery share identifiers, not browser-authored credentials.
export const campaign_tracking = pgTable('campaign_tracking', {
	campaign_id: integer('campaign_id')
		.primaryKey()
		.references(() => campaigns.id, { onDelete: 'cascade' }),
	config: jsonb('config').notNull(),
	updated_at: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});
export const ad_clicks = pgTable(
	'ad_clicks',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		visitor_id: text('visitor_id').notNull(),
		campaign_id: integer('campaign_id')
			.notNull()
			.references(() => campaigns.id),
		campaign_page_id: integer('campaign_page_id')
			.notNull()
			.references(() => campaign_pages.id),
		kind: text('kind').notNull(),
		click_id: text('click_id').notNull(),
		captured_at: timestamp('captured_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		uniqueIndex('ad_clicks_visitor_click_idx').on(t.visitor_id, t.kind, t.click_id),
		index('ad_clicks_visitor_time_idx').on(t.visitor_id, t.captured_at)
	]
);
export const tracking_events = pgTable(
	'tracking_events',
	{
		id: uuid('id').primaryKey(),
		campaign_id: integer('campaign_id')
			.notNull()
			.references(() => campaigns.id),
		campaign_page_id: integer('campaign_page_id').references(() => campaign_pages.id),
		campaign_visit_id: integer('campaign_visit_id').references(() => campaign_visits.id),
		lead_journey_id: uuid('lead_journey_id').references(() => lead_journeys.id),
		event_name: text('event_name').notNull(),
		source: text('source').notNull(),
		action: text('action'),
		section: text('section'),
		payload: jsonb('payload').notNull(),
		occurred_at: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		index('tracking_events_visit_time_idx').on(t.campaign_visit_id, t.occurred_at),
		index('tracking_events_journey_time_idx').on(t.lead_journey_id, t.occurred_at)
	]
);
export const conversion_deliveries = pgTable(
	'conversion_deliveries',
	{
		id: uuid('id').defaultRandom().primaryKey(),
		event_id: uuid('event_id')
			.notNull()
			.references(() => tracking_events.id),
		click_captured_at: timestamp('click_captured_at', { withTimezone: true }),
		request_key: text('request_key').notNull().unique(),
		payload_hash: text('payload_hash').notNull(),
		request_payload: jsonb('request_payload').notNull(),
		status: text('status').notNull().default('pending'),
		attempts: integer('attempts').notNull().default(0),
		next_attempt_at: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
		google_request_id: text('google_request_id'),
		last_error: text('last_error'),
		updated_at: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [index('conversion_deliveries_pending_idx').on(t.status, t.next_attempt_at)]
);

// Explicit capture provenance; never reconstruct this relationship from company/IP data.
export const visit_ad_clicks = pgTable(
	'visit_ad_clicks',
	{
		campaign_visit_id: integer('campaign_visit_id')
			.notNull()
			.references(() => campaign_visits.id, { onDelete: 'cascade' }),
		ad_click_id: uuid('ad_click_id')
			.notNull()
			.references(() => ad_clicks.id, { onDelete: 'cascade' }),
		observed_at: timestamp('observed_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [
		primaryKey({ columns: [t.campaign_visit_id, t.ad_click_id] }),
		index('visit_ad_clicks_click_idx').on(t.ad_click_id)
	]
);

export const visit_ad_consent = pgTable('visit_ad_consent', {
	campaign_visit_id: integer('campaign_visit_id')
		.primaryKey()
		.references(() => campaign_visits.id, { onDelete: 'cascade' }),
	ad_user_data: text('ad_user_data').notNull(),
	evidence_ref: text('evidence_ref').notNull(),
	policy_version: text('policy_version').notNull(),
	expires_at: timestamp('expires_at', { withTimezone: true }),
	recorded_at: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow()
});

export const engagement_wins = pgTable(
	'engagement_wins',
	{
		journey_id: uuid('journey_id')
			.primaryKey()
			.references(() => lead_journeys.id, { onDelete: 'cascade' }),
		form_event_id: uuid('form_event_id')
			.notNull()
			.unique()
			.references(() => lead_events.id, { onDelete: 'cascade' }),
		won_on: date('won_on').notNull(),
		amount_cents: integer('amount_cents').notNull(),
		recorded_by: uuid('recorded_by').notNull(),
		recorded_at: timestamp('recorded_at', { withTimezone: true }).notNull().defaultNow()
	},
	(t) => [check('engagement_positive_value', sql`${t.amount_cents} > 0`)]
).enableRLS();
