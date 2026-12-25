// AI session loop (AI-005, docs sections 16.3 and 16.5): stream model text,
// execute tool calls in order, enforce the turn budget, stop on repeated
// identical error codes, support cancellation, and report usage.

import type { CapabilityDescriptor } from '../core/module/sdk.ts';
import type {
	AiProvider,
	ChatMessage,
	ModelEvent,
	TokenUsage,
	ToolCall,
	ToolDefinition
} from './provider.ts';
import { buildSystemPrompt } from './context.ts';
import type { ToolOutcome } from './tools/toolServer.ts';

/** The part of ToolServer the session loop needs (allows wrapper hosts). */
export interface AiToolHost {
	readonly toolDefinitions: ToolDefinition[];
	execute(name: string, input: unknown): Promise<ToolOutcome>;
	getCapabilityDescriptor(): CapabilityDescriptor;
}

export const DEFAULT_MAX_TOOL_CALLS = 16;
export const DEFAULT_REPEATED_ERROR_LIMIT = 3;

export type AiSessionStopReason =
	| 'budget'
	| 'repeated_error'
	| 'cancelled'
	| 'model_turns'
	| 'provider_error';

export interface AiSessionStop {
	reason: AiSessionStopReason;
	message: string;
	/** Primary diagnostic code for repeated_error stops. */
	code?: string;
}

export type AiSessionEvent =
	| { type: 'text'; text: string }
	| { type: 'toolCall'; id: string; name: string }
	| { type: 'toolResult'; id: string; name: string; ok: boolean; errorCode?: string }
	| { type: 'stopped'; stop: AiSessionStop }
	| { type: 'done'; text: string };

export interface AiSessionUsage {
	modelTurns: number;
	toolCalls: number;
	inputChars: number;
	outputChars: number;
	tokens?: TokenUsage;
}

export interface AiToolLogEntry {
	id: string;
	name: string;
	ok: boolean;
	errorCode?: string;
	hint?: string;
}

export interface AiTurnResult {
	ok: boolean;
	text: string;
	stopped?: AiSessionStop;
	messages: ChatMessage[];
	toolLog: AiToolLogEntry[];
	usage: AiSessionUsage;
}

export interface RunAiTurnOptions {
	provider: AiProvider;
	tools: AiToolHost;
	userMessage: string;
	/** Override the assembled system prompt. */
	system?: string;
	maxToolCalls?: number;
	/** Guard against a model that never stops calling tools. */
	maxModelTurns?: number;
	repeatedErrorLimit?: number;
	signal?: AbortSignal;
	onEvent?: (event: AiSessionEvent) => void;
}

function errorCodeOf(outcome: ToolOutcome): string | null {
	if (outcome.ok) return null;
	if (outcome.error && typeof outcome.error.code === 'string') return outcome.error.code;
	const issues = outcome.issues as Array<{ code?: string }> | undefined;
	if (Array.isArray(issues) && typeof issues[0]?.code === 'string') return issues[0].code;
	return 'TOOL_FAILED';
}

function hintOf(outcome: ToolOutcome): string | undefined {
	if (outcome.error && typeof outcome.error.hint === 'string') return outcome.error.hint;
	if (outcome.error && typeof outcome.error.message === 'string') return outcome.error.message;
	const issues = outcome.issues as Array<{ hint?: string }> | undefined;
	if (Array.isArray(issues) && typeof issues[0]?.hint === 'string') return issues[0].hint;
	return undefined;
}

export async function runAiTurn(options: RunAiTurnOptions): Promise<AiTurnResult> {
	const { provider, tools, userMessage, signal, onEvent } = options;
	const maxToolCalls = options.maxToolCalls ?? DEFAULT_MAX_TOOL_CALLS;
	const maxModelTurns = options.maxModelTurns ?? Math.max(maxToolCalls + 4, 8);
	const repeatedErrorLimit = options.repeatedErrorLimit ?? DEFAULT_REPEATED_ERROR_LIMIT;
	const system =
		options.system ?? buildSystemPrompt({ descriptor: tools.getCapabilityDescriptor() });

	const messages: ChatMessage[] = [{ role: 'user', content: userMessage }];
	const toolLog: AiToolLogEntry[] = [];
	const usage: AiSessionUsage = {
		modelTurns: 0,
		toolCalls: 0,
		inputChars: system.length + userMessage.length,
		outputChars: 0
	};
	let text = '';
	let lastErrorCode: string | null = null;
	let repeated = 0;

	const stop = (reason: AiSessionStopReason, message: string, code?: string): AiTurnResult => {
		const stopped: AiSessionStop = { reason, message, ...(code !== undefined ? { code } : {}) };
		onEvent?.({ type: 'stopped', stop: stopped });
		return { ok: false, text, stopped, messages, toolLog, usage };
	};

	while (true) {
		if (signal?.aborted) return stop('cancelled', 'The turn was cancelled.');
		if (usage.modelTurns >= maxModelTurns) {
			return stop('model_turns', `The assistant stopped after ${maxModelTurns} model turns.`);
		}
		usage.modelTurns += 1;

		const turnCalls: ToolCall[] = [];
		let assistantText = '';
		let finishUsage: TokenUsage | undefined;
		try {
			const stream = provider.chat({
				system,
				messages: [...messages],
				tools: tools.toolDefinitions,
				signal: signal ?? new AbortController().signal
			});
			for await (const event of stream as AsyncIterable<ModelEvent>) {
				if (signal?.aborted) return stop('cancelled', 'The turn was cancelled.');
				if (event.type === 'text') {
					assistantText += event.text;
					onEvent?.({ type: 'text', text: event.text });
				} else if (event.type === 'toolCall') {
					turnCalls.push(event.call);
				} else {
					finishUsage = event.usage;
					if (event.usage) {
						usage.tokens = { ...(usage.tokens ?? {}), ...event.usage };
					}
				}
			}
		} catch (error) {
			if (signal?.aborted) return stop('cancelled', 'The turn was cancelled.');
			const detail = error instanceof Error ? error.message : String(error);
			return stop('provider_error', `Provider error: ${detail}`);
		}
		if (signal?.aborted) return stop('cancelled', 'The turn was cancelled.');
		void finishUsage;

		const hadText = assistantText.length > 0;
		if (hadText) text = assistantText;
		if (hadText || turnCalls.length > 0) {
			messages.push({
				role: 'assistant',
				...(hadText ? { content: assistantText } : {}),
				...(turnCalls.length > 0 ? { toolCalls: turnCalls } : {})
			});
		}
		if (turnCalls.length === 0) {
			usage.outputChars += text.length;
			onEvent?.({ type: 'done', text });
			return { ok: true, text, messages, toolLog, usage };
		}

		for (const call of turnCalls) {
			if (signal?.aborted) return stop('cancelled', 'The turn was cancelled.');
			if (usage.toolCalls >= maxToolCalls) {
				return stop(
					'budget',
					`The assistant used its limit of ${maxToolCalls} tool calls.`,
					'AI_TURN_BUDGET'
				);
			}
			usage.toolCalls += 1;
			onEvent?.({ type: 'toolCall', id: call.id, name: call.name });
			let outcome: ToolOutcome;
			try {
				outcome = await tools.execute(call.name, call.arguments);
			} catch (error) {
				outcome = {
					ok: false,
					error: {
						code: 'AI_TOOL_INVALID',
						message: error instanceof Error ? error.message : String(error)
					}
				};
			}
			const errorCode = errorCodeOf(outcome);
			const hint = hintOf(outcome);
			messages.push({
				role: 'tool',
				toolCallId: call.id,
				name: call.name,
				content: JSON.stringify(outcome)
			});
			toolLog.push({
				id: call.id,
				name: call.name,
				ok: outcome.ok,
				...(errorCode !== null ? { errorCode } : {}),
				...(hint !== undefined ? { hint } : {})
			});
			onEvent?.({
				type: 'toolResult',
				id: call.id,
				name: call.name,
				ok: outcome.ok,
				...(errorCode !== null ? { errorCode } : {})
			});

			if (errorCode === null) {
				lastErrorCode = null;
				repeated = 0;
			} else {
				if (errorCode === lastErrorCode) repeated += 1;
				else {
					lastErrorCode = errorCode;
					repeated = 1;
				}
				if (repeated >= repeatedErrorLimit) {
					const detail = hint !== undefined ? ` ${hint}` : '';
					return stop(
						'repeated_error',
						`Stopped after ${repeated} identical errors (${errorCode}).${detail}`,
						errorCode
					);
				}
			}
		}
	}
}
