// Deterministic recorded provider for tests and evals (AI-001).

import type {
	AiChatRequest,
	AiProvider,
	ModelEvent,
	TokenUsage,
	ToolCall
} from '../provider.ts';

export interface MockTurn {
	/** Text streamed in one delta. */
	text?: string;
	/** Tool calls requested in this model turn. */
	toolCalls?: { name: string; arguments: unknown }[];
	usage?: TokenUsage;
}

export interface MockProviderOptions {
	/** If set, chat() throws this error instead of streaming turns. */
	failWith?: Error;
}

/**
 * MockProvider consumes one recorded turn per chat() call. It records every
 * request so tests can inspect messages and the system prompt.
 */
export class MockProvider implements AiProvider {
	readonly requests: AiChatRequest[] = [];
	private cursor = 0;
	private callCounter = 0;

	constructor(
		private readonly turns: readonly MockTurn[],
		private readonly options: MockProviderOptions = {}
	) {}

	async *chat(req: AiChatRequest): AsyncIterable<ModelEvent> {
		this.requests.push(req);
		if (this.options.failWith) throw this.options.failWith;
		const turn = this.turns[this.cursor];
		this.cursor += 1;
		if (req.signal.aborted) return;
		if (!turn) {
			yield { type: 'done', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
			return;
		}
		if (turn.text !== undefined && turn.text.length > 0) {
			yield { type: 'text', text: turn.text };
		}
		for (const call of turn.toolCalls ?? []) {
			this.callCounter += 1;
			const toolCall: ToolCall = {
				id: `call_${this.callCounter}`,
				name: call.name,
				arguments: call.arguments
			};
			yield { type: 'toolCall', call: toolCall };
		}
		yield { type: 'done', ...(turn.usage ? { usage: turn.usage } : {}) };
	}

	get turnsUsed(): number {
		return this.cursor;
	}
}
