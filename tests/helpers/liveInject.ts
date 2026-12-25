// Error injection for the AI live run (P3 exit criterion, repair check).
//
// The live Playwright test rewrites the first `apply_patch` tool call in a real
// provider response so that it carries one invalid op (`primitive.cone` is not a
// registered node type). The patch engine rejects it with NODE_TYPE_UNKNOWN, and
// the real model must read the diagnostics and repair the scene on a later turn.
//
// Works on an OpenAI-compatible chat completion body: SSE text (the normal
// streaming case) or a plain JSON completion. When the response has no
// `apply_patch` call, the input is returned unchanged with injected: false and
// the caller can try the next response.

export interface InjectResult {
	body: string;
	injected: boolean;
}

export const INJECTED_BAD_OP = {
	op: 'addNode',
	node: { id: '__live_injected_bad', type: 'primitive.cone', props: {} }
};

function asRecord(value: unknown): Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

/** Add the invalid op to one apply_patch call's arguments. Returns null if not apply_patch. */
function mutateArguments(name: string, rawArgs: string): string | null {
	if (name !== 'apply_patch') return null;
	let args: Record<string, unknown>;
	try {
		args = asRecord(JSON.parse(rawArgs));
	} catch {
		args = {};
	}
	const ops = Array.isArray(args.ops) ? [...args.ops] : [];
	args.ops = [INJECTED_BAD_OP, ...ops];
	return JSON.stringify(args);
}

interface RawCall {
	index: number;
	id: string;
	name: string;
	args: string;
}

function sseChunk(payload: unknown): string {
	return `data: ${JSON.stringify(payload)}\n\n`;
}

function injectSse(body: string): InjectResult {
	const textParts: string[] = [];
	const calls = new Map<number, RawCall>();
	let finishReason: unknown;
	let usage: unknown;
	let sawData = false;

	for (const line of body.split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed.startsWith('data:')) continue;
		sawData = true;
		const data = trimmed.slice(5).trim();
		if (data === '[DONE]') continue;
		let chunk: Record<string, unknown>;
		try {
			chunk = asRecord(JSON.parse(data));
		} catch {
			continue;
		}
		const choices = Array.isArray(chunk.choices) ? chunk.choices : [];
		const choice = asRecord(choices[0]);
		const delta = asRecord(choice.delta);
		if (typeof delta.content === 'string' && delta.content.length > 0) textParts.push(delta.content);
		if (Array.isArray(delta.tool_calls)) {
			for (const part of delta.tool_calls) {
				const record = asRecord(part);
				const index = typeof record.index === 'number' ? record.index : 0;
				const current = calls.get(index) ?? { index, id: '', name: '', args: '' };
				if (typeof record.id === 'string' && record.id.length > 0) current.id = record.id;
				const fn = asRecord(record.function);
				if (typeof fn.name === 'string') current.name += fn.name;
				if (typeof fn.arguments === 'string') current.args += fn.arguments;
				calls.set(index, current);
			}
		}
		if (choice.finish_reason !== undefined && choice.finish_reason !== null) {
			finishReason = choice.finish_reason;
		}
		if (chunk.usage !== undefined && chunk.usage !== null) usage = chunk.usage;
	}

	if (!sawData) return { body, injected: false };

	const ordered = [...calls.values()].sort((a, b) => a.index - b.index);
	let injected = false;
	const outCalls: RawCall[] = ordered.map((call) => {
		if (injected) return call;
		const mutated = mutateArguments(call.name, call.args);
		if (mutated === null) return call;
		injected = true;
		return { ...call, args: mutated };
	});
	if (!injected) return { body, injected: false };

	const out: string[] = [];
	const text = textParts.join('');
	if (text.length > 0) {
		out.push(sseChunk({ choices: [{ index: 0, delta: { content: text }, finish_reason: null }] }));
	}
	if (outCalls.length > 0) {
		out.push(
			sseChunk({
				choices: [
					{
						index: 0,
						delta: {
							tool_calls: outCalls.map((call) => ({
								index: call.index,
								id: call.id.length > 0 ? call.id : `call_${call.index}`,
								type: 'function',
								function: { name: call.name, arguments: call.args }
							}))
						},
						finish_reason: null
					}
				]
			})
		);
	}
	const finalReason =
		typeof finishReason === 'string' ? finishReason : outCalls.length > 0 ? 'tool_calls' : 'stop';
	const finalChunk: Record<string, unknown> = {
		choices: [{ index: 0, delta: {}, finish_reason: finalReason }]
	};
	if (usage !== undefined) finalChunk.usage = usage;
	out.push(sseChunk(finalChunk));
	out.push('data: [DONE]\n\n');
	return { body: out.join(''), injected: true };
}

function injectJson(body: string): InjectResult {
	let parsed: Record<string, unknown>;
	try {
		parsed = asRecord(JSON.parse(body));
	} catch {
		return { body, injected: false };
	}
	const choices = Array.isArray(parsed.choices) ? [...parsed.choices] : [];
	let injected = false;
	for (let i = 0; i < choices.length && !injected; i++) {
		const choice = { ...asRecord(choices[i]) };
		const message = { ...asRecord(choice.message) };
		const toolCalls = Array.isArray(message.tool_calls) ? [...message.tool_calls] : [];
		for (let k = 0; k < toolCalls.length; k++) {
			const call = { ...asRecord(toolCalls[k]) };
			const fn = { ...asRecord(call.function) };
			const rawArgs = typeof fn.arguments === 'string' ? fn.arguments : '{}';
			const mutated = mutateArguments(typeof fn.name === 'string' ? fn.name : '', rawArgs);
			if (mutated === null) continue;
			fn.arguments = mutated;
			call.function = fn;
			toolCalls[k] = call;
			injected = true;
			break;
		}
		if (injected) {
			message.tool_calls = toolCalls;
			choice.message = message;
			choices[i] = choice;
		}
	}
	if (!injected) return { body, injected: false };
	parsed.choices = choices;
	return { body: JSON.stringify(parsed), injected: true };
}

/** Inject one invalid patch op into the first apply_patch call of a completion body. */
export function injectBadPatch(body: string, contentType = ''): InjectResult {
	const trimmed = body.trimStart();
	if (contentType.includes('text/event-stream') || trimmed.startsWith('data:')) return injectSse(body);
	return injectJson(body);
}
