import { z } from 'zod';
export const identifier = z.string().regex(/^[a-z][a-zA-Z0-9_-]{0,63}$/);
export const eventName = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
export const measurementSchema = z
	.object({
		id: z.uuid(),
		name: eventName,
		action: identifier.optional(),
		section: identifier.optional(),
		metric: z.number().finite().min(0).max(86400000).optional()
	})
	.strict();
export const mappingSchema = z
	.object({
		event: eventName,
		action: identifier.optional(),
		channel: z.enum(['browser', 'offline']),
		conversionId: z
			.string()
			.regex(/^AW-[0-9]+$/)
			.optional(),
		conversionLabel: z
			.string()
			.regex(/^[A-Za-zA-Z0-9_-]{1,100}$/)
			.optional(),
		customerId: z
			.string()
			.regex(/^[0-9]{10}$/)
			.optional(),
		conversionActionId: z
			.string()
			.regex(/^[0-9]+$/)
			.optional(),
		value: z.number().finite().nonnegative().optional(),
		currency: z
			.string()
			.regex(/^[A-Z]{3}$/)
			.optional()
	})
	.strict()
	.superRefine((m, ctx) => {
		if (m.channel === 'browser' && (!m.conversionId || !m.conversionLabel))
			ctx.addIssue({
				code: 'custom',
				message: 'Browser mappings require conversionId and conversionLabel'
			});
		if (m.channel === 'offline' && (!m.customerId || !m.conversionActionId))
			ctx.addIssue({
				code: 'custom',
				message: 'Offline mappings require customerId and conversionActionId'
			});
		if ((m.value !== undefined) !== (m.currency !== undefined))
			ctx.addIssue({ code: 'custom', message: 'Provide value and currency together' });
	});
export const consentSettingsSchema = z
	.object({
		mode: z.enum(['basic', 'advanced']).default('basic'),
		policyVersion: z
			.string()
			.regex(/^[A-Za-z0-9_.:-]{1,80}$/)
			.default('cs-consent-v1'),
		retentionDays: z.union([z.literal(180), z.literal(365)]).default(180),
		ownMeasurement: z.enum(['statistics', 'necessary']).default('statistics'),
		missingOfflineConsent: z.enum(['DENIED', 'GRANTED']).default('DENIED')
	})
	.strict();
export type ConsentSettings = z.infer<typeof consentSettingsSchema>;
const legalPageUrl = z
	.string()
	.trim()
	.max(2048)
	.url()
	.refine((value) => {
		try {
			const url = new URL(value);
			return url.protocol === 'https:' && !url.username && !url.password;
		} catch {
			return false;
		}
	}, 'Legal page URL must be HTTPS and contain no credentials');
export const consentBannerLinksSchema = z
	.object({
		privacyUrl: legalPageUrl,
		imprintUrl: legalPageUrl
	})
	.strict();
export type ConsentBannerLinks = z.infer<typeof consentBannerLinksSchema>;
export const inquiryConsentText =
	'Ja, ich helfe Christoph Holz. Google darf diese Anfrage mitzählen.';
export const inquiryOptInSchema = z
	.object({
		text: z.literal(inquiryConsentText),
		kind: z.enum(['gclid', 'gbraid', 'wbraid']),
		clickId: z.string().regex(/^[A-Za-z0-9_.~-]{1,512}$/)
	})
	.strict();
export const bookingConsentText =
	'Ja, ich helfe Christoph Holz. Google darf eine spätere Buchung aus dieser Anfrage meinem Anzeigenklick zuordnen. Die Klick-ID wird dafür bis zu 90 Tage gespeichert.';
export const bookingOptInSchema = inquiryOptInSchema.extend({
	text: z.literal(bookingConsentText),
	receipt: z.string().min(1).max(1024)
});
export const trackingConfigSchema = z
	.object({
		gtmContainerId: z
			.string()
			.regex(/^GTM-[A-Z0-9]+$/)
			.nullable()
			.default(null),
		consent: consentSettingsSchema.prefault({}),
		consentBannerLinks: consentBannerLinksSchema.optional(),
		inquiryOptIn: z.boolean().optional(),
		indexableSlug: z
			.string()
			.regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/)
			.optional(),
		mappings: z.array(mappingSchema).max(200).default([])
	})
	.strict()
	.superRefine((c, ctx) => {
		const keys = c.mappings.map((m) => `${m.channel}:${m.event}:${m.action ?? ''}`);
		if (new Set(keys).size !== keys.length)
			ctx.addIssue({ code: 'custom', message: 'Duplicate event/action/channel mapping' });
	});
export type TrackingConfig = z.infer<typeof trackingConfigSchema>;
export function findMapping(
	config: TrackingConfig,
	channel: 'browser' | 'offline',
	name: string,
	action?: string
) {
	return (
		config.mappings.find((m) => m.channel === channel && m.event === name && m.action === action) ??
		config.mappings.find((m) => m.channel === channel && m.event === name && !m.action)
	);
}
export const outcomeSchema = z
	.object({
		externalEventId: z.string().regex(/^[A-Za-z0-9_.:-]{1,120}$/),
		name: eventName,
		action: identifier.optional(),
		occurredAt: z.iso.datetime({ offset: true }),
		value: z.number().finite().nonnegative().optional(),
		currency: z
			.string()
			.regex(/^[A-Z]{3}$/)
			.optional(),
		adUserDataConsent: z.enum(['GRANTED', 'DENIED']).default('GRANTED')
	})
	.strict()
	.superRefine((o, ctx) => {
		if (new Date(o.occurredAt).getTime() > Date.now() + 60000)
			ctx.addIssue({ code: 'custom', message: 'Outcome cannot be in the future' });
		if ((o.value !== undefined) !== (o.currency !== undefined))
			ctx.addIssue({ code: 'custom', message: 'Provide value and currency together' });
	});

// Records a visitor decision, never the dashboard operator's qualification decision.
export const visitConsentSchema = z
	.object({
		adUserDataConsent: z.enum(['GRANTED', 'DENIED']),
		evidenceRef: z.string().regex(/^[A-Za-z0-9_.:-]{1,120}$/),
		policyVersion: z.string().regex(/^[A-Za-z0-9_.:-]{1,80}$/),
		expiresAt: z.iso.datetime({ offset: true }).optional()
	})
	.strict();
export const visitTrackingQuerySchema = z
	.object({
		name: eventName.default('company_identified'),
		action: identifier.optional(),
		occurredAt: z.iso.datetime({ offset: true }).optional()
	})
	.strict();
