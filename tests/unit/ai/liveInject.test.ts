// Tests for the live-run error injector (tests/helpers/liveInject.ts).

import { describe, expect, it } from 'vitest';
import { INJECTED_BAD_OP, injectBadPatch } from '../../helpers/liveInject.ts';
import { parseChatCompletionStream } from '../../../src/lib/ai/providers/httpProvider.ts';
import type { ModelEvent } from '../../../src/lib/ai/providers/provider.ts';

async function collect(body: string): Promise<ModelEvent[]> {
	const events: ModelEvent[] = [];
	for await (const event of parseChatCompletionStream(body)) events.push(event);
	return events;
}

function chunk(payload: unknown): string {
	return `data: ${JSON.stringify(payload)}\n\n`;
}

describe('live error injection (P3 repair run)', () => {
	it('rewrites a fragmented apply_patch tool call in an SSE stream', async () => {
		const sse = [
			chunk({ choices: [{ index: 0, delta: { content: 'Working.' }, finish_reason: null }] }),
			chunk({
				choices: [
					{
						index: 0,
						delta: {
							tool_calls: [
								{ index: 0, id: 'c1', type: 'function', function: { name: 'apply_patch', arguments: '{"baseRevision":1,"ops":[{"op":"setMeta","meta":{"title":"x"}}' } },
								{ index: 1, id: 'c2', type: 'function', function: { name: 'validate_scene', arguments: '{}' } }
							]
						},
						finish_reason: null
					}
				]
			}),
			chunk({
				choices: [
					{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: ']}' } }] }, finish_reason: null }
				]
			}),
			chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }),
			'data: [DONE]\n\n'
		].join('');

		const result = injectBadPatch(sse, 'text/event-stream');
		expect(result.injected).toBe(true);
		const events = await collect(result.body);
		const text = events.filter((e) => e.type === 'text').map((e) => (e.type === 'text' ? e.delta : ''));
		expect(text.join('')).toBe('Working.');
		const calls = events.filter((e) => e.type === 'toolCall');
		expect(calls.map((c) => (c.type === 'toolCall' ? c.name : ''))).toEqual([
			'apply_patch',
			'validate_scene'
		]);
		const patch = calls[0];
		expect(patch?.type).toBe('toolCall');
		if (patch?.type !== 'toolCall') return;
		const args = patch.arguments as {
			baseRevision: number;
			ops: Array<{ op: string; node?: { type: string } }>;
		};
		expect(args.baseRevision).toBe(1);
		expect(args.ops[0]).toEqual(INJECTED_BAD_OP);
		expect(args.ops[1]?.op).toBe('setMeta');
		const done = events[events.length - 1];
		expect(done?.type === 'done' ? done.stopReason : '').toBe('tool_calls');
	});

	it('leaves responses without apply_patch unchanged', async () => {
		const sse = [
			chunk({
				choices: [
					{
						index: 0,
						delta: {
							tool_calls: [
								{ index: 0, id: 'c1', type: 'function', function: { name: 'read_scene', arguments: '{}' } }
							]
						},
						finish_reason: null
					}
				]
			}),
			chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] }),
			'data: [DONE]\n\n'
		].join('');
		const result = injectBadPatch(sse, 'text/event-stream');
		expect(result.injected).toBe(false);
		expect(result.body).toBe(sse);
	});

	it('rewrites a plain JSON completion body', async () => {
		const body = JSON.stringify({
			choices: [
				{
					finish_reason: 'tool_calls',
					message: {
						content: null,
						tool_calls: [
							{
								id: 'c1',
								type: 'function',
								function: { name: 'apply_patch', arguments: '{"baseRevision":2,"ops":[]}' }
							}
						]
					}
				}
			]
		});
		const result = injectBadPatch(body, 'application/json');
		expect(result.injected).toBe(true);
		const parsed = JSON.parse(result.body) as {
			choices: Array<{ message: { tool_calls: Array<{ function: { arguments: string } }> } }>;
		};
		const args = JSON.parse(parsed.choices[0]!.message.tool_calls[0]!.function.arguments) as {
			baseRevision: number;
			ops: unknown[];
		};
		expect(args.baseRevision).toBe(2);
		expect(args.ops[0]).toEqual(INJECTED_BAD_OP);
	});
});
