export interface Config {
  port: number;
  llmProvider: string;
  nimApiKey: string | undefined;
  llmBaseUrl: string;
  llmModel: string;
}

const NIM_DEFAULT_BASE_URL = "https://integrate.api.nvidia.com/v1";
export const NIM_DEFAULT_MODEL = "nvidia/nemotron-3.5-super-vl-120b-a12b";

/**
 * Reads an environment variable from an explicit env object first (e.g. the
 * Cloudflare Worker bindings in `c.env`, which carry both vars and secrets),
 * falling back to process.env for local Node.js development.
 */
function getEnv(
  name: string,
  env?: Record<string, string | undefined>
): string | undefined {
  if (env && env[name] !== undefined) return env[name];
  if (typeof process !== "undefined" && process.env) {
    return process.env[name];
  }
  return undefined;
}

/**
 * Loads configuration from an explicit bindings object (e.g. `c.env` from a
 * Worker fetch handler) or the local process environment as a fallback.
 * On Workers, secrets like NIM_API_KEY are only reachable through the
 * bindings, so callers must pass them in for the LLM module to work.
 */
export function loadConfig(
  env?: Record<string, string | undefined>
): Config {
  const provider = getEnv("LLM_PROVIDER", env) || "nim";
  const isNim = provider.toLowerCase() === "nim";

  const llmBaseUrl =
    getEnv("LLM_BASE_URL", env) || (isNim ? NIM_DEFAULT_BASE_URL : "");
  const llmModel =
    getEnv("LLM_MODEL", env) || (isNim ? NIM_DEFAULT_MODEL : "gpt-4o-mini");

  return {
    port: Number(getEnv("PORT", env) || 3001),
    llmProvider: provider,
    nimApiKey: (isNim && getEnv("NVIDIA_API_KEY", env)) || getEnv("NIM_API_KEY", env),
    llmBaseUrl,
    llmModel
  };
}

/**
 * Config loaded from the local process environment. Used by the Node.js dev
 * server (src/index.ts) and as a safe default when no bindings are provided.
 */
export const config = loadConfig();