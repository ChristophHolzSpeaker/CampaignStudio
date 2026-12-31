import { and, eq, gt, lte, isNotNull, or, isNull, desc } from 'drizzle-orm';
import { db } from '$lib/server/db';
import {
	booking_attribution_grants as grants,
	campaign_visits,
	lead_events
} from '$lib/server/db/schema';
import {
	inquiryConsentText,
	type bookingOptInSchema,
	type TrackingConfig
} from '$lib/tracking/contract';
import type { z } from 'zod';

import { manualDestination } from '$lib/tracking/manual-outcomes';
export const bookingWindowMs = 90 * 86400000;
export function qualifiedInquiryMapping(
	name: string,
	mapping: TrackingConfig['mappings'][number] | undefined
) {
	return (
		// Only a human qualification of this inquiry may use the form permission.
		name === 'lead_marked_eligible' &&
		mapping?.channel === 'offline' &&
		!mapping.action &&
		mapping.customerId === manualDestination.customerId &&
		mapping.conversionActionId === manualDestination.conversionActionId
	);
}

// Only the receipt-verified landing visit is eligible. Never choose a recent cookie match.
export async function saveBookingGrant(input: {
	visitId: number;
	formEventId: string;
	pageId: number;
	campaignId: number;
	choice: z.infer<typeof bookingOptInSchema>;
	policyVersion: string;
	evidenceRef?: string;
}) {
	const { visitId, formEventId, pageId, campaignId, choice } = input;
	return db.transaction(async (tx) => {
		const [visit] = await tx
			.select({ at: campaign_visits.visited_at })
			.from(campaign_visits)
			.where(
				and(
					eq(campaign_visits.id, visitId),
					eq(campaign_visits.campaign_page_id, pageId),
					eq(campaign_visits.campaign_id, campaignId)
				)
			)
			.limit(1);
		if (!visit) return false;
		const expires = new Date(visit.at.getTime() + bookingWindowMs);
		if (expires.getTime() <= Date.now()) return false;
		const [form] = await tx
			.update(lead_events)
			.set({ campaign_visit_id: visitId })
			.where(
				and(
					eq(lead_events.id, formEventId),
					eq(lead_events.campaign_id, campaignId),
					eq(lead_events.campaign_page_id, pageId),
					eq(lead_events.event_type, 'form_submitted'),
					eq(lead_events.event_source, 'sveltekit.artifact_lead_intake'),
					isNotNull(lead_events.lead_journey_id),
					or(isNull(lead_events.campaign_visit_id), eq(lead_events.campaign_visit_id, visitId))
				)
			)
			.returning({ id: lead_events.id });
		if (!form) return false;
		const [saved] = await tx
			.insert(grants)
			.values({
				form_event_id: form.id,
				campaign_visit_id: visitId,
				consent_text: choice.text,
				policy_version: input.policyVersion,
				evidence_ref: input.evidenceRef,
				click_kind: choice.kind,
				click_id: choice.clickId,
				expires_at: expires
			})
			.onConflictDoNothing()
			.returning({ id: grants.form_event_id });
		return !!saved;
	});
}

function matchingForms(before: Date) {
	return and(
		eq(lead_events.event_type, 'form_submitted'),
		eq(lead_events.event_source, 'sveltekit.artifact_lead_intake'),
		isNotNull(lead_events.lead_journey_id),
		eq(lead_events.campaign_visit_id, grants.campaign_visit_id),
		eq(lead_events.campaign_id, campaign_visits.campaign_id),
		eq(lead_events.campaign_page_id, campaign_visits.campaign_page_id),
		eq(grants.consent_text, inquiryConsentText),
		lte(grants.observed_at, before),
		gt(grants.expires_at, new Date(Math.max(Date.now(), before.getTime())))
	);
}

export async function bookingGrant(visitId: number, before: Date, config: TrackingConfig) {
	if (!config.inquiryOptIn) return null;
	const [row] = await db
		.select({
			grant: grants,
			capturedAt: campaign_visits.visited_at,
			journeyId: lead_events.lead_journey_id
		})
		.from(grants)
		.innerJoin(lead_events, eq(lead_events.id, grants.form_event_id))
		.innerJoin(campaign_visits, eq(campaign_visits.id, grants.campaign_visit_id))
		.where(
			and(
				eq(grants.campaign_visit_id, visitId),
				eq(grants.policy_version, config.consent.policyVersion),
				matchingForms(before)
			)
		);
	if (!row || row.capturedAt.getTime() + bookingWindowMs <= Date.now()) return null;
	return row;
}

// The CRM can follow the original form to the exact-visit endpoint even after later visits.
export function journeyBookingGrants(journeyId: string) {
	return db
		.select({
			visitId: grants.campaign_visit_id,
			formEventId: grants.form_event_id,
			capturedAt: campaign_visits.visited_at,
			consentedAt: grants.observed_at,
			expiresAt: grants.expires_at
		})
		.from(grants)
		.innerJoin(lead_events, eq(lead_events.id, grants.form_event_id))
		.innerJoin(campaign_visits, eq(campaign_visits.id, grants.campaign_visit_id))
		.where(and(eq(lead_events.lead_journey_id, journeyId), matchingForms(new Date())))
		.orderBy(desc(grants.observed_at));
}
