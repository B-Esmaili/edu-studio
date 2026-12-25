// AI session loop: provider stream -> tool execution -> repeat (docs sections
// 16.4-16.5, AI-005).
//
// Loop rules:
// - Stream provider events; execute tool calls in order.
// - Max 16 tool calls per user turn by default (AI_TURN_BUDGET warning).
// - A failed tool result is returned to the model with compact diagnostics.
// - 3 repeated failures with the same error code stop the turn (repair rule).
// - An abort signal stops the turn; a provider exception stops with an error.

import { createDiagnostic, type Diagnostic, type DiagnosticCode } from '../core/ir/diagnostics.ts';
import type { SceneDocument } from '../core/ir/types.ts';
import type { ModuleRegistry } from '../core/module/sdk.ts';
import type {
	AiChatRequest,
	AiProvider,
	ChatMessage,
	ToolCall
} from './providers/provider.ts';
import { buildSystemPrompt } from './prompts/index.ts';
import { createToolServer, type PreviewRenderer, type ToolResult } from './tools/toolServer.ts';

export const DEFAULT_MAX_TOOL_CALLS = 16;
export const DEFAULT_REPAIR_LIMIT = 3;

export type SessionStopReason = 'final' | 'budget' | 'repair' | 'aborted' | 'error';

export type SessionEvent =
	| { type: 'text'; delta: string }
	| { type: 'toolCall'; id: string; name: string; arguments: Record<string, unknown> }
	| { type: 'toolResult'; id: string; name: string; ok: boolean }
	| { type: 'patch'; revision: number }
	| { type: 'error'; code?: DiagnosticCode; detail: string }
	| { type: 'done'; stopReason: SessionStopReason; text: string; revision: number; toolCalls: number };

export interface AiSessionOptions {
	provider: AiProvider;
	document: SceneDocument;
	registry?: ModuleRegistry;
	preview?: PreviewRenderer;
	/** Max tool calls per user turn. Default 16. */
	maxToolCalls?: number;
	/** Repeated identical error count that stops the turn. Default 3. */
	repairLimit?: number;
	/** Requested content locale (used for prompt guides; defaults to the document locale). */
	contentLocale?: string;
	signal?: AbortSignal;
	onEvent?: (event: SessionEvent) => void;
	/** Explicit system prompt override (tests). Default: assembled context. */
	systemPrompt?: string;
}

export interface AiSessionResult {
	ok: boolean;
	document: SceneDocument;
	revision: number;
	issues: Diagnostic[];
	/** Text of the last assistant message (usually the final summary). */
	text: string;
	toolCalls: Array<{ name: string; ok: boolean }>;
	turns: number;
	stopReason: SessionStopReason;
	toolCallLimit: number;
	errors: Array<{ code?: DiagnosticCode; detail: string }>;
}

function errorCodesFromResult(result: ToolResult): string[] {
	const codes: string[] = [];
	const issues = result.issues;
	if (issues !== null && typeof issues === 'object') {
		const list = (issues as { issues?: unknown }).issues;
		if (Array.isArray(list)) {
			for (const issue of list) {
				if (issue !== null && typeof issue === 'object') {
					const record = issue as Record<string, unknown>;
					if (typeof record.code === 'string') codes.push(record.code);
				}
			}
		}
	}
	if (codes.length === 0 && typeof result.error === 'string') codes.push(result.error);
	return codes;
}

/**
 * Run one AI user turn against a provider and tool server. The input document
 * is never mutated: patches replace the session document on success.
 */
export async function runAiTurn(
	options: AiSessionOptions,
	userMessage: string
): Promise<AiSessionResult> {
	const signal = options.signal ?? new AbortController().signal;
	const maxToolCalls = options.maxToolCalls ?? DEFAULT_MAX_TOOL_CALLS;
	const repairLimit = options.repairLimit ?? DEFAULT_REPAIR_LIMIT;
	const emit = (event: SessionEvent): void => options.onEvent?.(event);

	const tools = createToolServer({
		document: options.document,
		...(options.registry ? { registry: options.registry } : {}),
		...(options.preview ? { preview: options.preview } : {})
	});
	const definitions = tools.definitions;
	const messages: ChatMessage[] = [{ role: 'user', content: userMessage }];
	const toolCalls: Array<{ name: string; ok: boolean }> = [];
	const failureCounts = new Map<string, number>();
	const errors: Array<{ code?: DiagnosticCode; detail: string }> = [];
	const extraIssues: Diagnostic[] = [];
	let stopReason: SessionStopReason = 'error';
	let callCount = 0;
	let turns = 0;
	let lastText = '';

	try {
		while (true) {
			if (signal.aborted) {
				stopReason = 'aborted';
				break;
			}
			turns += 1;
			const system =
				options.systemPrompt ??
				buildSystemPrompt({
					...(options.registry ? { registry: options.registry } : {}),
					document: tools.document,
					...(options.contentLocale !== undefined
						? { contentLocale: options.contentLocale }
						: {})
				});
			const request: AiChatRequest = {
				system,
				messages: [...messages],
				tools: definitions,
				signal
			};

			let assistantText = '';
			const calls: ToolCall[] = [];
			for await (const event of options.provider.chat(request)) {
				if (signal.aborted) break;
				if (event.type === 'text') {
					assistantText += event.delta;
					emit({ type: 'text', delta: event.delta });
				} else if (event.type === 'toolCall') {
					calls.push({
						id: event.id.length > 0 ? event.id : `call_${turns}_${calls.length}`,
						name: event.name,
						arguments:
							event.arguments !== null &&
							typeof event.arguments === 'object' &&
							!Array.isArray(event.arguments)
								? event.arguments
								: {}
					});
				}
			}
			if (signal.aborted) {
				stopReason = 'aborted';
				break;
			}
			if (assistantText.length > 0) lastText = assistantText;

			if (calls.length === 0) {
				stopReason = 'final';
				break;
			}
			messages.push({ role: 'assistant', content: assistantText, toolCalls: calls });

			let stopEarly = false;
			for (const call of calls) {
				if (signal.aborted) {
					stopReason = 'aborted';
					stopEarly = true;
					break;
				}
				if (callCount >= maxToolCalls) {
					stopReason = 'budget';
					const diagnostic = createDiagnostic('AI_TURN_BUDGET', {
						path: 'ai/toolCalls',
						params: { limit: maxToolCalls },
						hint: 'The turn reached its tool call limit. Start a new turn with a smaller goal.'
					});
					extraIssues.push(diagnostic);
					errors.push({ code: 'AI_TURN_BUDGET', detail: diagnostic.hint ?? '' });
					emit({ type: 'error', code: 'AI_TURN_BUDGET', detail: diagnostic.hint ?? '' });
					stopEarly = true;
					break;
				}
				callCount += 1;
				emit({
					type: 'toolCall',
					id: call.id,
					name: call.name,
					arguments: call.arguments
				});
				const result = await tools.execute(call);
				const ok = result.ok !== false;
				emit({ type: 'toolResult', id: call.id, name: call.name, ok });
				if (call.name === 'apply_patch' && ok) {
					emit({ type: 'patch', revision: tools.revision });
				}
				messages.push({
					role: 'tool',
					toolCallId: call.id,
					name: call.name,
					content: JSON.stringify(result)
				});
				toolCalls.push({ name: call.name, ok });

				if (!ok) {
					const codes = errorCodesFromResult(result);
					let tripped: string | undefined;
					for (const code of codes) {
						const next = (failureCounts.get(code) ?? 0) + 1;
						failureCounts.set(code, next);
						if (next >= repairLimit) tripped = code;
					}
					if (tripped !== undefined) {
						stopReason = 'repair';
						const detail = `The error ${tripped} failed ${repairLimit} times. Stop and report the diagnostics to the user.`;
						errors.push({ code: tripped as DiagnosticCode, detail });
						emit({ type: 'error', code: tripped as DiagnosticCode, detail });
						stopEarly = true;
						break;
					}
				}
			}
			if (stopEarly) break;
		}
	} catch (error) {
		stopReason = 'error';
		const detail = error instanceof Error ? error.message : String(error);
		errors.push({ detail });
		emit({ type: 'error', detail });
	}

	const issues = [...tools.issues, ...extraIssues];
	const result: AiSessionResult = {
		ok: stopReason === 'final',
		document: tools.document,
		revision: tools.revision,
		issues,
		text: lastText,
		toolCalls,
		turns,
		stopReason,
		toolCallLimit: maxToolCalls,
		errors
	};
	emit({
		type: 'done',
		stopReason,
		text: lastText,
		revision: result.revision,
		toolCalls: toolCalls.length
	});
	return result;
}
