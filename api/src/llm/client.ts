import { OpenAI } from "openai";
import { loadConfig, type Config } from "../config.js";

export interface LlmClient {
  chat(messages: { role: "system" | "user"; content: string }[]): Promise<string>;
}

/**
 * OpenAI-compatible client that can connect to NIM or any other
 * OpenAI-compatible LLM provider (e.g. Azure, Together, local vLLM, etc.).
 *
 * The provider is switchable via the `LLM_PROVIDER` environment variable:
 *   - "nim"   -> uses the NVIDIA NIM endpoint with NIM_API_KEY
 *   - other   -> uses the OpenAI default base URL, or a custom LLM_BASE_URL
 */
export class OpenAiLlmClient implements LlmClient {
  private client: OpenAI;
  private model: string;

  constructor(config: Config) {
    const baseURL = config.llmBaseUrl || undefined;
    const apiKey = config.nimApiKey || "not-set";

    this.client = new OpenAI({
      apiKey,
      ...(baseURL ? { baseURL } : {})
    });
    this.model = config.llmModel;
  }

  async chat(messages: { role: "system" | "user"; content: string }[]): Promise<string> {
    const completion = await this.client.chat.completions.create({
      model: this.model,
      messages,
      temperature: 0.2
    });

    return completion.choices[0]?.message?.content?.trim() ?? "";
  }
}

/**
 * Factory used to swap the LLM implementation if other providers are added later.
 *
 * Accepts an optional env bindings object (e.g. `c.env` from a Worker fetch
 * handler). When omitted, it falls back to the local process environment, which
 * is what the Node.js dev server uses.
 */
export function createLlmClient(
  env?: Record<string, string | undefined>
): LlmClient {
  return new OpenAiLlmClient(loadConfig(env));
}