<script lang="ts">
	import { resolve } from '$app/paths';
	import KpiCard from '$lib/components/analytics/KpiCard.svelte';
	import SectionPanel from '$lib/components/analytics/SectionPanel.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const eur = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR' });
	const money = (cents: number) => eur.format(cents / 100);
	const totals = $derived(
		data.revenue.reduce(
			(acc, row) => ({
				cents: acc.cents + row.cents,
				won: acc.won + row.won,
				unknown: acc.unknown + (row.creative ? 0 : row.cents)
			}),
			{ cents: 0, won: 0, unknown: 0 }
		)
	);
	const ads = $derived.by(() => {
		const groups = new Map<
			string,
			{
				key: string;
				campaign: string | null;
				creative: string | null;
				inquiries: number;
				won: number;
				cents: number;
				pages: typeof data.revenue;
			}
		>();
		for (const row of data.revenue) {
			const key = JSON.stringify([row.campaign, row.creative]);
			const group = groups.get(key) ?? {
				key,
				campaign: row.campaign,
				creative: row.creative,
				inquiries: 0,
				won: 0,
				cents: 0,
				pages: [] as typeof data.revenue
			};
			group.inquiries += row.inquiries;
			group.won += row.won;
			group.cents += row.cents;
			group.pages.push(row);
			groups.set(key, group);
		}
		return [...groups.values()].sort((a, b) => b.cents - a.cents || b.inquiries - a.inquiries);
	});
	const win = $derived(data.inquiries.find((i) => i.wonOn));

	const dateTimeFormatter = new Intl.DateTimeFormat('en-US', {
		dateStyle: 'medium',
		timeStyle: 'short'
	});

	const countFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

	const formatCount = (value: number): string => countFormatter.format(value);
	const toTimestamp = (value: Date | string | null | undefined): number => {
		if (!value) return 0;
		const date = value instanceof Date ? value : new Date(value);
		const timestamp = date.getTime();
		return Number.isNaN(timestamp) ? 0 : timestamp;
	};
	const formatDateTime = (value: Date | string | null | undefined): string => {
		if (!value) return '—';
		const date = value instanceof Date ? value : new Date(value);
		return Number.isNaN(date.getTime()) ? '—' : dateTimeFormatter.format(date);
	};
	const formatText = (value: string | null | undefined, fallback = '—'): string =>
		value?.trim() || fallback;
	const formatShortBody = (value: string): string => {
		const normalized = value.trim().replace(/\s+/g, ' ');
		return normalized.length > 180 ? `${normalized.slice(0, 180)}...` : normalized;
	};

	const selectedJourneyId = $derived(data.selectedJourney?.id ?? null);
	const selectedJourney = $derived(data.selectedJourney ?? null);

	const timelineEntries = $derived.by(() => {
		if (!selectedJourney) return [];

		const messages = selectedJourney.messages.map((message) => ({
			id: `message-${message.id}`,
			type: 'message' as const,
			timestamp: message.timestamp,
			title: message.subject,
			headline: `${message.direction} · ${message.provider}`,
			meta: [message.fromEmail, message.toEmail, message.classification ?? 'unclassified'],
			body: formatShortBody(message.bodyText)
		}));

		const events = selectedJourney.events.map((event) => ({
			id: `event-${event.id}`,
			type: 'event' as const,
			timestamp: event.occurredAt,
			title: event.eventType,
			headline: `${event.eventSource} · ${formatText(event.resolvedCampaignName, 'Campaign unknown')}`,
			meta: [event.ctaKey, event.ctaLabel, event.ctaSection, event.ctaVariant].filter(
				(value): value is string => Boolean(value)
			),
			body: JSON.stringify(event.eventPayload, null, 2)
		}));

		return [...messages, ...events].sort(
			(left, right) => toTimestamp(right.timestamp) - toTimestamp(left.timestamp)
		);
	});

	const selectedJourneyHref = (journeyId: string): `?${string}` => {
		const params = new URLSearchParams();
		if (data.filters.q) params.set('q', data.filters.q);
		if (data.filters.stage) params.set('stage', data.filters.stage);
		if (data.filters.campaign) params.set('campaign', String(data.filters.campaign));
		if (data.filters.openOnly) params.set('openOnly', 'true');
		params.set('journey', journeyId);
		return `?${params.toString()}`;
	};

	const openOnlyChecked = $derived(data.filters.openOnly);
</script>

<svelte:head>
	<title>Lead operations</title>
</svelte:head>

<section class="lead-page">
	<header class="hero">
		<div>
			<p class="eyebrow">Admin › Leads</p>
			<h1>Lead operations<span class="dot">.</span></h1>
			<p class="intro">
				Journey-first view of lead activity, messages, and events so you can see what is happening
				without cross-referencing tables.
			</p>
		</div>
		<div class="hero-meta">
			<span>{formatCount(data.summary.filteredJourneys)} visible</span>
			<span>{formatCount(data.summary.totalJourneys)} total journeys</span>
		</div>
	</header>

	<div class="kpi-grid">
		<KpiCard
			label="Open journeys"
			value={formatCount(data.summary.openJourneys)}
			helper="non-closed stages"
		/>
		<KpiCard
			label="Messages in 7 days"
			value={formatCount(data.summary.recentMessages)}
			helper="inbound and outbound"
		/>
		<KpiCard
			label="Events in 7 days"
			value={formatCount(data.summary.recentEvents)}
			helper="behavior and attribution"
		/>
		<KpiCard
			label="Auto-responses sent"
			value={formatCount(data.summary.autoResponsesSent)}
			helper="journey level"
		/>
	</div>

	<SectionPanel
		title="Revenue by ad"
		description="All landing page inquiries across all dates and filters. Values reflect signed engagements."
		scopeLabel="EUR"
	>
		<details class="revenue">
			<summary
				><strong>{money(totals.cents)}</strong> · {totals.won} won · {money(totals.unknown)} without an
				ad ID <span>View breakdown</span></summary
			>
			<p>
				Expand an ad to compare landing page versions. Unknown means the inquiry had no usable
				label.
			</p>
			<div class="table-shell">
				<table>
					<thead
						><tr
							><th>Google campaign</th><th>Ad ID · utm_content</th><th>Inquiries</th><th>Won</th><th
								>Revenue</th
							></tr
						></thead
					>
					<tbody>
						{#each ads as ad (ad.key)}
							<tr
								><td>{ad.campaign ?? 'Unknown'}</td><td>
									<details>
										<summary
											>{ad.creative ?? 'Unknown'} · {ad.pages.length}
											{ad.pages.length === 1 ? 'version' : 'versions'}</summary
										>
										{#each ad.pages as row (JSON.stringify( [row.studio, row.pageId, row.slug, row.version] ))}
											<div class="version">
												<strong>{row.slug ?? 'Unknown page'} v{row.version ?? '?'}</strong><span
													>Studio #{row.studio ?? '?'} · Page #{row.pageId ?? '?'}</span
												>
												<span
													>{row.inquiries}
													{row.inquiries === 1 ? 'inquiry' : 'inquiries'} · {row.won} won · {money(
														row.cents
													)}</span
												>
											</div>
										{/each}
									</details></td
								><td>{ad.inquiries}</td><td>{ad.won}</td><td><strong>{money(ad.cents)}</strong></td
								></tr
							>
						{:else}<tr><td colspan="5">No landing page inquiries yet.</td></tr>{/each}
					</tbody>
				</table>
			</div>
		</details>
	</SectionPanel>

	<SectionPanel
		title="Filters"
		description="Search, narrow, and keep the selected journey in context."
		scopeLabel="Live"
	>
		<form method="GET" class="filters">
			<label>
				<span>Search</span>
				<input type="text" name="q" value={data.filters.q} placeholder="Email, name, stage, ID" />
			</label>
			<label>
				<span>Campaign</span>
				<select name="campaign">
					<option value="">All campaigns</option>
					{#each data.campaigns as campaign (campaign.id)}
						<option value={campaign.id} selected={data.filters.campaign === campaign.id}>
							{campaign.name}
						</option>
					{/each}
				</select>
			</label>
			<label>
				<span>Stage</span>
				<select name="stage">
					<option value="">Any stage</option>
					{#each data.stageOptions as stage (stage)}
						<option value={stage} selected={data.filters.stage === stage}>{stage}</option>
					{/each}
				</select>
			</label>
			<label class="checkbox">
				<input type="checkbox" name="openOnly" checked={openOnlyChecked} />
				<span>Open only</span>
			</label>
			{#if selectedJourneyId}
				<input type="hidden" name="journey" value={selectedJourneyId} />
			{/if}
			<div class="filters-actions">
				<button type="submit" class="btn-dark">Apply</button>
				<a href={resolve('/admin/leads')} class="btn-light">Reset</a>
			</div>
		</form>
	</SectionPanel>

	<SectionPanel
		title="Journey queue"
		description="Recent journeys ordered by activity. Select a row to inspect the full journey below."
		scopeLabel={`${formatCount(data.journeys.length)} rows`}
	>
		{#if data.journeys.length === 0}
			<p class="empty">No journeys match the current filters.</p>
		{:else}
			<div class="table-shell">
				<table>
					<thead>
						<tr>
							<th>Lead</th>
							<th>Campaign</th>
							<th>Stage</th>
							<th>Msgs</th>
							<th>Events</th>
							<th>Latest activity</th>
						</tr>
					</thead>
					<tbody>
						{#each data.journeys as journey (journey.id)}
							<tr class:selected={journey.id === selectedJourneyId}>
								<td>
									<a href={resolve(`/admin/leads${selectedJourneyHref(journey.id)}#engagement`)}>
										<strong
											>{formatText(journey.contactName, journey.contactEmail ?? journey.id)}</strong
										>
										<span>{formatText(journey.contactEmail, journey.id)}</span>
									</a>
								</td>
								<td>
									<strong
										>{formatText(
											journey.campaignName,
											`Campaign #${journey.campaignId ?? '—'}`
										)}</strong
									>
									<span>{formatText(journey.campaignPageSlug, 'No page slug')}</span>
								</td>
								<td>
									<span class={`stage stage-${journey.currentStage}`}>{journey.currentStage}</span>
									<span>{formatText(journey.outcome, 'No outcome')}</span>
								</td>
								<td>{formatCount(journey.messageCount)}</td>
								<td>{formatCount(journey.eventCount)}</td>
								<td>
									<strong>{formatDateTime(journey.latestActivityAt)}</strong>
									<span>{journey.latestActivityKind}</span>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</SectionPanel>

	<SectionPanel
		title="Selected journey"
		description="Operational context, attribution, and activity for the selected lead."
		scopeLabel={selectedJourneyId ?? 'None selected'}
	>
		{#if selectedJourney}
			<div class="detail-stack">
				<div class="selected-overview">
					<div class="selected-identity">
						<p class="eyebrow">Lead in focus</p>
						<h2>{formatText(selectedJourney.contactName, 'Unknown lead')}</h2>
						<p>{formatText(selectedJourney.contactEmail, selectedJourney.id)}</p>
					</div>

					<div class="status-strip">
						<div>
							<p>Stage</p>
							<strong class={`stage stage-${selectedJourney.currentStage}`}
								>{selectedJourney.currentStage}</strong
							>
							<span>{formatText(selectedJourney.outcome, 'No outcome')}</span>
						</div>
						<div>
							<p>Latest activity</p>
							<strong>{formatDateTime(selectedJourney.latestActivityAt)}</strong>
							<span>{selectedJourney.latestActivityKind}</span>
						</div>
						<div>
							<p>Auto-response</p>
							<strong>{selectedJourney.autoResponseSentAt ? 'Sent' : 'Pending'}</strong>
							<span>{formatDateTime(selectedJourney.autoResponseSentAt)}</span>
						</div>
						<div>
							<p>HubSpot</p>
							<strong>{formatText(selectedJourney.hubspotContactId, 'Contact not linked')}</strong>
							<span>{formatText(selectedJourney.hubspotDealId, 'No deal')}</span>
						</div>
					</div>
				</div>

				<section id="engagement">
					<h3>Speaking engagement</h3>
					{#if form?.message}<p role="alert">{form.message}</p>{/if}
					{#if win}<p class="won">Won · {money(win.amountCents ?? 0)} · {win.wonOn}</p>
					{:else if data.inquiries.length}<p>
							Record the confirmed contract against the inquiry that led to the booking. This closes
							the journey and sends nothing to Google.
						</p>{/if}
					{#each data.inquiries as item (item.id)}
						{@const source = item.source}
						<div class="inquiry">
							<strong
								>{formatDateTime(item.at)} · {source?.slug ?? 'Unknown page'} v{source?.version ??
									'?'}</strong
							>
							<p>
								Studio #{source?.campaignId ?? '?'} · Page #{source?.pageId ?? '?'} · Google campaign
								{source?.campaign ?? 'unknown'} · Ad {source?.creative ?? 'unknown'}
							</p>
							{#if source?.evidence === 'linked_visit'}<small
									>Historical labels from the linked visit</small
								>{/if}
							{#if item.wonOn}<strong>Credited inquiry</strong>
							{:else if data.canWin && !win}
								<details>
									<summary>Record a win for this inquiry</summary>
									<form method="POST" class="deal">
										<input type="hidden" name="journeyId" value={selectedJourney.id} />
										<input type="hidden" name="formId" value={item.id} />
										<label
											>Contract value (EUR)<input
												name="amount"
												required
												inputmode="decimal"
												placeholder="12000,00"
											/></label
										>
										<label
											>Date won (Vienna)<input
												name="wonOn"
												type="date"
												required
												min={item.day}
												max={data.today}
												value={data.today}
											/></label
										>
										<button class="btn-dark" type="submit">Mark as won</button>
									</form>
								</details>
							{/if}
						</div>
					{:else}<p>No landing page inquiry for this journey.</p>{/each}
				</section>
				<div class="context-grid">
					<div>
						<p>Campaign</p>
						<strong
							>{formatText(
								selectedJourney.campaignName,
								`Campaign #${selectedJourney.campaignId ?? '—'}`
							)}</strong
						>
						<span>{formatText(selectedJourney.campaignPageSlug, 'No campaign page')}</span>
					</div>
					<div>
						<p>First touch</p>
						<strong>{selectedJourney.firstTouchType}</strong>
						<span>{formatDateTime(selectedJourney.firstTouchAt)}</span>
					</div>
					<div>
						<p>First attribution</p>
						<strong>{formatText(selectedJourney.firstUtmCampaign, 'No UTM campaign')}</strong>
						<span
							>{formatText(
								selectedJourney.firstReferrer,
								selectedJourney.firstCtaKey ?? 'No source'
							)}</span
						>
					</div>
					<div>
						<p>Last attribution</p>
						<strong>{formatText(selectedJourney.lastUtmCampaign, 'No UTM campaign')}</strong>
						<span
							>{formatText(
								selectedJourney.lastReferrer,
								selectedJourney.lastCtaKey ?? 'No source'
							)}</span
						>
					</div>
				</div>

				<div class="timeline-shell">
					<div class="timeline-header">
						<h3>Activity timeline</h3>
						<p>{formatCount(timelineEntries.length)} combined message and event entries</p>
					</div>

					{#if timelineEntries.length === 0}
						<p class="empty">No messages or events for this journey yet.</p>
					{:else}
						<ul class="timeline">
							{#each timelineEntries as entry (entry.id)}
								<li class:message={entry.type === 'message'} class:event={entry.type === 'event'}>
									<div class="timeline-marker"></div>
									<div class="timeline-card">
										<div class="timeline-top">
											<div>
												<p class="timeline-kind">{entry.type}</p>
												<h4>{entry.title}</h4>
												<p>{entry.headline}</p>
											</div>
											<time>{formatDateTime(entry.timestamp)}</time>
										</div>
										{#if entry.meta.length > 0}
											<div class="meta-pills">
												{#each entry.meta as item (item)}
													<span>{item}</span>
												{/each}
											</div>
										{/if}
										<pre>{entry.body}</pre>
									</div>
								</li>
							{/each}
						</ul>
					{/if}
				</div>
			</div>
		{:else}
			<p class="empty">No journey selected.</p>
		{/if}
	</SectionPanel>
</section>

<style>
	#engagement,
	.inquiry,
	.revenue {
		display: grid;
		gap: 0.65rem;
		min-width: 0;
	}
	#engagement {
		background: #f8f6f5;
		padding: 1.1rem;
		border-radius: 1rem;
		scroll-margin-top: 5rem;
	}
	#engagement h3 {
		font-size: 1.15rem;
		font-weight: 650;
	}
	.inquiry {
		background: white;
		padding: 1rem;
		border-radius: 0.65rem;
		overflow-wrap: anywhere;
	}
	#engagement p,
	.revenue p,
	.deal label {
		color: #5d3f3f;
		font-size: 0.85rem;
	}
	#engagement .won,
	.revenue summary strong {
		color: #126046;
		font-weight: 700;
		font-size: 1.25rem;
	}
	.version {
		padding: 0.7rem 0;
		border-bottom: 1px solid #eee;
	}
	.revenue table {
		min-width: 38rem;
	}
	.revenue th:nth-last-child(-n + 3),
	.revenue td:nth-last-child(-n + 3) {
		text-align: right;
		white-space: nowrap;
		font-variant-numeric: tabular-nums;
	}
	summary {
		cursor: pointer;
		font-weight: 600;
	}
	.revenue summary span,
	.inquiry summary,
	[role='alert'] {
		color: var(--accent);
	}
	.revenue summary span {
		margin-inline-start: 1rem;
	}
	.deal {
		margin-top: 0.8rem;
		display: flex;
		flex-wrap: wrap;
		align-items: end;
		gap: 0.7rem;
	}
	.deal label {
		display: grid;
		gap: 0.3rem;
	}
	.deal input {
		padding: 0.6rem;
		border: 1px solid #d5cbcb;
		border-radius: 0.3rem;
		max-width: 100%;
	}

	.lead-page {
		min-width: 0;
		grid-template-columns: minmax(0, 1fr);
		display: grid;
		gap: 1.25rem;
		padding: 1.5rem;
	}

	.hero {
		display: flex;
		justify-content: space-between;
		align-items: end;
		gap: 1rem;
		flex-wrap: wrap;
	}

	.eyebrow {
		margin: 0;
		font-size: 0.7rem;
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: #5d3f3f;
	}

	h1 {
		margin: 0.2rem 0 0;
		font-size: clamp(2.1rem, 4.6vw, 3.4rem);
		letter-spacing: -0.03em;
	}

	.dot {
		color: var(--accent);
	}

	.intro {
		max-width: 52rem;
		margin: 0.5rem 0 0;
		color: #5d3f3f;
	}

	.hero-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		font-size: 0.75rem;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: #5d3f3f;
	}

	.hero-meta span {
		background: #f3f3f3;
		padding: 0.5rem 0.7rem;
	}

	.kpi-grid {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 1rem;
	}

	.filters {
		display: grid;
		grid-template-columns: 2fr 1.2fr 1fr auto auto;
		gap: 0.8rem;
		align-items: end;
	}

	.filters label {
		display: grid;
		gap: 0.35rem;
		font-size: 0.8rem;
		color: #5d3f3f;
	}

	.filters input,
	.filters select {
		width: 100%;
		padding: 0.72rem 0.8rem;
		background: #fff;
		border: 1px solid rgba(93, 63, 63, 0.15);
	}

	.checkbox {
		grid-template-columns: auto 1fr;
		align-items: center;
		padding-bottom: 0.15rem;
	}

	.checkbox input {
		width: auto;
	}

	.filters-actions {
		display: flex;
		gap: 0.6rem;
		align-items: center;
	}

	.btn-dark,
	.btn-light {
		display: inline-flex;
		justify-content: center;
		align-items: center;
		padding: 0.7rem 1rem;
		font-size: 0.72rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		text-decoration: none;
		white-space: nowrap;
	}

	.btn-dark {
		background: var(--accent);
		color: #fff;
		border: 0;
	}

	.btn-light {
		background: #fff;
		color: #402528;
		border: 1px solid rgba(93, 63, 63, 0.15);
	}

	.empty {
		margin: 0;
		padding: 0.9rem;
		background: #fff;
		color: #5d3f3f;
	}

	.table-shell {
		overflow-x: auto;
		background: #fff;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		min-width: 780px;
	}

	th,
	td {
		padding: 0.75rem;
		vertical-align: top;
		text-align: left;
		font-size: 0.8rem;
	}

	th {
		font-size: 0.66rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: #5d3f3f;
		background: #f3f3f3;
	}

	tbody tr:nth-child(even) {
		background: #fafafa;
	}

	tbody tr.selected {
		background: rgba(184, 0, 42, 0.06);
	}

	td a {
		display: grid;
		gap: 0.2rem;
		color: inherit;
		text-decoration: none;
	}

	td span {
		display: block;
		color: #5d3f3f;
		font-size: 0.72rem;
	}

	.stage {
		display: inline-flex;
		align-items: center;
		padding: 0.18rem 0.45rem;
		font-size: 0.64rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		background: #f3f3f3;
		margin-bottom: 0.25rem;
	}

	.stage-closed,
	.stage-lost,
	.stage-cancelled,
	.stage-disqualified,
	.stage-archived {
		background: #f2d9dd;
	}

	.stage-won,
	.stage-confirmed {
		background: #e3efdf;
	}

	.detail-stack {
		display: grid;
		gap: 1rem;
	}

	.selected-overview {
		display: grid;
		grid-template-columns: minmax(18rem, 0.8fr) minmax(0, 1.2fr);
		gap: 1rem;
		align-items: stretch;
	}

	.selected-identity {
		background: #402528;
		color: #fff;
		padding: 1.1rem;
		display: grid;
		align-content: end;
		min-height: 10rem;
	}

	.selected-identity .eyebrow {
		color: rgba(255, 255, 255, 0.7);
	}

	.selected-identity h2 {
		margin: 0.35rem 0 0;
		font-size: clamp(2rem, 4vw, 3.2rem);
		line-height: 0.92;
		letter-spacing: -0.04em;
	}

	.selected-identity p:last-child {
		margin: 0.55rem 0 0;
		color: rgba(255, 255, 255, 0.76);
		word-break: break-word;
	}

	.status-strip,
	.context-grid {
		display: grid;
		gap: 0.8rem;
	}

	.status-strip {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}

	.context-grid {
		grid-template-columns: repeat(4, minmax(0, 1fr));
	}

	.status-strip > div,
	.context-grid > div {
		background: #fff;
		padding: 0.9rem;
		display: grid;
		align-content: start;
		gap: 0.28rem;
		min-width: 0;
	}

	.status-strip p,
	.context-grid p {
		margin: 0;
		font-size: 0.65rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: #5d3f3f;
	}

	.status-strip strong,
	.context-grid strong {
		font-size: 1rem;
		word-break: break-word;
	}

	.status-strip span,
	.context-grid span {
		font-size: 0.75rem;
		color: #5d3f3f;
		word-break: break-word;
	}

	.timeline-shell {
		background: #f3f3f3;
		padding: 0.9rem;
		display: grid;
		gap: 0.9rem;
	}

	.timeline-header h3 {
		margin: 0;
		font-size: 1.05rem;
	}

	.timeline-header p {
		margin: 0.2rem 0 0;
		color: #5d3f3f;
		font-size: 0.8rem;
	}

	.timeline {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		gap: 0.75rem;
	}

	.timeline li {
		display: grid;
		grid-template-columns: 12px minmax(0, 1fr);
		gap: 0.65rem;
		align-items: start;
	}

	.timeline-marker {
		width: 12px;
		height: 12px;
		margin-top: 0.65rem;
		background: #b8002a;
	}

	.timeline li.event .timeline-marker {
		background: #402528;
	}

	.timeline-card {
		background: #fff;
		padding: 0.85rem;
		display: grid;
		gap: 0.55rem;
	}

	.timeline-top {
		display: flex;
		justify-content: space-between;
		gap: 1rem;
		align-items: start;
	}

	.timeline-kind {
		margin: 0;
		font-size: 0.62rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		color: #5d3f3f;
	}

	.timeline-card h4 {
		margin: 0.15rem 0 0;
		font-size: 1rem;
	}

	.timeline-card p,
	.timeline-card time {
		margin: 0;
		font-size: 0.78rem;
		color: #5d3f3f;
	}

	.meta-pills {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
	}

	.meta-pills span {
		font-size: 0.62rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		background: #f3f3f3;
		padding: 0.2rem 0.35rem;
	}

	pre {
		margin: 0;
		white-space: pre-wrap;
		word-break: break-word;
		font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
		font-size: 0.75rem;
		line-height: 1.5;
		background: #fafafa;
		padding: 0.75rem;
	}

	.lead-page :global(.panel),
	.lead-page :global(.panel-content),
	.detail-stack,
	.timeline-shell,
	.revenue {
		grid-template-columns: minmax(0, 1fr);
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.lead-page :global(.panel-header) {
		flex-wrap: wrap;
	}
	@media (max-width: 600px) {
		.lead-page {
			padding: 0.65rem;
		}
		.inquiry,
		.deal label {
			min-width: 0;
		}
		.deal input {
			width: 100%;
		}
	}
	@media (max-width: 1100px) {
		.kpi-grid,
		.filters,
		.selected-overview,
		.status-strip,
		.context-grid {
			grid-template-columns: 1fr;
		}

		.filters-actions {
			justify-content: start;
		}
	}
</style>
