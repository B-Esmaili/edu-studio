// Scripted provider for tests and evals (docs section 16.1, AI-001).
//
// Tests use MockProvider with recorded tool-call streams. It records every
// request so assertions can check the messages, system prompt and tool list.

import type { AiChatRequest, AiProvider, ModelEvent, TokenUsage } from './provider.ts';

/** Events for one provider call, or a function that builds them from the request. */
export type MockTurn =
	| readonly ModelEvent[]
	| ((req: AiChatRequest, turnIndex: number) => readonly ModelEvent[] | Promise<readonly ModelEvent[]>);

export interface MockProviderOptions {
	turns: readonly MockTurn[];
	/** Delay between events in ms (tests of cancel). Default 0. */
	delayMs?: number;
	/** Usage reported on the done event when the scripted one has none. */
	usage?: TokenUsage;
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
	if (ms <= 0) return Promise.resolve();
	return new Promise((resolve) => {
		const timer = setTimeout(resolve, ms);
		signal.addEventListener(
			'abort',
			() => {
				clearTimeout(timer);
				resolve();
			},
			{ once: true }
		);
	});
}

export class MockProvider implements AiProvider {
	readonly requests: AiChatRequest[] = [];

	constructor(private readonly options: MockProviderOptions) {}

	async *chat(req: AiChatRequest): AsyncIterable<ModelEvent> {
		this.requests.push(req);
		const turnIndex = this.requests.length - 1;
		const turn = this.options.turns[turnIndex];
		if (req.signal.aborted) return;
		if (turn === undefined) {
			yield { type: 'text', delta: 'No more scripted turns.' };
			yield { type: 'done', stopReason: 'stop' };
			return;
		}
		const events = typeof turn === 'function' ? await turn(req, turnIndex) : turn;
		let sawDone = false;
		for (const event of events) {
			if (req.signal.aborted) return;
			const delay = this.options.delayMs ?? 0;
			if (delay > 0) {
				await wait(delay, req.signal);
				if (req.signal.aborted) return;
			}
			if (event.type === 'done') {
				sawDone = true;
				yield {
					...event,
					...(event.usage === undefined && this.options.usage !== undefined
						? { usage: this.options.usage }
						: {})
				};
				continue;
			}
			yield event;
		}
		if (!sawDone) {
			yield {
				type: 'done',
				...(this.options.usage !== undefined ? { usage: this.options.usage } : {})
			};
		}
	}
}

/** Build a text-only scripted turn. */
export function mockTextTurn(text: string): ModelEvent[] {
	return [
		{ type: 'text', delta: text },
		{ type: 'done', stopReason: 'stop' }
	];
}
