import { runInNewContext } from 'node:vm';
import consentTemplate from '$lib/artifacts/google-consent-v6.tpl?raw';
import { Window, HTMLElement, HTMLInputElement } from 'happy-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from './+server';
import { consentBannerMarkup } from '$lib/server/artifacts/consent-banner';

const windows: Window[] = [];
afterEach(async () => {
	await Promise.all(windows.splice(0).map((w) => w.happyDOM.close()));
});
type Settings = {
	mode?: 'basic' | 'advanced';
	policyVersion?: string;
	ownMeasurement?: 'statistics' | 'necessary';
};
async function mount(
	options: {
		preview?: boolean;
		landing?: string;
		settings?: Settings;
		cookie?: Record<string, unknown>;
		deferVisit?: boolean;
		deferTracking?: boolean;
		failTracking?: boolean;
		failConsent?: boolean;
		template?: boolean;
		youtube?: boolean;
		youtubePoster?: boolean;
		inquiryOptIn?: boolean;
		formMapping?: boolean;
		failLead?: boolean;
		deferPaint?: boolean;
		attributionFailure?: number;
		leadReceipt?: string;
	} = {}
) {
	const win = new Window({ url: options.landing ?? 'https://example.com/landing?gclid=test' });
	windows.push(win);
	const context = {
		runtimeVersion: 'v10',
		campaignId: 38,
		campaignPageId: 222,
		preview: options.preview ?? false,
		endpoints: { visits: '/visits', cta: '/cta', engagement: '/engagement', leadIntake: '/lead' },
		widgetUrls: {}
	};
	win.document.body.innerHTML =
		'<main><form data-cs-form="lead-intake"><input name="email"><button type="submit">Send</button></form><button data-cs-consent-open>Cookie-Einstellungen</button></main>' +
		(options.youtube
			? `<div data-cs-widget="youtube-video" data-cs-youtube-id="dQw4w9WgXcQ">${options.youtubePoster ? '<img alt="Video still" src="/still.jpg">' : ''}</div>`
			: '') +
		consentBannerMarkup +
		'<script id="cs-page-context" type="application/json">' +
		JSON.stringify(context) +
		'</script>';
	if (options.cookie)
		win.document.cookie =
			'cs_consent=' + encodeURIComponent(JSON.stringify(options.cookie)) + '; Path=/';
	const order: string[] = [];
	let finishTracking: () => void = () => {};
	let finishVisit: (value: Response) => void = () => {};
	let linkAttempts = 0;
	const fetch = vi.fn(async (url: string, init?: RequestInit) => {
		order.push(url);
		if (
			url === '/api/runtime/v1/forms/attribution' &&
			options.attributionFailure &&
			!linkAttempts++
		)
			return new Response(null, { status: options.attributionFailure });
		if (url.startsWith('/api/runtime/v1/tracking')) {
			if (options.deferTracking)
				await new Promise<void>((resolve) => {
					finishTracking = resolve;
				});
			if (options.failTracking) return new Response(null, { status: 503 });
			return new Response(
				JSON.stringify({
					data: {
						gtmContainerId: 'GTM-TEST',
						bookingOptIn: options.inquiryOptIn,
						mappings: options.formMapping
							? [
									{
										event: 'form_submit',
										channel: 'browser',
										conversionId: 'AW-123456',
										conversionLabel: 'test-label'
									}
								]
							: [],
						consent: {
							mode: 'basic',
							policyVersion: 'cs-consent-v1',
							retentionDays: 180,
							ownMeasurement: 'statistics',
							...options.settings
						}
					}
				})
			);
		}
		if (url === '/visits' && options.deferVisit && JSON.parse(String(init?.body)).baselineOnly)
			return new Promise<Response>((resolve) => {
				finishVisit = resolve;
			});
		if (url === '/lead' && options.failLead) return new Response(null, { status: 503 });
		if (url === '/lead' && options.leadReceipt)
			return new Response(
				JSON.stringify({ data: { message: 'Danke', attributionReceipt: options.leadReceipt } })
			);
		if (url === '/api/runtime/v1/consent' && options.failConsent)
			return new Response(null, { status: 503 });
		return new Response(
			JSON.stringify({
				data: {
					visitId: 17,
					visitReceipt: 'page-receipt',
					bookingReceipt: 'proof',
					message: 'Danke'
				}
			})
		);
	});
	const frames: Array<() => void> = [];
	Object.assign(win, {
		requestAnimationFrame: (cb: () => void) =>
			options.deferPaint ? frames.push(cb) : setImmediate(cb),
		fetch,
		IntersectionObserver: class {
			observe() {}
			unobserve() {}
		}
	});
	const layer = () => (win as unknown as { dataLayer: Array<Record<string, unknown>> }).dataLayer;
	const bridge = () =>
		(
			win as unknown as {
				__csConsentV6: {
					snapshot: { revision: number; signals: Record<string, string> };
					applied: (revision: number, signals: Record<string, string>) => void;
				};
			}
		).__csConsentV6;
	const templateSource = consentTemplate
		.split('___SANDBOXED_JS_FOR_WEB_TEMPLATE___')[1]
		.split('___WEB_PERMISSIONS___')[0];
	let scriptLoaded = false;
	const runTemplate = (event = 'cs_consent_update') => {
		const apis: Record<string, unknown> = {
			copyFromWindow: (path: string) =>
				path.split('.').reduce<unknown>((v, k) => (v as Record<string, unknown>)?.[k], win),
			copyFromDataLayer: () => event,
			getType: (value: unknown) => typeof value,
			setDefaultConsentState: () => order.push('consent-default-api'),
			updateConsentState: () => order.push('consent-update-api'),
			callInWindow: (_path: string, revision: number, signals: Record<string, string>) =>
				bridge().applied(revision, signals)
		};
		runInNewContext('(function(){' + templateSource + '})()', {
			require: (name: string) => apis[name],
			data: {
				gtmOnSuccess: () => {},
				gtmOnFailure: () => {
					throw Error('Template failed');
				}
			}
		});
	};
	// Execute the real template against mocked sandbox APIs; never load third-party tags.
	const append = win.document.head.appendChild.bind(win.document.head);
	vi.spyOn(win.document.head, 'appendChild').mockImplementation((node) => {
		order.push('script');
		scriptLoaded = true;
		if (options.template !== false) runTemplate('gtm.init_consent');
		return append(node);
	});
	win.eval(await (await GET({} as never)).text());
	const push = layer().push.bind(layer());
	layer().push = (...items) => {
		const result = push(...items);
		items.forEach((item) => {
			if (item.event === 'cs_event') order.push('measurement:' + item.cs_event_name);
			if (item.event === 'cs_consent_update' && scriptLoaded && options.template !== false)
				runTemplate();
		});
		return result;
	};
	const settle = async () => {
		for (let i = 0; i < 10; i++) await new Promise<void>((resolve) => setImmediate(resolve));
	};
	await settle();
	const click = async (selector: string) => {
		win.document.querySelector<HTMLElement>(selector)!.click();
		await settle();
	};
	const signals = () => bridge()?.snapshot?.signals || layer()[0]?.[2];
	return {
		win,
		fetch,
		order,
		layer,
		bridge,
		runTemplate,
		signals,
		click,
		settle,
		finishTracking: () => finishTracking(),
		frame: () => frames.shift()?.(),
		finishVisit: () =>
			finishVisit(
				new Response(JSON.stringify({ data: { visitId: 17, visitReceipt: 'page-receipt' } }))
			),
		host: win.document.querySelector<HTMLElement>('#cs-consent')!,
		posts: (url: string) =>
			fetch.mock.calls
				.filter((call) => call[0] === url)
				.map((call) => JSON.parse(String(call[1]?.body)) as Record<string, unknown>)
	};
}
const saved = (extra: Record<string, unknown> = {}) => ({
	statistics: true,
	marketing: true,
	personalization: true,
	policyVersion: 'cs-consent-v1',
	evidenceRef: 'cs:' + crypto.randomUUID(),
	expiresAt: Date.now() + 86400000,
	...extra
});

describe('runtime v10 consent', () => {
	it('keeps only the original shared labels on a rejected, unchecked submission while visits are pending', async () => {
		const app = await mount({
			deferVisit: true,
			landing:
				'https://example.com/landing?utm_source=google&utm_medium=cpc&utm_campaign=123&utm_content=456&gclid=private&utm_term=secret'
		});
		await app.click('[data-cs-consent-reject]');
		app.win.history.replaceState({}, '', '/landing?utm_content=999');
		app.win.document
			.querySelector('form')!
			.dispatchEvent(new app.win.Event('submit', { bubbles: true, cancelable: true }));
		await app.settle();
		expect(app.posts('/lead')[0].landingLabels).toEqual({ campaign: '123', creative: '456' });
		expect(JSON.stringify(app.posts('/lead'))).not.toMatch(/private|secret|999|bookingOptIn/);
	});
	it('sends only a checked inquiry opt-in to intake and keeps banner denial intact', async () => {
		const app = await mount({ inquiryOptIn: true });
		await app.click('[data-cs-consent-reject]');
		const form = app.win.document.querySelector('form')!;
		const box = form.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
		expect(box.checked).toBe(false);
		const send = async () => {
			form.dispatchEvent(new app.win.Event('submit', { bubbles: true, cancelable: true }));
			await app.settle();
		};
		await send();
		expect(app.posts('/lead')[0]).not.toHaveProperty('bookingOptIn');
		box.checked = true;
		await send();
		expect(app.posts('/lead')[1].bookingOptIn).toEqual({
			kind: 'gclid',
			clickId: 'test',
			text: 'Ja, ich helfe Christoph Holz. Google darf diese Anfrage mitzählen.',
			receipt: 'proof'
		});
		expect(app.signals()).toMatchObject({ ad_user_data: 'denied' });
		expect(app.order).not.toContain('script');
	});
	it('coexists with form mappings, clears the selection on marketing grant and shows it again on rejection', async () => {
		const app = await mount({ inquiryOptIn: true, formMapping: true });
		const box = app.win.document.querySelector<HTMLInputElement>('form input[type="checkbox"]')!;
		expect(box.disabled).toBe(false);
		box.checked = true;
		await app.click('[data-cs-consent-accept]');
		expect(box.disabled).toBe(true);
		expect(box.checked).toBe(false);
		await app.click('main [data-cs-consent-open]');
		await app.click('[data-cs-consent-reject]');
		expect(box.disabled).toBe(false);
		expect(box.checked).toBe(false);
	});
	it('starts the visit before paint but waits for a rendering opportunity before GTM', async () => {
		const app = await mount({ settings: { mode: 'advanced' }, deferPaint: true });
		expect(app.posts('/visits')).toHaveLength(1);
		app.frame();
		expect(app.order).not.toContain('script');
		app.frame();
		expect(app.order.filter((x) => x === 'script')).toHaveLength(1);
	});
	it.each([
		[503, 2],
		[403, 1]
	])('handles attribution HTTP %i without repeating the inquiry', async (status, count) => {
		const app = await mount({ leadReceipt: 'receipt', attributionFailure: status });
		await app.click('[data-cs-consent-accept]');
		app.win.document
			.querySelector('form')!
			.dispatchEvent(new app.win.Event('submit', { bubbles: true, cancelable: true }));
		await app.settle();
		await new Promise((resolve) => setTimeout(resolve, 450));
		expect(app.posts('/lead')).toHaveLength(1);
		expect(app.posts('/api/runtime/v1/forms/attribution')).toHaveLength(count);
	});
	it('preserves an authored still until the visitor plays the video', async () => {
		const app = await mount({ youtube: true, youtubePoster: true });
		expect(
			app.win.document.querySelector('[data-cs-widget="youtube-video"] img')?.getAttribute('src')
		).toBe('/still.jpg');
		await app.click('[data-cs-video-play]');
		expect(app.win.document.querySelector('[data-cs-widget="youtube-video"] img')).toBeNull();
		expect(app.win.document.querySelector('iframe[src*="youtube-nocookie.com"]')).not.toBeNull();
	});
	it('lets a visitor play a YouTube video after rejecting Marketing without changing consent', async () => {
		const app = await mount({ youtube: true });
		await app.click('[data-cs-consent-reject]');
		const before = app.signals();
		expect(before).toMatchObject({ ad_user_data: 'denied' });
		expect(app.win.document.querySelector('iframe[src*="youtube"]')).toBeNull();
		await app.click('[data-cs-video-play]');
		const frame = app.win.document.querySelector('iframe[src*="youtube-nocookie.com"]');
		expect(frame).not.toBeNull();
		expect(frame?.getAttribute('src')).toContain('autoplay=1');
		expect(app.signals()).toEqual(before);
		expect(app.layer().filter((event) => event.cs_event_name === 'video_play')).toHaveLength(0);
	});

	it('uses the latest explicit selection made before policy loading completes', async () => {
		const app = await mount({ deferTracking: true });
		await app.click('[data-cs-consent-accept]');
		await app.click('[data-cs-consent-reject]');
		app.finishTracking();
		await app.settle();
		expect(app.signals()).toMatchObject({ ad_user_data: 'denied' });
		expect(app.posts('/api/runtime/v1/consent')[0]).toMatchObject({ adUserDataConsent: 'DENIED' });
	});
	it('retains a custom settings choice made while policy settings load', async () => {
		const app = await mount({ deferTracking: true });
		await app.click('[data-cs-consent-settings]');
		app.win.document.querySelector<HTMLInputElement>(
			'[data-cs-consent-category="statistics"]'
		)!.checked = true;
		await app.click('[data-cs-consent-save]');
		app.finishTracking();
		await app.settle();
		expect(app.signals()).toMatchObject({ analytics_storage: 'granted', ad_user_data: 'denied' });
		expect(app.posts('/api/runtime/v1/consent')[0]).toMatchObject({ adUserDataConsent: 'DENIED' });
	});
	it('retains an early selection after an outside click and Escape', async () => {
		const app = await mount({ deferTracking: true });
		await app.click('[data-cs-consent-accept]');
		await app.click('main');
		app.host.dispatchEvent(new app.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		expect(app.host.hidden).toBe(false);
		expect(app.win.document.cookie).not.toMatch(/cs_consent=[^;]+/);
		expect(app.posts('/api/runtime/v1/consent')).toHaveLength(0);
		app.finishTracking();
		await app.settle();
		expect(app.host.hidden).toBe(true);
		expect(app.win.document.cookie).toContain('cs_consent=');
		expect(app.signals()).toMatchObject({ ad_user_data: 'granted' });
		expect(app.posts('/api/runtime/v1/consent')[0]).toMatchObject({ adUserDataConsent: 'GRANTED' });
	});
	it('does not apply an early choice if the campaign policy cannot be loaded', async () => {
		const app = await mount({ deferTracking: true, failTracking: true });
		await app.click('[data-cs-consent-accept]');
		app.finishTracking();
		await app.settle();
		expect(app.host.hidden).toBe(false);
		expect(app.host.querySelector('[data-cs-consent-status]')?.textContent).toContain('neu');
		expect(app.win.document.cookie).not.toMatch(/cs_consent=[^;]+/);
		expect(app.signals()).toMatchObject({ ad_user_data: 'denied' });
		expect(app.posts('/api/runtime/v1/consent')).toHaveLength(0);
	});
	it('shows an error if the policy request stalls', async () => {
		const app = await mount({ deferTracking: true });
		await app.click('[data-cs-consent-accept]');
		await new Promise<void>((resolve) => setTimeout(resolve, 10100));
		await app.settle();
		expect(app.host.hidden).toBe(false);
		expect(app.host.querySelector('[data-cs-consent-status]')?.textContent).toContain('neu');
		expect(app.win.document.cookie).not.toMatch(/cs_consent=[^;]+/);
		expect(app.signals()).toMatchObject({ ad_user_data: 'denied' });
	}, 15000);
	it.each([
		{ selector: '[data-cs-consent-accept]', marketing: true },
		{ selector: '[data-cs-consent-reject]', marketing: false }
	])(
		'applies an early explicit choice after the campaign policy loads: $selector',
		async ({ selector, marketing }) => {
			const app = await mount({
				deferTracking: true,
				settings: { policyVersion: 'campaign-policy-v2' }
			});
			await app.click(selector);
			expect(app.win.document.cookie).not.toContain('cs_consent=');
			expect(app.signals()).toMatchObject({ ad_user_data: 'denied' });
			app.finishTracking();
			await app.settle();
			expect(app.host.hidden).toBe(true);
			const value = app.win.document.cookie
				.split('; ')
				.find((part) => part.startsWith('cs_consent='));
			expect(value).toBeDefined();
			const choice = JSON.parse(decodeURIComponent(value!.slice('cs_consent='.length)));
			expect(choice).toMatchObject({ marketing, policyVersion: 'campaign-policy-v2' });
			expect(app.posts('/api/runtime/v1/consent')[0]).toMatchObject({
				adUserDataConsent: marketing ? 'GRANTED' : 'DENIED'
			});
		}
	);

	it('submits immediately and links the form once the delayed consented visit is ready', async () => {
		const app = await mount({ deferVisit: true, leadReceipt: 'signed-form-receipt' });
		await app.click('[data-cs-consent-accept]');
		app.win.document
			.querySelector('form')!
			.dispatchEvent(new app.win.Event('submit', { bubbles: true, cancelable: true }));
		await app.settle();
		expect(app.posts('/lead')).toHaveLength(1);
		expect(app.posts('/api/runtime/v1/forms/attribution')).toHaveLength(0);
		app.finishVisit();
		await app.settle();
		expect(app.posts('/api/runtime/v1/forms/attribution')).toEqual([
			{
				campaignPageId: 222,
				visitId: 17,
				visitReceipt: 'page-receipt',
				attributionReceipt: 'signed-form-receipt'
			}
		]);
	});
	it('does not retroactively link a submission made before a consent choice', async () => {
		const app = await mount({ deferVisit: true, leadReceipt: 'signed-form-receipt' });
		app.win.document
			.querySelector('form')!
			.dispatchEvent(new app.win.Event('submit', { bubbles: true, cancelable: true }));
		await app.settle();
		expect(app.posts('/lead')).toHaveLength(1);
		await app.click('[data-cs-consent-accept]');
		app.finishVisit();
		await app.settle();
		expect(app.posts('/api/runtime/v1/forms/attribution')).toHaveLength(0);
	});
	it('does not link attribution when optional consent was rejected', async () => {
		const app = await mount({ leadReceipt: 'signed-form-receipt' });
		await app.click('[data-cs-consent-reject]');
		app.win.document
			.querySelector('form')!
			.dispatchEvent(new app.win.Event('submit', { bubbles: true, cancelable: true }));
		await app.settle();
		expect(app.posts('/lead')).toHaveLength(1);
		expect(app.posts('/api/runtime/v1/forms/attribution')).toHaveLength(0);
	});
	it('does not link attribution if consent is withdrawn before the visit resolves', async () => {
		const app = await mount({ deferVisit: true, leadReceipt: 'signed-form-receipt' });
		await app.click('[data-cs-consent-accept]');
		app.win.document
			.querySelector('form')!
			.dispatchEvent(new app.win.Event('submit', { bubbles: true, cancelable: true }));
		await app.settle();
		await app.click('main [data-cs-consent-open]');
		await app.click('[data-cs-consent-reject]');
		app.finishVisit();
		await app.settle();
		expect(app.posts('/api/runtime/v1/forms/attribution')).toHaveLength(0);
	});
	it('emits one mapped GTM event after a successful consented submission', async () => {
		const app = await mount({ formMapping: true });
		await app.click('[data-cs-consent-accept]');
		app.win.document
			.querySelector('form')!
			.dispatchEvent(new app.win.Event('submit', { bubbles: true, cancelable: true }));
		await app.settle();
		const conversions = app.layer().filter((event) => event.cs_event_name === 'form_submit');
		expect(conversions).toHaveLength(1);
		expect(conversions[0]).toMatchObject({
			cs_ads_conversion_id: '123456',
			cs_ads_conversion_label: 'test-label'
		});
	});
	it('does not emit a conversion for a failed submission or a basic-mode denial', async () => {
		for (const options of [{ failLead: true }, { failLead: false }]) {
			const app = await mount({ ...options, formMapping: true });
			await app.click(options.failLead ? '[data-cs-consent-accept]' : '[data-cs-consent-reject]');
			app.win.document
				.querySelector('form')!
				.dispatchEvent(new app.win.Event('submit', { bubbles: true, cancelable: true }));
			await app.settle();
			expect(app.posts('/lead')).toHaveLength(1);
			expect(app.layer().filter((event) => event.cs_event_name === 'form_submit')).toHaveLength(0);
		}
	});
	it('exposes the mapped form event with denied signals in advanced mode', async () => {
		const app = await mount({ settings: { mode: 'advanced' }, formMapping: true });
		app.win.document
			.querySelector('form')!
			.dispatchEvent(new app.win.Event('submit', { bubbles: true, cancelable: true }));
		await app.settle();
		expect(app.signals()).toEqual({
			ad_storage: 'denied',
			analytics_storage: 'denied',
			ad_user_data: 'denied',
			ad_personalization: 'denied'
		});
		expect(app.layer().filter((event) => event.cs_event_name === 'form_submit')).toHaveLength(1);
	});
	it('records a cookieless baseline visit before any consent choice', async () => {
		const app = await mount();
		expect(app.posts('/visits')).toEqual([
			{ campaignPageId: 222, pageUrl: '/landing?gclid=test', baselineOnly: true }
		]);
		expect(app.win.document.cookie).not.toContain('cs_vid=');
		expect(app.order).not.toContain('script');
		expect(app.posts('/api/runtime/v1/events')).toHaveLength(0);
	});
	it('does not request YouTube resources in preview or before a visitor presses play', async () => {
		for (const preview of [true, false]) {
			const app = await mount({ preview, youtube: true });
			expect(app.win.document.querySelector('script[src*="youtube"]')).toBeNull();
			expect(app.win.document.querySelector('iframe')).toBeNull();
			expect(
				app.win.document.querySelector('[data-cs-widget="youtube-video"]')?.textContent
			).toContain(preview ? 'Video-Vorschau' : 'Video abspielen');
		}
	});
	it('does not load or track a video until played, even in advanced mode with consent denied', async () => {
		const app = await mount({ youtube: true, settings: { mode: 'advanced' } });
		expect(app.win.document.querySelector('iframe[src*="youtube"]')).toBeNull();
		await app.click('[data-cs-video-play]');
		expect(app.win.document.querySelector('iframe[src*="youtube-nocookie.com"]')).not.toBeNull();
		expect(app.win.document.querySelector('script[src*="youtube"]')).toBeNull();
		expect(app.layer().filter((event) => event.cs_event_name === 'video_play')).toHaveLength(0);
		expect(app.signals()).toMatchObject({ ad_user_data: 'denied' });
	});
	it('does not report video playback when only Statistics is granted', async () => {
		const app = await mount({ youtube: true });
		await app.click('[data-cs-consent-settings]');
		app.win.document.querySelector<HTMLInputElement>(
			'[data-cs-consent-category="statistics"]'
		)!.checked = true;
		await app.click('[data-cs-consent-save]');
		await app.click('[data-cs-video-play]');
		expect(app.win.document.querySelector('iframe[src*="youtube-nocookie.com"]')).not.toBeNull();
		expect(app.layer().filter((event) => event.cs_event_name === 'video_play')).toHaveLength(0);
		expect(app.posts('/cta')).toHaveLength(0);
	});
	it('keeps the video playable when a visitor withdraws Marketing consent', async () => {
		const app = await mount({ youtube: true });
		await app.click('[data-cs-consent-accept]');
		await app.click('[data-cs-video-play]');
		const frame = app.win.document.querySelector('iframe[src*="youtube-nocookie.com"]');
		expect(frame).not.toBeNull();
		await app.click('main [data-cs-consent-open]');
		await app.click('[data-cs-consent-reject]');
		expect(app.win.document.querySelector('iframe[src*="youtube-nocookie.com"]')).toBe(frame);
		expect(app.signals()).toMatchObject({ ad_user_data: 'denied' });
	});
	it('reports a confirmed play once only when Marketing is granted', async () => {
		const app = await mount({ youtube: true });
		let onStateChange: ((event: { data: number }) => void) | undefined;
		let onReady: ((event: { target: { getPlayerState: () => number } }) => void) | undefined;
		Object.assign(app.win, {
			YT: {
				PlayerState: { PLAYING: 1 },
				Player: class {
					constructor(
						_iframe: unknown,
						options: {
							events: {
								onStateChange: (event: { data: number }) => void;
								onReady: (event: { target: { getPlayerState: () => number } }) => void;
							};
						}
					) {
						onStateChange = options.events.onStateChange;
						onReady = options.events.onReady;
					}
				}
			}
		});
		await app.click('[data-cs-consent-accept]');
		await app.click('[data-cs-video-play]');
		expect(onStateChange).toBeDefined();
		onReady!({ target: { getPlayerState: () => 1 } });
		onStateChange!({ data: 1 });
		onStateChange!({ data: 1 });
		await app.settle();
		expect(app.layer().filter((event) => event.cs_event_name === 'video_play')).toHaveLength(1);
	});
	it('does not report a delayed player event after Marketing is withdrawn', async () => {
		const app = await mount({ youtube: true });
		let onReady: ((event: { target: { getPlayerState: () => number } }) => void) | undefined;
		Object.assign(app.win, {
			YT: {
				PlayerState: { PLAYING: 1 },
				Player: class {
					constructor(
						_iframe: unknown,
						options: {
							events: { onReady: (event: { target: { getPlayerState: () => number } }) => void };
						}
					) {
						onReady = options.events.onReady;
					}
				}
			}
		});
		await app.click('[data-cs-consent-accept]');
		await app.click('[data-cs-video-play]');
		expect(onReady).toBeDefined();
		await app.click('main [data-cs-consent-open]');
		await app.click('[data-cs-consent-reject]');
		onReady!({ target: { getPlayerState: () => 1 } });
		await app.settle();
		expect(app.layer().filter((event) => event.cs_event_name === 'video_play')).toHaveLength(0);
		expect(app.win.document.querySelector('iframe[src*="youtube-nocookie.com"]')).not.toBeNull();
	});
	it('preserves the reading position on restore and prevents scrolling after an explicit choice', async () => {
		const restored = await mount({ cookie: saved() });
		expect(restored.win.document.activeElement).toBe(restored.win.document.body);
		const app = await mount();
		const focus = vi.spyOn(
			app.win.document.querySelector<HTMLElement>('main [data-cs-consent-open]')!,
			'focus'
		);
		await app.click('[data-cs-consent-accept]');
		expect(focus).toHaveBeenCalledWith({ preventScroll: true });
	});
	it('captures Marketing-only click context and refreshes it when Marketing is granted later', async () => {
		const app = await mount();
		await app.click('[data-cs-consent-settings]');
		app.win.document.querySelector<HTMLInputElement>(
			'[data-cs-consent-category="marketing"]'
		)!.checked = true;
		await app.click('[data-cs-consent-save]');
		expect(app.posts('/visits')).toEqual([
			{ campaignPageId: 222, pageUrl: '/landing?gclid=test', baselineOnly: true },
			{
				campaignPageId: 222,
				pageUrl: '/landing?gclid=test',
				consentOnly: true,
				visitReceipt: 'page-receipt'
			}
		]);
		expect(app.posts('/api/runtime/v1/events')).toHaveLength(0);
		const later = await mount();
		await later.click('[data-cs-consent-reject]');
		await later.click('main [data-cs-consent-open]');
		await later.click('[data-cs-consent-accept]');
		expect(later.posts('/visits')).toHaveLength(3);
		expect(later.posts('/visits')[2].pageUrl).toBe('/landing?gclid=test');
	});
	it('does not persist an obsolete grant while visit creation is still pending', async () => {
		const app = await mount({ deferVisit: true });
		await app.click('[data-cs-consent-accept]');
		await app.click('main [data-cs-consent-open]');
		await app.click('[data-cs-consent-reject]');
		app.finishVisit();
		await app.settle();
		expect(app.posts('/api/runtime/v1/consent').map((p) => p.adUserDataConsent)).toEqual([
			'DENIED'
		]);
	});
	it('uses the GTM consent API before releasing measurement events', async () => {
		const app = await mount();
		await app.click('[data-cs-consent-accept]');
		expect(app.order.indexOf('consent-update-api')).toBeLessThan(
			app.order.indexOf('measurement:page_view')
		);
		expect(app.layer().filter((e) => e[0] === 'consent' && e[1] === 'update')).toEqual([]);
	});
	it('buffers tags without the installed template and ignores a stale grant after withdrawal', async () => {
		const app = await mount({ template: false });
		await app.click('[data-cs-consent-accept]');
		const stale = app.bridge().snapshot;
		expect(app.layer().filter((e) => e.event === 'cs_event')).toHaveLength(0);
		await app.click('main [data-cs-consent-open]');
		await app.click('[data-cs-consent-reject]');
		app.bridge().applied(stale.revision, stale.signals);
		expect(app.layer().filter((e) => e.event === 'cs_event')).toHaveLength(0);
		app.runTemplate();
		expect(app.signals()).toMatchObject({ ad_storage: 'denied', analytics_storage: 'denied' });
		expect(app.layer().filter((e) => e.event === 'cs_event')).toHaveLength(0);
	});
	it('applies the latest snapshot when queued updates arrive after a rapid withdrawal', async () => {
		const app = await mount({ template: false, settings: { mode: 'advanced' } });
		await app.click('[data-cs-consent-accept]');
		await app.click('main [data-cs-consent-open]');
		await app.click('[data-cs-consent-reject]');
		app.runTemplate('gtm.init_consent');
		expect(app.signals()).toMatchObject({ ad_storage: 'denied', analytics_storage: 'denied' });
		expect(app.layer().some((e) => e.cs_event_name === 'page_view')).toBe(false);
	});
	it('defaults all four signals to denied before any Google insertion, with basic mode silent', async () => {
		const app = await mount();
		expect(app.layer()[0]).toMatchObject({
			0: 'consent',
			1: 'default',
			2: {
				ad_storage: 'denied',
				analytics_storage: 'denied',
				ad_user_data: 'denied',
				ad_personalization: 'denied',
				wait_for_update: 500
			}
		});
		expect(app.layer()[1]).toMatchObject({ 0: 'set', 1: 'ads_data_redaction', 2: true });
		expect(app.layer()[2]).toMatchObject({ 0: 'set', 1: 'url_passthrough', 2: true });
		expect(app.order).not.toContain('script');
		expect(app.posts('/visits')).toHaveLength(1);
		expect(app.host.hidden).toBe(false);
	});

	it('keeps the banner open after an outside click before tracking settings load', async () => {
		const app = await mount({ deferTracking: true });
		await app.click('main');
		app.finishTracking();
		await app.settle();
		expect(app.host.hidden).toBe(false);
		expect(app.posts('/api/runtime/v1/consent')).toHaveLength(0);
	});
	it('keeps advertising consent denied while necessary platform measurement runs', async () => {
		const app = await mount({ settings: { ownMeasurement: 'necessary' } });
		await app.click('main');
		expect(app.host.hidden).toBe(false);
		expect(app.posts('/visits')).toHaveLength(2);
		expect(app.layer().filter((e) => e[0] === 'consent')).toHaveLength(1);
		expect(app.posts('/api/runtime/v1/consent')).toHaveLength(0);
	});
	it('requires a choice after an outside click or Escape', async () => {
		const app = await mount();
		expect(app.host.querySelector('[data-cs-consent-close]')).toBeNull();
		await app.click('main');
		expect(app.host.hidden).toBe(false);
		expect(app.layer().filter((e) => e[0] === 'consent')).toHaveLength(1);
		expect(app.posts('/api/runtime/v1/consent')).toHaveLength(0);
		expect(app.posts('/visits')).toHaveLength(1);
		expect(app.win.document.cookie).not.toMatch(/(?:^|;\s*)cs_consent=[^;\s]+/);
		await app.click('main [data-cs-consent-open]');
		expect(app.host.hidden).toBe(false);
		app.host.dispatchEvent(new app.win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
		expect(app.host.hidden).toBe(false);
		expect(app.posts('/api/runtime/v1/consent')).toHaveLength(0);
	});
	it('keeps a remembered choice until preference changes are saved', async () => {
		const app = await mount({ cookie: saved() });
		const cookie = app.win.document.cookie;
		const signals = app.signals();
		const posts = app.posts('/api/runtime/v1/consent').length;
		await app.click('main [data-cs-consent-open]');
		app.win.document.querySelector<HTMLInputElement>(
			'[data-cs-consent-category="marketing"]'
		)!.checked = false;
		await app.click('main');
		expect(app.host.hidden).toBe(false);
		expect(app.signals()).toEqual(signals);
		expect(app.win.document.cookie).toBe(cookie);
		expect(app.posts('/api/runtime/v1/consent')).toHaveLength(posts);
	});
	it('accepts all, records real evidence after visit resolution and remembers the choice', async () => {
		const app = await mount({ deferVisit: true });
		await app.click('[data-cs-consent-accept]');
		expect(app.signals()).toEqual({
			ad_storage: 'granted',
			analytics_storage: 'granted',
			ad_user_data: 'granted',
			ad_personalization: 'granted'
		});
		expect(app.posts('/api/runtime/v1/consent')).toHaveLength(0);
		app.finishVisit();
		await app.settle();
		expect(app.posts('/api/runtime/v1/consent')[0]).toMatchObject({
			visitId: 17,
			adUserDataConsent: 'GRANTED',
			policyVersion: 'cs-consent-v1',
			evidenceRef: expect.stringMatching(/^cs:/),
			expiresAt: expect.any(String)
		});
		expect(app.win.document.cookie).toContain('cs_consent=');
		expect(app.host.hidden).toBe(true);
		expect(app.win.document.querySelector('script[src*="gtm.js"]')).not.toBeNull();
	});
	it('rejects optional measurement while keeping the baseline visit and recording consent', async () => {
		const app = await mount();
		await app.click('[data-cs-consent-reject]');
		expect(app.signals()).toMatchObject({ ad_storage: 'denied', analytics_storage: 'denied' });
		expect(app.order).not.toContain('script');
		expect(app.posts('/visits')).toEqual([
			{ campaignPageId: 222, pageUrl: '/landing?gclid=test', baselineOnly: true },
			{ campaignPageId: 222, pageUrl: '/landing', consentOnly: true, visitReceipt: 'page-receipt' }
		]);
		expect(app.posts('/api/runtime/v1/consent')[0]).toMatchObject({ adUserDataConsent: 'DENIED' });
		expect(app.posts('/api/runtime/v1/events')).toHaveLength(0);
	});
	it('maps a statistics-only choice and supports live withdrawal through the footer hook', async () => {
		const app = await mount();
		await app.click('[data-cs-consent-settings]');
		app.win.document.querySelector<HTMLInputElement>(
			'[data-cs-consent-category="statistics"]'
		)!.checked = true;
		await app.click('[data-cs-consent-save]');
		expect(app.signals()).toEqual({
			ad_storage: 'denied',
			analytics_storage: 'granted',
			ad_user_data: 'denied',
			ad_personalization: 'denied'
		});
		await app.click('main [data-cs-consent-open]');
		expect(app.host.hidden).toBe(false);
		await app.click('[data-cs-consent-reject]');
		expect(app.posts('/api/runtime/v1/consent').at(-1)).toMatchObject({
			adUserDataConsent: 'DENIED'
		});
		expect(app.signals()).toMatchObject({ analytics_storage: 'denied' });
	});
	it.each(['advanced', 'basic'] as const)(
		'sends one page view per destination across acceptance in %s mode',
		async (mode) => {
			const app = await mount({ settings: { mode } });
			const views = () => app.layer().filter((e) => e.cs_event_name === 'page_view');
			expect(views()).toHaveLength(mode === 'advanced' ? 1 : 0);
			await app.click('[data-cs-consent-accept]');
			expect(views()).toHaveLength(1);
			app.win.dispatchEvent(new app.win.Event('pagehide'));
			await app.settle();
			const events = app
				.posts('/api/runtime/v1/events')
				.flatMap((batch) => batch.events as { name: string }[]);
			expect(events.filter((e) => e.name === 'page_view')).toHaveLength(1);
		}
	);
	it('delivers one page view when acceptance precedes GTM loading', async () => {
		const app = await mount({ settings: { mode: 'advanced' }, deferPaint: true });
		await app.click('[data-cs-consent-accept]');
		app.frame();
		app.frame();
		expect(app.layer().filter((e) => e.cs_event_name === 'page_view')).toHaveLength(1);
	});
	it('supports advanced cookieless tags without enabling Campaign Studio statistics', async () => {
		const app = await mount({ settings: { mode: 'advanced' } });
		expect(app.order).toContain('script');
		expect(app.layer()[0]).toMatchObject({ 0: 'consent', 1: 'default' });
		expect(app.posts('/visits')).toHaveLength(1);
		expect(app.layer().find((e) => e.cs_event_name === 'page_view')).toBeDefined();
	});
	it('updates all Google consent signals through the advanced v8 choice lifecycle', async () => {
		const app = await mount({ settings: { mode: 'advanced' } });
		const denied = {
			ad_storage: 'denied',
			analytics_storage: 'denied',
			ad_user_data: 'denied',
			ad_personalization: 'denied'
		};
		const granted = {
			ad_storage: 'granted',
			analytics_storage: 'granted',
			ad_user_data: 'granted',
			ad_personalization: 'granted'
		};
		expect(app.host.hidden).toBe(false);
		expect(app.signals()).toEqual(denied);
		expect(app.order).toContain('script');
		expect(app.layer().some((e) => e.cs_event_name === 'page_view')).toBe(true);

		await app.click('[data-cs-consent-accept]');
		expect(app.signals()).toEqual(granted);
		await app.click('main [data-cs-consent-open]');
		await app.click('[data-cs-consent-save]');
		expect(app.signals()).toEqual(granted);
		await app.click('main [data-cs-consent-open]');
		for (const category of ['statistics', 'marketing', 'personalization']) {
			app.win.document.querySelector<HTMLInputElement>(
				`[data-cs-consent-category="${category}"]`
			)!.checked = false;
		}
		await app.click('[data-cs-consent-save]');
		expect(app.signals()).toEqual(denied);
		expect(app.posts('/api/runtime/v1/consent').at(-1)).toMatchObject({
			adUserDataConsent: 'DENIED'
		});
	});
	it('restores only current unexpired choices and records them on the new visit', async () => {
		const app = await mount({ cookie: saved() });
		expect(app.host.hidden).toBe(true);
		expect(app.posts('/api/runtime/v1/consent')).toHaveLength(1);
		for (const cookie of [
			saved({ expiresAt: Date.now() - 1 }),
			saved({ policyVersion: 'old' }),
			saved({ statistics: 'yes' })
		]) {
			const invalid = await mount({ cookie });
			expect(invalid.host.hidden).toBe(false);
			expect(invalid.posts('/visits')).toHaveLength(1);
		}
	});
	it('never sends preview consent, visits, Google tags or cookies', async () => {
		const app = await mount({ preview: true, cookie: saved() });
		await app.click('[data-cs-consent-accept]');
		expect(app.fetch).not.toHaveBeenCalled();
		expect(app.layer()).toHaveLength(0);
		expect(app.order).not.toContain('script');
	});
	it('keeps denied offline behavior safe and exposes a retry if recording fails', async () => {
		const app = await mount({ failConsent: true });
		await app.click('[data-cs-consent-reject]');
		expect(app.host.hidden).toBe(false);
		expect(app.host.querySelector('[role="status"]')!.textContent).toContain('nicht gespeichert');
	});
});
