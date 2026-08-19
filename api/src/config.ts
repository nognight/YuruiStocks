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
 * Reads an environment variable in an environment-agnostic way.
 * Works both in Node.js (process.env) and on Cloudflare Workers
 * (where wrangler provides a process.env shim from bindings).
 */
function getEnv(name: string): string | undefined {
  if (typeof process !== "undefined" && process.env) {
    return process.env[name];
  }
  return undefined;
}

/**
 * Centralized configuration loaded from environment variables.
 * Uses sensible defaults so the app can boot without a full setup.
 */
export function loadConfig(): Config {
  const provider = getEnv("LLM_PROVIDER") || "nim";
  const isNim = provider.toLowerCase() === "nim";

  const llmBaseUrl =
    getEnv("LLM_BASE_URL") || (isNim ? NIM_DEFAULT_BASE_URL : "");
  const llmModel = getEnv("LLM_MODEL") || (isNim ? NIM_DEFAULT_MODEL : "gpt-4o-mini");

  return {
    port: Number(getEnv("PORT") || 3001),
    llmProvider: provider,
    nimApiKey: getEnv("NIM_API_KEY"),
    llmBaseUrl,
    llmModel
  };
}

export const config = loadConfig();
