// AI session loop tests (AI-005): tool execution, budget stop, repeated
// error stop, cancellation and prompt/context assembly.

import { beforeAll, describe, expect, it } from 'vitest';
import type { FontProvider } from '../../../src/lib/core/text/index.ts';
import { createCoreRegistry } from '../../../src/lib/modules/core/registry.ts';
import { createBlankDocument } from '../../../src/lib/ai/blankDocument.ts';
import { buildCapabilityIndex, buildSystemPrompt, estimateTokens } from '../../../src/lib/ai/context.ts';
import { MockProvider } from '../../../src/lib/ai/providers/mock.ts';
import { runAiTurn, type AiSessionEvent } from '../../../src/lib/ai/session.ts';
import { ToolServer } from '../../../src/lib/ai/tools/toolServer.ts';
import { loadTestFonts } from '../text/helpers.ts';

const REGISTRY = createCoreRegistry();
let fonts: FontProvider;

beforeAll(async () => {
	fonts = await loadTestFonts();
});

function makeTools() {
	return new ToolServer({ document: createBlankDocument('en'), registry: REGISTRY, fonts });
}

describe('AI session loop (AI-005)', () => {
	it('executes tool calls in order and returns the final message', async () => {
		const tools = makeTools();
		const provider = new MockProvider([
			{ toolCalls: [{ name: 'validate_scene', arguments: {} }] },
			{ toolCalls: [{ name: 'read_scene', arguments: { include: ['settings'] } }] },
			{ text: 'All done.' }
		]);
		const events: AiSessionEvent[] = [];
		const result = await runAiTurn({
			provider,
			tools,
			userMessage: 'Check the scene',
			onEvent: (event) => events.push(event)
		});
		expect(result.ok).toBe(true);
		expect(result.stopped).toBeUndefined();
		expect(result.text).toBe('All done.');
		expect(result.toolLog.map((entry) => [entry.name, entry.ok])).toEqual([
			['validate_scene', true],
			['read_scene', true]
		]);
		expect(result.usage).toMatchObject({ modelTurns: 3, toolCalls: 2 });
		expect(events.filter((event) => event.type === 'toolCall')).toHaveLength(2);
		expect(events.at(-1)?.type).toBe('done');
		// The model saw tool results in the message list.
		const toolMessages = result.messages.filter((message) => message.role === 'tool');
		expect(toolMessages).toHaveLength(2);
		expect(provider.requests[1]!.messages.some((message) => message.role === 'tool')).toBe(true);
	});

	it('stops when the tool call budget is used up', async () => {
		const tools = makeTools();
		const turns = Array.from({ length: 5 }, () => ({
			toolCalls: [{ name: 'validate_scene', arguments: {} }]
		}));
		const provider = new MockProvider(turns);
		const result = await runAiTurn({
			provider,
			tools,
			userMessage: 'Loop',
			maxToolCalls: 3
		});
		expect(result.ok).toBe(false);
		expect(result.stopped).toMatchObject({ reason: 'budget', code: 'AI_TURN_BUDGET' });
		expect(result.usage.toolCalls).toBe(3);
	});

	it('stops after three identical error codes', async () => {
		const tools = makeTools();
		const badPatch = {
			toolCalls: [
				{
					name: 'apply_patch',
					arguments: { baseRevision: 0, ops: [{ op: 'removeNode', id: 'missing' }] }
				}
			]
		};
		const provider = new MockProvider([badPatch, badPatch, badPatch, badPatch]);
		const result = await runAiTurn({ provider, tools, userMessage: 'Break it' });
		expect(result.ok).toBe(false);
		expect(result.stopped).toMatchObject({ reason: 'repeated_error', code: 'PATCH_TARGET_MISSING' });
		expect(result.usage.toolCalls).toBe(3);
	});

	it('resets the error streak after a successful call', async () => {
		const tools = makeTools();
		const bad = {
			toolCalls: [
				{ name: 'apply_patch', arguments: { baseRevision: 0, ops: [{ op: 'removeNode', id: 'missing' }] } }
			]
		};
		const good = { toolCalls: [{ name: 'validate_scene', arguments: {} }] };
		const provider = new MockProvider([bad, bad, good, bad, good, { text: 'recovered' }]);
		const result = await runAiTurn({ provider, tools, userMessage: 'Try again' });
		expect(result.ok).toBe(true);
		expect(result.text).toBe('recovered');
	});

	it('stops on a pre-aborted signal without calling the provider', async () => {
		const tools = makeTools();
		const provider = new MockProvider([{ text: 'never' }]);
		const controller = new AbortController();
		controller.abort();
		const result = await runAiTurn({
			provider,
			tools,
			userMessage: 'Cancel',
			signal: controller.signal
		});
		expect(result.ok).toBe(false);
		expect(result.stopped?.reason).toBe('cancelled');
		expect(provider.requests).toHaveLength(0);
	});

	it('stops on cancellation between turns', async () => {
		const tools = makeTools();
		const controller = new AbortController();
		const events: AiSessionEvent[] = [];
		const provider = new MockProvider([
			{ toolCalls: [{ name: 'validate_scene', arguments: {} }] },
			{ text: 'late' }
		]);
		const result = await runAiTurn({
			provider,
			tools,
			userMessage: 'Cancel later',
			signal: controller.signal,
			onEvent: (event) => {
				events.push(event);
				if (event.type === 'toolResult') controller.abort();
			}
		});
		expect(result.ok).toBe(false);
		expect(result.stopped?.reason).toBe('cancelled');
		expect(provider.turnsUsed).toBe(1);
	});

	it('reports provider errors as a stop', async () => {
		const tools = makeTools();
		const provider = new MockProvider([], { failWith: new Error('network down') });
		const result = await runAiTurn({ provider, tools, userMessage: 'Hi' });
		expect(result.ok).toBe(false);
		expect(result.stopped?.reason).toBe('provider_error');
		expect(result.stopped?.message).toContain('network down');
	});

	it('assembles a system prompt with a token-capped capability index', () => {
		const descriptor = REGISTRY.capabilityDescriptor();
		const index = buildCapabilityIndex(descriptor);
		expect(index).toContain('primitive.sphere');
		expect(estimateTokens(index)).toBeLessThanOrEqual(2600);
		const prompt = buildSystemPrompt({ descriptor });
		expect(prompt).toContain('discover_capabilities');
		expect(prompt).toContain('ZWNJ');
		expect(estimateTokens(prompt)).toBeLessThan(3500);
	});
});
