import { env } from '$env/dynamic/private';
import { and, eq, gt, gte, lte, inArray, asc, sql } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { inquiry_opt_ins as opt, lead_events, campaign_tracking } from '$lib/server/db/schema';
import { inquiryOptInSchema, trackingConfigSchema } from '$lib/tracking/contract';
import {
	googleConfigured,
	ingestConversion,
	conversionStatus,
	GoogleDeliveryError
} from './google';

// Dedicated action "Inquiry – form opt-in". Never read the lead payload or contact fields.
export async function processInquiryConversions() {
	const accountId = env.INQUIRY_ADS_CUSTOMER_ID;
	const actionId = env.INQUIRY_ADS_ACTION_ID;
	const start = Date.parse(env.INQUIRY_ADS_START_AT ?? '');
	if (
		accountId !== '2354667197' ||
		!actionId ||
		!/^[1-9][0-9]*$/.test(actionId) ||
		!Number.isFinite(start) ||
		!googleConfigured()
	)
		return { processed: 0 };
	const now = new Date();
	const eligible = and(
		inArray(opt.delivery_status, ['pending', 'accepted']),
		gte(opt.observed_at, new Date(start)),
		gt(opt.expires_at, now),
		lte(opt.next_attempt_at, now)
	);
	const rows = await db
		.select({ id: opt.form_event_id, config: campaign_tracking.config })
		.from(opt)
		.innerJoin(lead_events, eq(lead_events.id, opt.form_event_id))
		.leftJoin(campaign_tracking, eq(campaign_tracking.campaign_id, lead_events.campaign_id))
		.where(
			and(
				eligible,
				eq(lead_events.event_type, 'form_submitted'),
				eq(lead_events.event_source, 'sveltekit.artifact_lead_intake')
			)
		)
		.orderBy(asc(opt.next_attempt_at))
		.limit(4);
	let processed = 0;
	await Promise.all(
		rows.map(async ({ id, config }) => {
			const lease = new Date(Date.now() + 120000);
			const [row] = await db
				.update(opt)
				.set({ next_attempt_at: lease, attempts: sql`${opt.attempts}+1` })
				.where(and(eligible, eq(opt.form_event_id, id)))
				.returning();
			if (!row) return;
			const finish = async (status: string, requestId = row.request_id) => {
				await db
					.update(opt)
					.set({
						delivery_status: status,
						request_id: requestId,
						next_attempt_at: new Date(Date.now() + 300000)
					})
					.where(and(eq(opt.form_event_id, id), eq(opt.next_attempt_at, lease)));
			};
			const policy = trackingConfigSchema.safeParse(config);
			const choice = inquiryOptInSchema.safeParse({
				text: row.consent_text,
				kind: row.click_kind,
				clickId: row.click_id
			});
			if (
				!row.request_id &&
				(!policy.success ||
					!policy.data.inquiryOptIn ||
					policy.data.mappings.some((m) => m.event === 'form_submit') ||
					!choice.success)
			)
				return finish('blocked');
			processed++;
			try {
				if (row.request_id) {
					const result = await conversionStatus(row.request_id);
					return finish(result.status);
				}
				if (!choice.success) return finish('blocked');
				const login = env.GOOGLE_DATA_MANAGER_LOGIN_ACCOUNT_ID;
				const requestId = await ingestConversion({
					destinations: [
						{
							operatingAccount: { accountType: 'GOOGLE_ADS', accountId },
							...(login ? { loginAccount: { accountType: 'GOOGLE_ADS', accountId: login } } : {}),
							productDestinationId: actionId
						}
					],
					events: [
						{
							transactionId: id,
							eventSource: 'WEB',
							eventTimestamp: row.observed_at.toISOString(),
							adIdentifiers: { [choice.data.kind]: choice.data.clickId },
							consent: { adUserData: 'CONSENT_GRANTED', adPersonalization: 'CONSENT_DENIED' }
						}
					]
				});
				return finish('accepted', requestId);
			} catch (error) {
				const permanent = error instanceof GoogleDeliveryError && !error.retryable;
				return finish(permanent || row.attempts >= 12 ? 'failed' : row.delivery_status);
			}
		})
	);
	return { processed };
}
