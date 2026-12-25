// AI eval runner (AI-006): runs recorded fixtures through the real AI session
// loop with MockProvider, ToolServer and the core registry, then checks the
// declarative assertions.

import type { SceneNode } from '../../core/ir/types.ts';
import type { ModuleRegistry } from '../../core/module/sdk.ts';
import { validateDocument } from '../../core/scene/validate.ts';
import type { FontProvider } from '../../core/text/index.ts';
import { createBlankDocument } from '../blankDocument.ts';
import { MockProvider } from '../providers/mock.ts';
import { runAiTurn } from '../session.ts';
import { ToolServer, type PreviewRenderer } from '../tools/toolServer.ts';
import type { EvalScenario } from './fixtures.ts';

export interface EvalEnv {
	fonts: FontProvider;
	registry: ModuleRegistry;
}

export interface EvalResult {
	id: string;
	passed: boolean;
	failures: string[];
	revision: number;
	previews: number;
	toolCalls: number;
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

export async function runEvalScenario(scenario: EvalScenario, env: EvalEnv): Promise<EvalResult> {
	let previews = 0;
	const preview: PreviewRenderer = {
		render(request) {
			previews += 1;
			const frame = request.runtime.evaluate(request.time);
			return {
				image: {
					ref: `preview/${request.revision}/${request.time}`,
					mime: 'image/png',
					dataUrl: 'data:image/png;base64,AAAA'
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
	const provider = new MockProvider(scenario.turns);
	const result = await runAiTurn({
		provider,
		tools: server,
		userMessage: scenario.userMessage
	});

	const failures: string[] = [];
	const assertions = scenario.assertions;
	const doc = server.getDocument();
	const nodes = collectNodes(doc.nodes);
	const types = nodes.map((node) => node.type);

	if (!result.ok) {
		failures.push(`turn stopped: ${result.stopped?.reason ?? 'unknown'} (${result.stopped?.message ?? ''})`);
	}
	if (result.text.trim().length === 0) failures.push('final answer text is empty');
	if (doc.revision < 1) failures.push(`expected at least revision 1, got ${doc.revision}`);
	if (doc.defaultLocale !== assertions.defaultLocale) {
		failures.push(`defaultLocale is "${doc.defaultLocale}", expected "${assertions.defaultLocale}"`);
	}
	for (const type of assertions.requiredNodeTypes) {
		if (!types.includes(type)) failures.push(`missing node type "${type}"`);
	}
	const validation = validateDocument(doc, { registry: env.registry });
	if (!validation.ok) {
		const codes = validation.issues.filter((i) => i.severity === 'error').map((i) => i.code);
		failures.push(`validation failed: ${codes.join(', ')}`);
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
				failures.push(`text node "${text.id}" has lang "${props.text?.lang}", expected "${assertions.textLang}"`);
			}
			if (props.typography?.lang !== assertions.textLang) {
				failures.push(
					`text node "${text.id}" typography lang is "${props.typography?.lang}", expected "${assertions.textLang}"`
				);
			}
		}
	}
	if (assertions.animationCount !== undefined && doc.animations.length !== assertions.animationCount) {
		failures.push(
			`expected ${assertions.animationCount} animations, got ${doc.animations.length}`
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
			if (patches[0]!.errorCode !== assertions.expectRepair.failedCode) {
				failures.push(
					`first apply_patch failed with "${patches[0]!.errorCode}", expected "${assertions.expectRepair.failedCode}"`
				);
			}
			if (!patches.some((entry) => entry.ok)) failures.push('no apply_patch succeeded');
		}
	}
	if (result.usage.toolCalls > 16) failures.push(`tool budget exceeded: ${result.usage.toolCalls}`);

	return {
		id: scenario.id,
		passed: failures.length === 0,
		failures,
		revision: doc.revision,
		previews,
		toolCalls: result.usage.toolCalls
	};
}
