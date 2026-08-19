import "dotenv/config";

export interface Config {
  port: number;
  llmProvider: string;
  nimApiKey: string | undefined;
  llmBaseUrl: string;
  llmModel: string;
}

const NIM_DEFAULT_BASE_URL = "https://integrate.api.nvidia.com/v1";
const NIM_DEFAULT_MODEL = "nvidia/llama-3.1-nemotron-70b-instruct";

/**
 * Centralized configuration loaded from environment variables.
 * Uses sensible defaults so the app can boot without a full setup.
 */
export function loadConfig(): Config {
  const provider = process.env.LLM_PROVIDER || "nim";
  const isNim = provider.toLowerCase() === "nim";

  const llmBaseUrl =
    process.env.LLM_BASE_URL || (isNim ? NIM_DEFAULT_BASE_URL : "");
  const llmModel = process.env.LLM_MODEL || (isNim ? NIM_DEFAULT_MODEL : "gpt-4o-mini");

  return {
    port: Number(process.env.PORT || 3001),
    llmProvider: provider,
    nimApiKey: process.env.NIM_API_KEY,
    llmBaseUrl,
    llmModel
  };
}

export const config = loadConfig();
