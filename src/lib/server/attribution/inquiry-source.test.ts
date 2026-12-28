import { expect, it } from 'vitest';
import { inquirySource, landingLabels } from './inquiry-source';

const page = { campaignId: 1, campaignPageId: 2, versionNumber: 3, slug: 'speaker' };
const request = (referer: string) =>
	new Request('https://speaker.test/api/lead', { headers: { referer } });
const landing =
	'https://speaker.test/speaker?utm_source=google&utm_medium=cpc&utm_campaign=123&utm_content=456';

it('retains only shared numeric labels from a same-page fallback', () => {
	const result = inquirySource(
		page,
		undefined,
		request(landing + '&gclid=private&utm_term=private')
	);
	expect(result).toEqual({
		evidence: 'landing',
		campaign: '123',
		creative: '456',
		slug: 'speaker',
		pageId: 2,
		campaignId: 1,
		version: 3
	});
	expect(inquirySource(page, { campaign: '789', creative: null }, request(landing))).toMatchObject({
		campaign: '789',
		creative: null
	});
	expect(
		landingLabels.safeParse({ campaign: '123', creative: '456', gclid: 'private' }).success
	).toBe(false);
});

it.each([
	landing.replace('.test', '.other'),
	landing.replace('/speaker?', '/other?'),
	landing.replace('cpc', 'organic'),
	landing.replace('123', 'user@example.org').replace('456', '{creative}')
])('does not infer an ad from %s', (url) => {
	expect(inquirySource(page, undefined, request(url))).toMatchObject({
		campaign: null,
		creative: null,
		evidence: 'page_only'
	});
});
