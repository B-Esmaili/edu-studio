// AI-005 tests: session loop, tool result messages, budget, repair, abort, errors.

import { describe, expect, it } from 'vitest';
import type { AiChatRequest, AiProvider, ModelEvent } from '../../../src/lib/ai/providers/provider.ts';
import { MockProvider, mockTextTurn } from '../../../src/lib/ai/providers/mockProvider.ts';
import {
	runAiTurn,
	type SessionEvent
} from '../../../src/lib/ai/session.ts';
import {
	createBaseDocument,
	createFixtureRegistry
} from '../../../src/lib/ai/evals/fixtureRegistry.ts';

const REGISTRY = createFixtureRegistry();

function patchCall(revision = 1): ModelEvent {
	return {
		type: 'toolCall',
		id: 'call_1',
		name: 'apply_patch',
		arguments: {
			baseRevision: revision,
			ops: [
				{
					op: 'addNode',
					node: {
						id: 'ball',
						type: 'primitive.sphere',
						props: { radius: 0.5 }
					}
				}
			]
		}
	};
}

function invalidCall(): ModelEvent {
	return {
		type: 'toolCall',
		id: 'call_bad',
		name: 'apply_patch',
		arguments: {
			baseRevision: 1,
			ops: [{ op: 'addNode', node: { id: 'cone', type: 'primitive.cone' } }]
		}
	};
}

describe('runAiTurn', () => {
	it('runs a patch, returns the tool result to the model and ends with final text', async () => {
		const provider = new MockProvider({
			turns: [
				[patchCall(), { type: 'done', stopReason: 'tool_calls' }],
				mockTextTurn('Added the sphere ball.')
			]
		});
		const events: SessionEvent[] = [];
		const result = await runAiTurn(
			{
				provider,
				document: createBaseDocument(),
				registry: REGISTRY,
				onEvent: (event) => events.push(event)
			},
			'Add a sphere named ball.'
		);
		expect(result.ok).toBe(true);
		expect(result.stopReason).toBe('final');
		expect(result.revision).toBe(2);
		expect(result.text).toBe('Added the sphere ball.');
		expect(result.turns).toBe(2);
		expect(result.toolCalls).toEqual([{ name: 'apply_patch', ok: true }]);
		expect(result.document.nodes).toHaveLength(1);
		expect(result.issues.filter((issue) => issue.severity === 'error')).toEqual([]);

		// Events in order: toolCall, toolResult, patch, done.
		const types = events.map((event) => event.type);
		expect(types.slice(0, 3)).toEqual(['toolCall', 'toolResult', 'patch']);
		const done = events[events.length - 1];
		expect(done).toMatchObject({
			type: 'done',
			stopReason: 'final',
			revision: 2,
			toolCalls: 1,
			text: 'Added the sphere ball.'
		});
		const patchEvent = events.find((event) => event.type === 'patch');
		expect(patchEvent).toMatchObject({ revision: 2 });

		// Second provider request carries the system prompt, tool definitions and the tool result.
		expect(provider.requests).toHaveLength(2);
		const second = provider.requests[1]!;
		expect(second.system).toContain('## Capabilities');
		expect(second.system).toContain('primitive.sphere');
		expect(second.tools).toHaveLength(8);
		const roles = second.messages.map((message) => message.role);
		expect(roles).toEqual(['user', 'assistant', 'tool']);
		const assistant = second.messages[1]!;
		expect(assistant).toMatchObject({ role: 'assistant', toolCalls: [{ id: 'call_1', name: 'apply_patch' }] });
		const toolMessage = second.messages[2]!;
		expect(toolMessage).toMatchObject({ role: 'tool', toolCallId: 'call_1', name: 'apply_patch' });
		if (toolMessage.role === 'tool') {
			const parsed = JSON.parse(toolMessage.content) as { ok: boolean; revision: number };
			expect(parsed.ok).toBe(true);
			expect(parsed.revision).toBe(2);
		}
	});

	it('does not send the user message twice and streams text events', async () => {
		const provider = new MockProvider({
			turns: [
				[
					{ type: 'text', delta: 'Hi ' },
					{ type: 'text', delta: 'there.' },
					{ type: 'done', stopReason: 'stop' }
				]
			]
		});
		const deltas: string[] = [];
		const result = await runAiTurn(
			{
				provider,
				document: createBaseDocument(),
				registry: REGISTRY,
				onEvent: (event) => {
					if (event.type === 'text') deltas.push(event.delta);
				}
			},
			'Hello'
		);
		expect(result.stopReason).toBe('final');
		expect(result.text).toBe('Hi there.');
		expect(deltas).toEqual(['Hi ', 'there.']);
		expect(provider.requests[0]!.messages).toEqual([{ role: 'user', content: 'Hello' }]);
	});

	it('uses an explicit system prompt override', async () => {
		const provider = new MockProvider({ turns: [mockTextTurn('ok')] });
		await runAiTurn(
			{
				provider,
				document: createBaseDocument(),
				registry: REGISTRY,
				systemPrompt: 'CUSTOM SYSTEM'
			},
			'Hi'
		);
		expect(provider.requests[0]!.system).toBe('CUSTOM SYSTEM');
	});

	it('stops at the tool call budget with an AI_TURN_BUDGET warning', async () => {
		const validate: ModelEvent = {
			type: 'toolCall',
			id: 'call_v',
			name: 'validate_scene',
			arguments: {}
		};
		const validate2: ModelEvent = { ...validate, id: 'call_v2' };
		const provider = new MockProvider({
			turns: [[validate, validate2, { type: 'done', stopReason: 'tool_calls' }]]
		});
		const events: SessionEvent[] = [];
		const result = await runAiTurn(
			{
				provider,
				document: createBaseDocument(),
				registry: REGISTRY,
				maxToolCalls: 1,
				onEvent: (event) => events.push(event)
			},
			'Check the scene twice.'
		);
		expect(result.stopReason).toBe('budget');
		expect(result.ok).toBe(false);
		expect(result.toolCalls).toHaveLength(1);
		expect(result.toolCallLimit).toBe(1);
		expect(result.issues.some((issue) => issue.code === 'AI_TURN_BUDGET')).toBe(true);
		expect(provider.requests).toHaveLength(1);
		expect(events.some((event) => event.type === 'error' && event.code === 'AI_TURN_BUDGET')).toBe(
			true
		);
		const done = events[events.length - 1];
		expect(done).toMatchObject({ type: 'done', stopReason: 'budget', toolCalls: 1 });
	});

	it('stops when the same tool error repeats three times (repair rule)', async () => {
		const provider = new MockProvider({
			turns: [
				[invalidCall(), { type: 'done', stopReason: 'tool_calls' }],
				[invalidCall(), { type: 'done', stopReason: 'tool_calls' }],
				[invalidCall(), { type: 'done', stopReason: 'tool_calls' }],
				mockTextTurn('should not be reached')
			]
		});
		const events: SessionEvent[] = [];
		const result = await runAiTurn(
			{
				provider,
				document: createBaseDocument(),
				registry: REGISTRY,
				onEvent: (event) => events.push(event)
			},
			'Add a cone.'
		);
		expect(result.stopReason).toBe('repair');
		expect(result.ok).toBe(false);
		expect(result.revision).toBe(1);
		expect(result.toolCalls).toHaveLength(3);
		expect(result.errors.length).toBeGreaterThan(0);
		expect(result.errors[0]?.code).toBe('NODE_TYPE_UNKNOWN');
		expect(provider.requests).toHaveLength(3);
		expect(events.some((event) => event.type === 'error' && event.code === 'NODE_TYPE_UNKNOWN')).toBe(
			true
		);
		expect(result.document.nodes).toHaveLength(0);
	});

	it('allows retries below the repair limit and recovers after a fixed patch', async () => {
		const provider = new MockProvider({
			turns: [
				[invalidCall(), { type: 'done', stopReason: 'tool_calls' }],
				[patchCall(), { type: 'done', stopReason: 'tool_calls' }],
				mockTextTurn('Fixed.')
			]
		});
		const result = await runAiTurn(
			{ provider, document: createBaseDocument(), registry: REGISTRY },
			'Add a sphere.'
		);
		expect(result.stopReason).toBe('final');
		expect(result.ok).toBe(true);
		expect(result.revision).toBe(2);
		expect(result.toolCalls).toEqual([
			{ name: 'apply_patch', ok: false },
			{ name: 'apply_patch', ok: true }
		]);
	});

	it('stops immediately when the signal is already aborted', async () => {
		const provider = new MockProvider({ turns: [mockTextTurn('nope')] });
		const controller = new AbortController();
		controller.abort();
		const result = await runAiTurn(
			{
				provider,
				document: createBaseDocument(),
				registry: REGISTRY,
				signal: controller.signal
			},
			'Hello'
		);
		expect(result.stopReason).toBe('aborted');
		expect(result.ok).toBe(false);
		expect(result.turns).toBe(0);
		expect(provider.requests).toHaveLength(0);
	});

	it('stops mid-stream when the signal is aborted', async () => {
		const provider = new MockProvider({
			turns: [
				[
					{ type: 'text', delta: 'first' },
					{ type: 'text', delta: 'second' },
					{ type: 'done', stopReason: 'stop' }
				]
			],
			delayMs: 15
		});
		const controller = new AbortController();
		const events: SessionEvent[] = [];
		const result = await runAiTurn(
			{
				provider,
				document: createBaseDocument(),
				registry: REGISTRY,
				signal: controller.signal,
				onEvent: (event) => {
					events.push(event);
					if (event.type === 'text') controller.abort();
				}
			},
			'Hi'
		);
		expect(result.stopReason).toBe('aborted');
		expect(result.ok).toBe(false);
		expect(events[events.length - 1]).toMatchObject({ type: 'done', stopReason: 'aborted' });
	});

	it('reports provider exceptions as an error stop', async () => {
		const failing: AiProvider = {
			async *chat(_req: AiChatRequest): AsyncIterable<ModelEvent> {
				throw new Error('provider exploded');
			}
		};
		const events: SessionEvent[] = [];
		const result = await runAiTurn(
			{
				provider: failing,
				document: createBaseDocument(),
				registry: REGISTRY,
				onEvent: (event) => events.push(event)
			},
			'Hi'
		);
		expect(result.stopReason).toBe('error');
		expect(result.ok).toBe(false);
		expect(result.errors[0]?.detail).toBe('provider exploded');
		expect(events.some((event) => event.type === 'error' && event.detail === 'provider exploded')).toBe(
			true
		);
		const done = events[events.length - 1];
		expect(done).toMatchObject({ type: 'done', stopReason: 'error' });
	});
});
