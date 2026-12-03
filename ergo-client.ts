import "dotenv/config";
import OpenAI from "openai";
import type { ChatCompletion, ChatCompletionMessageParam } from "openai/resources/chat/completions";

export const DEFAULT_BASE_URL = "https://api.experientiallabs.ai/v1";
export const DEFAULT_MODEL = "ergo-1.0";

export class ErgoClientError extends Error {
  constructor(message: string, cause?: unknown) {
    super(message, { cause });
    this.name = "ErgoClientError";
  }
}

export interface ErgoClientOptions {
  apiKey?: string;
  baseURL?: string;
}

export interface ChatCompletionOptions {
  messages: ChatCompletionMessageParam[];
  model?: string;
  maxTokens?: number;
  client?: OpenAI;
}

function assertServerRuntime(): void {
  if (typeof window !== "undefined") {
    throw new ErgoClientError(
      "ergo-client.ts must only run on the backend. Never expose EXPLABS_API_KEY in browser JavaScript."
    );
  }
}

export function createErgoClient(options: ErgoClientOptions = {}): OpenAI {
  assertServerRuntime();
  const resolvedKey = options.apiKey ?? process.env.EXPLABS_API_KEY;
  if (!resolvedKey) {
    throw new ErgoClientError(
      "EXPLABS_API_KEY is not set. Add it to your .env file or environment."
    );
  }

  return new OpenAI({
    apiKey: resolvedKey,
    baseURL: options.baseURL ?? process.env.EXPLABS_BASE_URL ?? DEFAULT_BASE_URL,
  });
}

function mapApiError(err: unknown): ErgoClientError {
  if (err instanceof OpenAI.AuthenticationError) {
    return new ErgoClientError("Authentication failed. Check EXPLABS_API_KEY.", err);
  }
  if (err instanceof OpenAI.RateLimitError) {
    return new ErgoClientError("Rate limit exceeded on Experiential Labs API.", err);
  }
  if (err instanceof OpenAI.APIConnectionError) {
    return new ErgoClientError("Failed to connect to Experiential Labs API.", err);
  }
  if (err instanceof OpenAI.APIError) {
    return new ErgoClientError(`Experiential Labs API error: ${err.message}`, err);
  }
  const message = err instanceof Error ? err.message : String(err);
  return new ErgoClientError(`Unexpected error: ${message}`, err);
}

export async function chatCompletion({
  messages,
  model = DEFAULT_MODEL,
  maxTokens,
  client,
}: ChatCompletionOptions): Promise<ChatCompletion> {
  const activeClient = client ?? createErgoClient();
  try {
    return await activeClient.chat.completions.create({
      model,
      messages,
      ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
    });
  } catch (err) {
    throw mapApiError(err);
  }
}

export async function* streamChatCompletion({
  messages,
  model = DEFAULT_MODEL,
  maxTokens,
  client,
}: ChatCompletionOptions): AsyncGenerator<string, void, unknown> {
  const activeClient = client ?? createErgoClient();
  try {
    const stream = await activeClient.chat.completions.create({
      model,
      messages,
      stream: true,
      ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
    });

    for await (const chunk of stream) {
      const content = chunk.choices?.[0]?.delta?.content;
      if (content) {
        yield content;
      }
    }
  } catch (err) {
    throw mapApiError(err);
  }
}
