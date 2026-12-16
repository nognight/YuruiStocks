import { OpenAI } from "openai";
import { loadConfig, NIM_DEFAULT_MODEL, type Config } from "../config.js";

type Message = OpenAI.Chat.ChatCompletionMessageParam;

export interface LlmClient {
  chat(messages: Message[], signal?: AbortSignal): Promise<string>;
  stream(messages: Message[], signal?: AbortSignal): AsyncIterable<string>;
}

export class OpenAiLlmClient implements LlmClient {
  private client: OpenAI;

  constructor(private config: Config) {
    this.client = new OpenAI({
      apiKey: config.nimApiKey || "not-set",
      baseURL: config.llmBaseUrl || undefined
    });
  }

  async *stream(messages: Message[], signal?: AbortSignal) {
    const model = this.config.llmModel;
    if (this.config.llmProvider.toLowerCase() !== "nim" || model !== NIM_DEFAULT_MODEL) {
      const completion = await this.client.chat.completions.create(
        { model, messages, temperature: 0.2 },
        { signal }
      );
      const answer = completion.choices[0]?.message?.content?.trim();
      if (!answer) throw new Error("Empty model response");
      yield answer;
      return;
    }

    const request = {
      model,
      messages,
      temperature: 1,
      top_p: 0.95,
      max_tokens: 16384,
      parallel_tool_calls: true,
      seed: 42,
      chat_template_kwargs: { enable_thinking: true },
      stream: true as const
    };
    const chunks = await this.client.chat.completions.create(request, { signal });
    let complete = false;
    let hasAnswer = false;
    for await (const chunk of chunks) {
      const choice = chunk.choices[0];
      if (!choice) continue;
      if (choice.finish_reason === "stop") complete = true;
      // Only publish answer text, never the model's reasoning_content.
      const content = choice.delta?.content;
      if (content) {
        if (content.trim()) hasAnswer = true;
        yield content;
      }
    }
    if (!hasAnswer || !complete) throw new Error("Incomplete model response");
  }

  async chat(messages: Message[], signal?: AbortSignal) {
    let answer = "";
    for await (const text of this.stream(messages, signal)) answer += text;
    return answer.trim();
  }
}

export function createLlmClient(env?: Record<string, string | undefined>): LlmClient {
  return new OpenAiLlmClient(loadConfig(env));
}
