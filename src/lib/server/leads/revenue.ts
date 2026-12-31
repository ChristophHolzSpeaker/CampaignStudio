import { and, eq, desc, sql, count, sum } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '$lib/server/db';
import {
	lead_journeys as journeys,
	lead_events as forms,
	engagement_wins as wins
} from '$lib/server/db/schema';
import type { InquirySource } from '$lib/server/attribution/inquiry-source';

const vienna = new Intl.DateTimeFormat('sv-SE', {
	timeZone: 'Europe/Vienna',
	year: 'numeric',
	month: '2-digit',
	day: '2-digit'
});
export const localDay = (at = new Date()) => vienna.format(at);
const inquiry = and(
	eq(forms.event_type, 'form_submitted'),
	eq(forms.event_source, 'sveltekit.artifact_lead_intake'),
	sql`${journeys.outcome} is distinct from 'outbound_email_import'`
);
const exactWin = and(eq(forms.id, wins.form_event_id), eq(forms.lead_journey_id, wins.journey_id));

export async function journeyInquiries(journeyId: string) {
	const rows = await db
		.select({
			id: forms.id,
			at: forms.occurred_at,
			source: sql<InquirySource | null>`${forms.event_payload}->'inquirySource'`,
			amountCents: wins.amount_cents,
			wonOn: wins.won_on
		})
		.from(forms)
		.innerJoin(journeys, eq(forms.lead_journey_id, journeys.id))
		.leftJoin(wins, exactWin)
		.where(and(inquiry, eq(journeys.id, journeyId)))
		.orderBy(forms.occurred_at, forms.id);
	return rows.map((r) => ({ ...r, day: localDay(r.at) }));
}

export async function revenueBySource() {
	// Group by the frozen values, never by a journey's latest campaign or page.
	const source = sql`${forms.event_payload}->'inquirySource'`;
	const campaign = sql<string | null>`${source}->>'campaign'`;
	const creative = sql<string | null>`${source}->>'creative'`;
	const studio = sql<string | null>`${source}->>'campaignId'`;
	const slug = sql<string | null>`${source}->>'slug'`;
	const version = sql<string | null>`${source}->>'version'`;
	const pageId = sql<string | null>`${source}->>'pageId'`;
	const total = sql`coalesce(${sum(wins.amount_cents)},0)`.mapWith(Number);
	return db
		.select({
			campaign,
			creative,
			studio,
			slug,
			version,
			pageId,
			inquiries: count(),
			won: count(wins.form_event_id),
			cents: total
		})
		.from(forms)
		.innerJoin(journeys, eq(forms.lead_journey_id, journeys.id))
		.leftJoin(wins, exactWin)
		.where(inquiry)
		.groupBy(campaign, creative, studio, slug, version, pageId)
		.orderBy(desc(total), desc(count()), campaign, creative, pageId);
}

const winInput = z.object({
	journeyId: z.uuid(),
	formId: z.uuid(),
	wonOn: z.iso.date(),
	amount: z
		.string()
		.trim()
		.regex(/^\d{1,8}([.,]\d{1,2})?$/)
		.transform((s) => {
			const [whole, fraction = ''] = s.split(/[.,]/);
			return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
		})
		.pipe(z.number().int().positive().max(2147483647))
});

export async function recordWin(input: unknown, userId: string) {
	const parsed = winInput.safeParse(input);
	if (!parsed.success) return 'invalid';
	const { journeyId, formId, amount, wonOn } = parsed.data;
	return db.transaction(async (tx) => {
		const [row] = await tx
			.select({ at: forms.occurred_at, stage: journeys.current_stage })
			.from(journeys)
			.innerJoin(forms, eq(forms.lead_journey_id, journeys.id))
			.where(and(inquiry, eq(journeys.id, journeyId), eq(forms.id, formId)))
			.for('update');
		if (!row) return 'missing';
		if (wonOn < localDay(row.at) || wonOn > localDay()) return 'date';
		const [existing] = await tx.select().from(wins).where(eq(wins.journey_id, journeyId));
		if (existing)
			return existing.form_event_id === formId &&
				existing.won_on === wonOn &&
				existing.amount_cents === amount
				? 'saved'
				: 'conflict';
		if (['won', 'lost', 'cancelled', 'closed', 'disqualified', 'archived'].includes(row.stage))
			return 'closed';
		await tx
			.insert(wins)
			.values({
				journey_id: journeyId,
				form_event_id: formId,
				amount_cents: amount,
				won_on: wonOn,
				recorded_by: userId
			});
		await tx
			.update(journeys)
			.set({ current_stage: 'won', outcome: 'won', updated_at: new Date() })
			.where(eq(journeys.id, journeyId));
		return 'saved';
	});
}
