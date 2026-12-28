import { purgeExpiredFormConsentEvidence } from '$lib/server/tracking/form-consent-evidence';
import { processInquiryConversions } from '$lib/server/tracking/inquiry-delivery';
import { reconcileNativeOutcomes } from '$lib/server/tracking/native-outcomes';
import { env } from '$env/dynamic/private';
import { timingSafeEqual } from 'node:crypto';
import { json } from '@sveltejs/kit';
import { processConversions } from '$lib/server/tracking/outcomes';
import type { RequestHandler } from './$types';
export const GET: RequestHandler = async ({ request }) => {
	const actual = Buffer.from(request.headers.get('authorization') ?? '');
	const expected = Buffer.from(`Bearer ${env.CRON_SECRET ?? ''}`);
	if (!env.CRON_SECRET || actual.length !== expected.length || !timingSafeEqual(actual, expected))
		return json({ ok: false }, { status: 401 });
	try {
		await purgeExpiredFormConsentEvidence();
	} catch {
		console.error('form_consent_evidence_cleanup_failed');
	}
	const native = await reconcileNativeOutcomes();
	const [existing, inquiries] = await Promise.all([
		processConversions(),
		processInquiryConversions().catch(() => {
			console.error('inquiry_delivery_failed');
			return { processed: 0, error: true };
		})
	]);
	return json(
		{ ok: true, data: { ...existing, native, inquiries } },
		{ headers: { 'Cache-Control': 'no-store' } }
	);
};
