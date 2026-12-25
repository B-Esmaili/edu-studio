// Live provider acceptance scenarios for the P3 exit criteria (docs section
// 22.2): build a scene through tools, preview it and repair one injected
// error. Unit tests drive the same runner with MockProvider; the CLI in
// scripts/ai-live.ts drives it with a real provider through the server proxy.

import type { SceneNode } from '../../core/ir/types.ts';
import type { ModuleRegistry } from '../../core/module/sdk.ts';
import { validateDocument } from '../../core/scene/validate.ts';
import type { FontProvider } from '../../core/text/index.ts';
import { createBlankDocument } from '../blankDocument.ts';
import { createHttpProvider } from '../providers/httpProvider.ts';
import type { AiProvider, ToolDefinition } from '../provider.ts';
import { handleChatRequest } from '../server/proxy.ts';
import type { ProviderConfig } from '../server/providerConfig.ts';
import { runAiTurn, type AiSessionEvent, type AiToolHost, type AiToolLogEntry } from '../session.ts';
import { ToolServer, type PreviewRenderer, type ToolOutcome } from '../tools/toolServer.ts';

/** Error code sent back to the model when the first patch is rejected. */
export const INJECTED_ERROR_CODE = 'ANIM_PROPERTY_UNKNOWN';

export interface LiveAssertions {
	defaultLocale?: string;
	requiredNodeTypes: string[];
	textLang?: string;
	minAnimations?: number;
	minPreviews?: number;
	expectRepair?: boolean;
}

export interface LiveScenario {
	id: string;
	title: string;
	contentLocale: string;
	userMessage: string;
	maxToolCalls?: number;
	/** Reject the first apply_patch with INJECTED_ERROR_CODE. */
	injectError?: boolean;
	assertions: LiveAssertions;
}

export const LIVE_SCENARIOS: LiveScenario[] = [
	{
		id: 'en-scene',
		title: 'English: sphere, vector arrow, label, one animation, preview',
		contentLocale: 'en',
		userMessage:
			'Build a scene with a sphere, an arrow vector, one English text label, and one fade-in animation on the sphere. Preview the scene, then answer briefly in English.',
		assertions: {
			defaultLocale: 'en',
			requiredNodeTypes: ['primitive.sphere', 'primitive.arrow', 'core.text'],
			textLang: 'en',
			minAnimations: 1,
			minPreviews: 1
		}
	},
	{
		id: 'fa-scene',
		title: 'Persian: sphere, vector arrow, Persian label, one animation, preview',
		contentLocale: 'fa',
		userMessage:
			'یک صحنه با یک کره، یک بردار پیکان، یک برچسب متن فارسی و یک انیمیشن محو شدن روی کره بساز. صحنه را پیش‌نمایش بگیر و سپس کوتاه به فارسی پاسخ بده.',
		assertions: {
			defaultLocale: 'fa',
			requiredNodeTypes: ['primitive.sphere', 'primitive.arrow', 'core.text'],
			textLang: 'fa',
			minAnimations: 1,
			minPreviews: 1
		}
	},
	{
		id: 'repair-injected-error',
		title: 'Repair: first apply_patch is rejected, the model repairs it',
		contentLocale: 'en',
		userMessage:
			'Build a scene with a sphere, an arrow vector, one English text label, and one fade-in animation on the sphere. Preview the scene, then answer briefly in English.',
		injectError: true,
		assertions: {
			defaultLocale: 'en',
			requiredNodeTypes: ['primitive.sphere', 'primitive.arrow', 'core.text'],
			textLang: 'en',
			minAnimations: 1,
			minPreviews: 1,
			expectRepair: true
		}
	}
];

export interface LiveRunEnv {
	fonts: FontProvider;
	registry: ModuleRegistry;
	provider: AiProvider;
	signal?: AbortSignal;
}

export interface LiveRunResult {
	id: string;
	passed: boolean;
	failures: string[];
	revision: number;
	previews: number;
	toolCalls: number;
	toolLog: AiToolLogEntry[];
	finalText: string;
}

function collectNodes(nodes: readonly SceneNode[]): SceneNode[] {
	const out: SceneNode[] = [];
	const visit = (list: readonly SceneNode[]): void => {
		for (const node of list) {
			out.push(node);
			if (node.children) visit(node.children);
		}
	};
	visit(nodes);
	return out;
}

/** Wrap a ToolServer so the first apply_patch fails with a validation error. */
function withInjectedError(tools: ToolServer): AiToolHost {
	let injected = false;
	return {
		get toolDefinitions(): ToolDefinition[] {
			return tools.toolDefinitions;
		},
		getCapabilityDescriptor: () => tools.getCapabilityDescriptor(),
		async execute(name: string, input: unknown): Promise<ToolOutcome> {
			if (!injected && name === 'apply_patch') {
				injected = true;
				return {
					ok: false,
					injected: true,
					revision: tools.getRevision(),
					issues: [
						{
							code: INJECTED_ERROR_CODE,
							severity: 'error',
							path: 'animations/0/property',
							hint: 'Animation property "opacity.typo" is not valid. Read the animation schema and use a supported path such as "opacity".'
						}
					]
				};
			}
			return tools.execute(name, input);
		}
	};
}

export async function runAcceptanceScenario(
	scenario: LiveScenario,
	env: LiveRunEnv
): Promise<LiveRunResult> {
	let previews = 0;
	const preview: PreviewRenderer = {
		render(request) {
			previews += 1;
			const frame = request.runtime.evaluate(request.time);
			return {
				image: {
					ref: `preview/${request.revision}/${request.time}`,
					mime: 'image/jpeg',
					dataUrl: 'data:image/jpeg;base64,AAAA'
				},
				issues: [],
				stats: { items: frame.stats.items, glyphs: frame.stats.glyphs },
				ms: 1
			};
		}
	};
	const server = new ToolServer({
		document: createBlankDocument(scenario.contentLocale),
		registry: env.registry,
		fonts: env.fonts,
		preview
	});
	const host = scenario.injectError ? withInjectedError(server) : server;
	const events: AiSessionEvent[] = [];
	const result = await runAiTurn({
		provider: env.provider,
		tools: host,
		userMessage: scenario.userMessage,
		...(env.signal ? { signal: env.signal } : {}),
		...(scenario.maxToolCalls !== undefined ? { maxToolCalls: scenario.maxToolCalls } : {}),
		onEvent: (event) => events.push(event)
	});

	const failures: string[] = [];
	const assertions = scenario.assertions;
	const doc = server.getDocument();
	const nodes = collectNodes(doc.nodes);
	const types = nodes.map((node) => node.type);

	if (!result.ok) {
		failures.push(
			`turn stopped: ${result.stopped?.reason ?? 'unknown'} (${result.stopped?.message ?? ''})`
		);
	}
	if (result.text.trim().length === 0) failures.push('final answer text is empty');
	if (doc.revision < 1) failures.push(`expected at least revision 1, got ${doc.revision}`);
	if (assertions.defaultLocale !== undefined && doc.defaultLocale !== assertions.defaultLocale) {
		failures.push(
			`defaultLocale is "${doc.defaultLocale}", expected "${assertions.defaultLocale}"`
		);
	}
	for (const type of assertions.requiredNodeTypes) {
		if (!types.includes(type)) failures.push(`missing node type "${type}"`);
	}
	if (assertions.textLang !== undefined) {
		const texts = nodes.filter((node) => node.type === 'core.text');
		if (texts.length === 0) failures.push('expected at least one text node');
		for (const text of texts) {
			const props = (text.props ?? {}) as {
				text?: { lang?: string };
				typography?: { lang?: string };
			};
			if (props.text?.lang !== assertions.textLang) {
				failures.push(
					`text node "${text.id}" has lang "${props.text?.lang}", expected "${assertions.textLang}"`
				);
			}
			if (props.typography?.lang !== assertions.textLang) {
				failures.push(
					`text node "${text.id}" typography lang is "${props.typography?.lang}", expected "${assertions.textLang}"`
				);
			}
		}
	}
	if (assertions.minAnimations !== undefined && doc.animations.length < assertions.minAnimations) {
		failures.push(
			`expected at least ${assertions.minAnimations} animations, got ${doc.animations.length}`
		);
	}
	if (assertions.minPreviews !== undefined && previews < assertions.minPreviews) {
		failures.push(`expected at least ${assertions.minPreviews} previews, got ${previews}`);
	}
	if (assertions.expectRepair) {
		const patches = result.toolLog.filter((entry) => entry.name === 'apply_patch');
		if (patches.length < 2) {
			failures.push('expected two apply_patch calls for the repair scenario');
		} else {
			if (patches[0]!.ok) failures.push('first apply_patch unexpectedly succeeded');
			if (patches[0]!.errorCode !== INJECTED_ERROR_CODE) {
				failures.push(
					`first apply_patch failed with "${patches[0]!.errorCode}", expected "${INJECTED_ERROR_CODE}"`
				);
			}
			if (!patches.some((entry) => entry.ok)) failures.push('no apply_patch succeeded');
		}
	}
	const validation = validateDocument(doc, { registry: env.registry });
	if (!validation.ok) {
		const codes = validation.issues.filter((i) => i.severity === 'error').map((i) => i.code);
		failures.push(`validation failed: ${codes.join(', ')}`);
	}
	const budget = scenario.maxToolCalls ?? 16;
	if (result.usage.toolCalls > budget) {
		failures.push(`tool budget exceeded: ${result.usage.toolCalls} > ${budget}`);
	}

	return {
		id: scenario.id,
		passed: failures.length === 0,
		failures,
		revision: doc.revision,
		previews,
		toolCalls: result.usage.toolCalls,
		toolLog: result.toolLog,
		finalText: result.text
	};
}

/**
 * Browser-side provider that sends each model turn through the same logic as
 * /api/ai/chat (`handleChatRequest`) with the real upstream fetch. Used by
 * scripts/ai-live.ts and by tests with a fake upstream fetch.
 */
export function createProxyProvider(
	config: ProviderConfig | null,
	upstreamFetch: typeof fetch = fetch
): AiProvider {
	const proxyFetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
		const url = href.startsWith('/') ? `http://localhost${href}` : href;
		return handleChatRequest(new Request(url, init), {
			provider: config,
			fetch: upstreamFetch
		});
	};
	return createHttpProvider({ fetchImpl: proxyFetch as typeof fetch });
}
