import { dangerouslyDeleteByTag } from '@vercel/functions';

export const campaignCacheTag = (id: number) => 'artifact-campaign-' + id;

export async function purgeCampaignPages(id: number) {
	if (process.env.VERCEL !== '1') return;
	try {
		await dangerouslyDeleteByTag(campaignCacheTag(id));
	} catch {
		// The write has committed. Do not invite a duplicate write on purge failure.
		console.error('artifact_cache_purge_failed', { campaignId: id });
	}
}
