// AI provider contract (AI-001, docs section 16.1). Thin, no SDK dependency.

export interface ToolCall {
	id: string;
	name: string;
	arguments: unknown;
}

export interface ChatMessage {
	role: 'system' | 'user' | 'assistant' | 'tool';
	content?: string;
	/** Assistant messages that request tools. */
	toolCalls?: ToolCall[];
	/** Tool messages: id of the answered tool call. */
	toolCallId?: string;
	name?: string;
}

export interface TokenUsage {
	inputTokens?: number;
	outputTokens?: number;
	totalTokens?: number;
}

export type ModelEvent =
	| { type: 'text'; text: string }
	| { type: 'toolCall'; call: ToolCall }
	| { type: 'done'; usage?: TokenUsage };

export interface AiChatRequest {
	system: string;
	messages: ChatMessage[];
	tools: ToolDefinition[];
	signal: AbortSignal;
}

export interface AiProvider {
	/** Streams text deltas and tool calls, then one done event. */
	chat(req: AiChatRequest): AsyncIterable<ModelEvent>;
}

export interface ToolDefinition {
	name: string;
	description: string;
	/** JSON Schema for the tool arguments (generated from Zod). */
	inputSchema: Record<string, unknown>;
}
