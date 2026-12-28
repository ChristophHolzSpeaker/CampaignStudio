import type { db } from '$lib/server/db';
import { campaign_tracking } from '$lib/server/db/schema';

export async function initializeCampaignTracking(
	tx: Pick<typeof db, 'insert'>,
	campaignId: number
) {
	await tx.insert(campaign_tracking).values({
		campaign_id: campaignId,
		config: {
			consentBannerLinks: {
				privacyUrl: 'https://speaker.christophholz.com/datenschutz',
				imprintUrl: 'https://speaker.christophholz.com/impressum'
			}
		}
	});
}
