// Provider-neutral AI contracts (docs section 16.1, AI-001).
//
// The tool loop runs in the app (client) next to the runtime and preview.
// Providers stream text deltas and tool calls; API keys stay on the server in
// the /api/ai/chat proxy.

export interface ToolDefinition {
	name: string;
	description: string;
	/** JSON Schema for the tool input object. */
	inputSchema: Record<string, unknown>;
}

export interface ToolCall {
	id: string;
	name: string;
	arguments: Record<string, unknown>;
}

export type ChatMessage =
	| { role: 'system'; content: string }
	| { role: 'user'; content: string }
	| { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
	| { role: 'tool'; toolCallId: string; name: string; content: string };

export interface TokenUsage {
	inputTokens?: number;
	outputTokens?: number;
}

export type StopReason = 'stop' | 'tool_calls' | 'length' | 'error';

export type ModelEvent =
	| { type: 'text'; delta: string }
	| { type: 'toolCall'; id: string; name: string; arguments: Record<string, unknown> }
	| { type: 'done'; stopReason?: StopReason; usage?: TokenUsage; error?: string };

export interface AiChatRequest {
	system: string;
	messages: ChatMessage[];
	tools: ToolDefinition[];
	signal: AbortSignal;
}

export interface AiProvider {
	/** Streams text deltas, tool calls and a final done event. */
	chat(req: AiChatRequest): AsyncIterable<ModelEvent>;
}
