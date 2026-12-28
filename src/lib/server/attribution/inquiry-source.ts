import { z } from 'zod';

// Shared Google Ads labels only. A UTM label is reported by the landing URL,
// not proof that Google served a particular ad or headline combination.
const label = z.string().regex(/^[1-9][0-9]{0,19}$/);
export const landingLabels = z
	.object({
		campaign: label.nullable(),
		creative: label.nullable()
	})
	.strict();

export type InquirySource = {
	campaignId: number;
	pageId: number;
	slug: string;
	version: number;
	campaign: string | null;
	creative: string | null;
	evidence: 'landing' | 'page_only' | 'linked_visit';
};

export function inquirySource(
	page: { campaignId: number; campaignPageId: number; versionNumber: number; slug: string },
	labels: z.infer<typeof landingLabels> | undefined,
	request: Request
): InquirySource {
	// Same-origin referrers also cover an older cached runtime. Never persist the URL.
	const ref = request.headers.get('referer');
	const url = ref && URL.canParse(ref) ? new URL(ref) : null;
	if (
		!labels &&
		url &&
		url.origin === new URL(request.url).origin &&
		url.pathname === '/' + page.slug
	) {
		const params = url.searchParams;
		if (params.has('utm_source') || params.has('utm_medium')) {
			const read = (key: string) =>
				params.getAll(key).length === 1 ? (label.safeParse(params.get(key)).data ?? null) : null;
			labels =
				params.get('utm_source') === 'google' && params.get('utm_medium') === 'cpc'
					? { campaign: read('utm_campaign'), creative: read('utm_content') }
					: undefined;
		}
	}
	return {
		campaignId: page.campaignId,
		pageId: page.campaignPageId,
		slug: page.slug,
		version: page.versionNumber,
		campaign: labels?.campaign ?? null,
		creative: labels?.creative ?? null,
		evidence: labels?.campaign || labels?.creative ? 'landing' : 'page_only'
	};
}
