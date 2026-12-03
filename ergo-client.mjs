import "dotenv/config";
import OpenAI from "openai";

export const DEFAULT_BASE_URL = "https://api.experientiallabs.ai/v1";
export const DEFAULT_MODEL = "ergo-1.0";

export class ErgoClientError extends Error {
  constructor(message, cause) {
    super(message, { cause });
    this.name = "ErgoClientError";
  }
}

function assertServerRuntime() {
  if (typeof window !== "undefined") {
    throw new ErgoClientError(
      "ergo-client.mjs must only run on the backend. Never expose EXPLABS_API_KEY in browser JavaScript."
    );
  }
}

export function createErgoClient({ apiKey, baseURL } = {}) {
  assertServerRuntime();
  const resolvedKey = apiKey ?? process.env.EXPLABS_API_KEY;
  if (!resolvedKey) {
    throw new ErgoClientError(
      "EXPLABS_API_KEY is not set. Add it to your .env file or environment."
    );
  }

  return new OpenAI({
    apiKey: resolvedKey,
    baseURL: baseURL ?? process.env.EXPLABS_BASE_URL ?? DEFAULT_BASE_URL,
  });
}

function mapApiError(err) {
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
  return new ErgoClientError(`Unexpected error: ${err?.message ?? err}`, err);
}

export async function chatCompletion({
  messages,
  model = DEFAULT_MODEL,
  maxTokens,
  client,
  ...rest
}) {
  const activeClient = client ?? createErgoClient();
  try {
    return await activeClient.chat.completions.create({
      model,
      messages,
      ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
      ...rest,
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
  ...rest
}) {
  const activeClient = client ?? createErgoClient();
  try {
    const stream = await activeClient.chat.completions.create({
      model,
      messages,
      stream: true,
      ...(maxTokens !== undefined ? { max_tokens: maxTokens } : {}),
      ...rest,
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
