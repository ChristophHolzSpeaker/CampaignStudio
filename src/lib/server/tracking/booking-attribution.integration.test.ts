import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { eq, inArray } from 'drizzle-orm';
vi.mock('$env/dynamic/private', () => ({
	env: {
		DATABASE_URL:
			process.env.CS_TEST_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:54322/postgres',
		ARTIFACT_PREVIEW_TOKEN_SECRET: 'test-only',
		CRM_WRITE_API_TOKEN: 'test',
		CRON_SECRET: 'test'
	}
}));
vi.mock('./google', () => ({
	googleConfigured: () => true,
	ingestConversion: vi.fn(async () => 'request'),
	conversionStatus: vi.fn(),
	GoogleDeliveryError: class extends Error {}
}));
vi.mock('$lib/server/bookings', () => ({
	classifyLeadBookingIntent: async () => null,
	isLeadBookingIntentApproved: () => false
}));
vi.mock('$lib/server/bookings/woody-email-service', () => ({
	sendBookingLinkInviteEmailForLeadSubmission: vi.fn()
}));
vi.mock('$lib/server/notifications/booking-form-submission', () => ({
	notifyBookingFormSubmission: vi.fn()
}));
vi.mock('$lib/server/runtime/http', () => ({
	enforceSameOrigin: () => null,
	enforceRuntimeRateLimit: async () => null,
	readLimitedJson: (r: Request) => r.json()
}));
const page = vi.hoisted(() => vi.fn());
vi.mock('$lib/server/artifacts/repository', () => ({ getPublishedArtifactPageById: page }));
import { POST as visit } from '../../../routes/api/runtime/v1/visits/+server';
import { POST as submit } from '../../../routes/api/runtime/v1/forms/lead-intake/+server';
import { inquiryConsentText } from '$lib/tracking/contract';
import { db } from '$lib/server/db';
import {
	campaigns,
	campaign_pages,
	campaign_visits,
	lead_events,
	lead_journeys,
	campaign_tracking,
	tracking_events,
	conversion_deliveries,
	page_artifacts,
	inquiry_opt_ins,
	booking_attribution_grants as grants
} from '$lib/server/db/schema';
import { getVisitTracking, recordVisitConsent } from './visits';
import { processConversions, recordVisitOutcome } from './outcomes';
import { ingestConversion } from './google';
import { journeyBookingGrants, bookingWindowMs } from './booking-attribution';
import { recordWin, localDay, journeyInquiries, revenueBySource } from '../leads/revenue';
import { journeyClicks } from './attribution';
import { purgeExpiredFormConsentEvidence } from './form-consent-evidence';

describe.runIf(Boolean(process.env.CS_TEST_DATABASE_URL))(
	'manual inquiry qualification after banner denial',
	() => {
		let id: number, pid: number, vid: number, slug: string, receipt: string;
		const visitor = crypto.randomUUID();
		const evidenceRef = 'cs:' + crypto.randomUUID();
		const policyVersion = 'cs-consent-v1';
		const request = (body: object) =>
			({
				url: new URL('https://example.org'),
				request: new Request('https://example.org', {
					method: 'POST',
					body: JSON.stringify({ campaignPageId: pid, ...body })
				}),
				cookies: {
					get: (k: string) =>
						k === 'cs_consent'
							? JSON.stringify({
									statistics: false,
									marketing: false,
									personalization: false,
									policyVersion,
									evidenceRef,
									expiresAt: Date.now() + 86400000
								})
							: undefined
				}
			}) as never;
		const decline = (ref: string) =>
			recordVisitConsent(
				vid,
				{
					adUserDataConsent: 'DENIED',
					policyVersion,
					evidenceRef: ref,
					expiresAt: new Date(Date.now() + 86400000).toISOString()
				},
				{ visitorIdentifier: visitor, campaignPageId: pid }
			);
		const query = { name: 'lead_marked_eligible' };
		const qualify = () => ({
			...query,
			externalEventId: 'qualified:example',
			occurredAt: new Date().toISOString(),

			adUserDataConsent: 'GRANTED' as const
		});
		const form = async (clickId = 'original') => {
			const response = await submit(
				request({
					fields: { email: 'test@example.org', scope: 'Private notes' },
					bookingOptIn: clickId
						? { receipt, kind: 'gclid', clickId, text: inquiryConsentText }
						: undefined
				})
			);
			expect(response.status).toBe(200);
			const [event] = (
				await db.select().from(lead_events).where(eq(lead_events.campaign_id, id))
			).filter((e) => e.event_type === 'form_submitted');
			return event;
		};
		beforeEach(async () => {
			if (!['localhost', '127.0.0.1'].includes(new URL(process.env.CS_TEST_DATABASE_URL!).hostname))
				throw Error('Local database required');
			vi.mocked(ingestConversion).mockClear();
			slug = 'booking-' + crypto.randomUUID();
			const [c] = await db
				.insert(campaigns)
				.values({
					name: slug,
					audience: 'test',
					format: 'test',
					topic: 'test',
					language: 'de',
					geography: 'AT',
					status: 'published'
				})
				.returning();
			id = c.id;
			const [p] = await db
				.insert(campaign_pages)
				.values({ campaign_id: id, slug, is_published: true, renderer_type: 'artifact' })
				.returning();
			pid = p.id;
			await db.insert(page_artifacts).values({
				campaign_page_id: pid,
				source_bucket: 'test',
				source_path: slug,
				asset_bucket: 'test',
				asset_prefix: slug,
				manifest_json: {},
				content_sha256: 'a'.repeat(64),
				runtime_version: 'v10'
			});
			page.mockResolvedValue({
				versionNumber: 1,
				campaignId: id,
				campaignPageId: pid,
				slug,
				runtimeVersion: 'v10'
			});
			await db.insert(campaign_tracking).values({
				campaign_id: id,
				config: {
					inquiryOptIn: true,
					mappings: [
						{
							event: 'form_submit',
							channel: 'browser',
							conversionId: 'AW-840680754',
							conversionLabel: 'test'
						}
					]
				}
			});
			const result = await visit(
				request({ baselineOnly: true, pageUrl: '/' + slug + '?gclid=original' })
			);
			const data = (await result.json()).data;
			vid = data.visitId;
			receipt = data.bookingReceipt;
			expect(receipt).toBeTruthy();
		});
		afterEach(async () => {
			vi.useRealTimers();
			if (!id) return;
			await db
				.delete(conversion_deliveries)
				.where(
					inArray(
						conversion_deliveries.event_id,
						db
							.select({ id: tracking_events.id })
							.from(tracking_events)
							.where(eq(tracking_events.campaign_id, id))
					)
				);
			for (const t of [tracking_events, lead_events, lead_journeys, campaign_visits])
				await db.delete(t).where(eq(t.campaign_id, id));
			await db.delete(campaign_pages).where(eq(campaign_pages.id, pid));
			await db.delete(campaigns).where(eq(campaigns.id, id));
		});
		it('preserves the first inquiry through a second landing and credits exactly one won engagement without an Ads upload', async () => {
			const campaign = String(pid);
			const send = async (creative: string) =>
				submit(
					request({
						fields: { email: 'internal@example.org', scope: 'Keynote request' },
						landingLabels: { campaign, creative }
					})
				);
			expect((await send('101')).status).toBe(200);
			const [journey] = await db
				.select()
				.from(lead_journeys)
				.where(eq(lead_journeys.campaign_id, id));
			const [first] = await journeyInquiries(journey.id);
			expect(first.source).toEqual({
				campaignId: id,
				pageId: pid,
				version: 1,
				slug,
				campaign,
				creative: '101',
				evidence: 'landing'
			});
			await db.update(campaign_pages).set({ version_number: 2 }).where(eq(campaign_pages.id, pid));
			page.mockResolvedValue({
				versionNumber: 2,
				campaignId: id,
				campaignPageId: pid,
				slug,
				runtimeVersion: 'v10'
			});
			expect((await send('202')).status).toBe(200);
			const inquiries = await journeyInquiries(journey.id);
			expect(inquiries).toHaveLength(2);
			const second = inquiries.find((i) => i.id !== first.id)!;
			expect(second.source).toMatchObject({ version: 2, creative: '202' });
			const operator = crypto.randomUUID();
			const sale = {
				journeyId: journey.id,
				formId: first.id,
				amount: '12000,39',
				wonOn: localDay()
			};
			expect(await recordWin({ ...sale, formId: crypto.randomUUID() }, operator)).toBe('missing');
			expect(await recordWin({ ...sale, amount: '0' }, operator)).toBe('invalid');
			expect(await recordWin({ ...sale, wonOn: '2000-01-01' }, operator)).toBe('date');
			expect(await recordWin({ ...sale, wonOn: '2099-01-01' }, operator)).toBe('date');
			expect(await Promise.all([recordWin(sale, operator), recordWin(sale, operator)])).toEqual([
				'saved',
				'saved'
			]);
			expect(await recordWin({ ...sale, formId: second.id }, operator)).toBe('conflict');
			const report = (await revenueBySource()).filter((row) => row.studio === String(id));
			expect(report).toMatchObject([
				{ campaign, creative: '101', version: '1', inquiries: 1, won: 1, cents: 1200039 },
				{ campaign, creative: '202', version: '2', inquiries: 1, won: 0, cents: 0 }
			]);
			expect((await journeyInquiries(journey.id)).find((i) => i.id === first.id)?.amountCents).toBe(
				1200039
			);
			expect(
				(await db.select().from(lead_journeys).where(eq(lead_journeys.id, journey.id)))[0]
					.current_stage
			).toBe('won');
			expect(await journeyBookingGrants(journey.id)).toEqual([]);
			expect(
				await db.select().from(tracking_events).where(eq(tracking_events.campaign_id, id))
			).toEqual([]);
			expect(ingestConversion).not.toHaveBeenCalled();
		});
		it('keeps a win without usable ad metadata visible as unknown', async () => {
			const event = await form('');
			const journeyId = event.lead_journey_id!;
			expect(
				await recordWin(
					{ journeyId, formId: event.id, amount: '99.95', wonOn: localDay() },
					crypto.randomUUID()
				)
			).toBe('saved');
			expect((await revenueBySource()).find((r) => r.studio === String(id))).toMatchObject({
				campaign: null,
				creative: null,
				won: 1,
				cents: 9995
			});
		});
		it('counts a manually confirmed request immediately, without a sale, company lookup or revenue upload', async () => {
			const event = await form();
			const [grant] = await db.select().from(grants).where(eq(grants.form_event_id, event.id));
			expect(grant.consent_text).toBe(
				'Ja, ich helfe Christoph Holz. Google darf diese Anfrage mitzählen.'
			);
			expect((await getVisitTracking(vid, query))?.deliveries).toEqual([]);
			for (const name of [
				'company_identified',
				'booking_calendar_confirmed',
				'engagement_won',
				'form_submit'
			]) {
				const result = await getVisitTracking(vid, { name });
				expect(result?.bookingAttribution).toBeNull();
				expect(result?.readiness.ready).toBe(false);
			}
			expect(
				(await getVisitTracking(vid, { ...query, action: 'signed_contract' }))?.readiness.ready
			).toBe(false);
			const input = qualify();
			const delivery = await recordVisitOutcome(vid, { ...input, value: 5400, currency: 'EUR' });
			expect(delivery.status).toBe('pending');
			await processConversions([delivery.id]);
			expect(ingestConversion).toHaveBeenCalledTimes(1);
			const payload = vi.mocked(ingestConversion).mock.calls[0][0];
			expect(payload).toMatchObject({
				destinations: [{ productDestinationId: '7755799338' }],
				events: [{ eventTimestamp: input.occurredAt, adIdentifiers: { gclid: 'original' } }]
			});
			expect(JSON.stringify(payload)).not.toMatch(
				/conversionValue|currency|example.org|Private notes/
			);
			expect(
				(
					await db.select().from(lead_journeys).where(eq(lead_journeys.id, event.lead_journey_id!))
				)[0].current_stage
			).toBe('new');
		});
		it('links a cookieless form to the original visit, survives a later visit and sends once on day 89', async () => {
			const event = await form();
			expect(event.campaign_visit_id).toBe(vid);
			const [grant] = await journeyBookingGrants(event.lead_journey_id!);
			expect(grant.visitId).toBe(vid);
			expect(grant.expiresAt.getTime() - grant.capturedAt.getTime()).toBe(bookingWindowMs);
			expect((await journeyClicks(event.lead_journey_id!))?.clicks).toEqual([]);
			expect(
				await db.select().from(inquiry_opt_ins).where(eq(inquiry_opt_ins.form_event_id, event.id))
			).toEqual([]);
			const [later] = await db
				.insert(campaign_visits)
				.values({ campaign_id: id, campaign_page_id: pid, slug })
				.returning();
			await db
				.update(lead_journeys)
				.set({ last_visit_id: later.id })
				.where(eq(lead_journeys.id, event.lead_journey_id!));
			expect((await getVisitTracking(later.id, query))?.readiness.ready).toBe(false);
			expect(
				(await getVisitTracking(vid, { name: 'booking_calendar_confirmed' }))?.readiness.ready
			).toBe(false);
			expect(
				(await getVisitTracking(vid, { ...query, occurredAt: grant.capturedAt.toISOString() }))
					?.readiness.ready
			).toBe(false);
			vi.useFakeTimers({ toFake: ['Date'] });
			vi.setSystemTime(grant.expiresAt.getTime() - 86400000);
			const tracking = await getVisitTracking(vid, query);
			expect(tracking).toMatchObject({
				readiness: { ready: true },
				consent: { adUserDataConsent: 'DENIED' },
				bookingAttribution: {
					scope: 'qualified_booking_request',
					formEventId: event.id,
					journeyId: event.lead_journey_id
				}
			});
			expect(JSON.stringify(tracking)).not.toContain('original');
			const input = qualify();
			const [a, b] = await Promise.all([
				recordVisitOutcome(vid, input),
				recordVisitOutcome(vid, input)
			]);
			expect(a.id).toBe(b.id);
			await expect(
				recordVisitOutcome(vid, {
					...input,
					externalEventId: 'second-decision'
				})
			).rejects.toMatchObject({ status: 409 });
			expect(a.status).toBe('pending');
			expect(JSON.stringify(a.request_payload)).not.toContain('original');
			expect(ingestConversion).not.toHaveBeenCalled();
			await processConversions([a.id]);
			expect(ingestConversion).toHaveBeenCalledTimes(1);
			expect(ingestConversion).toHaveBeenCalledWith({
				destinations: [
					{
						operatingAccount: { accountId: '2354667197', accountType: 'GOOGLE_ADS' },
						productDestinationId: '7755799338'
					}
				],
				events: [
					{
						transactionId: a.event_id,
						eventSource: 'OTHER',
						eventTimestamp: input.occurredAt,

						adIdentifiers: { gclid: 'original' },
						consent: { adUserData: 'CONSENT_GRANTED', adPersonalization: 'CONSENT_DENIED' }
					}
				]
			});
		});
		it('does not allow the CRM to widen the permission or override an explicit refusal', async () => {
			await form();
			const input = qualify();
			const denied = await recordVisitOutcome(vid, { ...input, adUserDataConsent: 'DENIED' });
			expect(denied).toMatchObject({ status: 'blocked', last_error: 'consent_denied' });
			await db
				.update(campaign_tracking)
				.set({
					config: {
						inquiryOptIn: true,
						mappings: [
							{
								channel: 'offline',
								event: query.name,
								customerId: '2354667197',
								conversionActionId: '7966881538'
							}
						]
					}
				})
				.where(eq(campaign_tracking.campaign_id, id));
			expect((await getVisitTracking(vid, query))?.readiness.ready).toBe(false);
		});
		it.each(['', 'forged'])(
			'preserves lead but refuses absent or substituted click "%s"',
			async (click) => {
				const event = await form(click);
				expect(await journeyBookingGrants(event.lead_journey_id!)).toEqual([]);
				expect((await getVisitTracking(vid, query))?.readiness.ready).toBe(false);
			}
		);
		it('withdraws a queued booking on a new denial, not a replay of the initial denial', async () => {
			await db
				.update(campaign_visits)
				.set({ ip_hash_or_session_identifier: visitor })
				.where(eq(campaign_visits.id, vid));
			await decline(evidenceRef);
			await form();
			await decline(evidenceRef);
			const delivery = await recordVisitOutcome(vid, qualify());
			expect(delivery.status).toBe('pending');
			await decline('cs:' + crypto.randomUUID());
			await processConversions([delivery.id]);
			expect(ingestConversion).not.toHaveBeenCalled();
			expect((await getVisitTracking(vid, query))?.deliveries[0].status).toBe('blocked');
		});
		it('rejects expired queued evidence at the 90-day boundary and purges it', async () => {
			await form();
			const [g] = await db.select().from(grants).where(eq(grants.campaign_visit_id, vid));
			const delivery = await recordVisitOutcome(vid, qualify());
			vi.useFakeTimers({ toFake: ['Date'] });
			vi.setSystemTime(g.expires_at);
			expect((await getVisitTracking(vid, query))?.readiness.ready).toBe(false);
			await processConversions([delivery.id]);
			expect(ingestConversion).not.toHaveBeenCalled();
			await purgeExpiredFormConsentEvidence();
			expect(await db.select().from(grants).where(eq(grants.campaign_visit_id, vid))).toEqual([]);
		});
	}
);
