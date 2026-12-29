import type { OAuthProvider, OAuthProviderConfig } from "../types.js";

/** Environment variable names for each provider's credentials. */
export const PROVIDER_ENV = {
  google: {
    clientId: "OAUTH_GOOGLE_CLIENT_ID",
    clientSecret: "OAUTH_GOOGLE_CLIENT_SECRET"
  },
  apple: {
    clientId: "OAUTH_APPLE_CLIENT_ID",
    clientSecret: "OAUTH_APPLE_CLIENT_SECRET",
    teamId: "OAUTH_APPLE_TEAM_ID",
    keyId: "OAUTH_APPLE_KEY_ID",
    privateKey: "OAUTH_APPLE_PRIVATE_KEY"
  },
  wechat: {
    clientId: "OAUTH_WECHAT_APP_ID",
    clientSecret: "OAUTH_WECHAT_APP_SECRET"
  },
  telegram: {
    clientId: "OAUTH_TELEGRAM_BOT_TOKEN",
    clientSecret: "OAUTH_TELEGRAM_BOT_TOKEN"
  }
} as const;

/** Canonical display name for each provider. */
export const PROVIDER_LABEL: Record<OAuthProvider, string> = {
  google: "Google",
  apple: "Apple",
  wechat: "WeChat",
  telegram: "Telegram"
};

/** True when the provider has all required credentials configured. */
export function isProviderConfigured(
  provider: OAuthProvider,
  env: Record<string, string | undefined>
): boolean {
  switch (provider) {
    case "google":
      return Boolean(
        env[PROVIDER_ENV.google.clientId] &&
          env[PROVIDER_ENV.google.clientSecret]
      );
    case "apple":
      return Boolean(
        env[PROVIDER_ENV.apple.clientId] &&
          (env[PROVIDER_ENV.apple.clientSecret] ||
            (env[PROVIDER_ENV.apple.teamId] &&
              env[PROVIDER_ENV.apple.keyId] &&
              env[PROVIDER_ENV.apple.privateKey]))
      );
    case "wechat":
      return Boolean(
        env[PROVIDER_ENV.wechat.clientId] &&
          env[PROVIDER_ENV.wechat.clientSecret]
      );
    case "telegram": {
      const token = env[PROVIDER_ENV.telegram.clientSecret] ?? "";
      const [botId, secretPart] = token.split(":");
      return Boolean(botId && /^\d+$/.test(botId) && secretPart);
    }
  }
}

/**
 * Returns the OAuth endpoints + scopes for a provider.
 * Provider-specific edge cases (Apple client secret JWT, WeChat OAuth via web
 * app, Telegram login widget) are handled by the callers in oauth.ts.
 */
export function getProviderEndpoints(
  provider: OAuthProvider
): {
  authorizeUrl: string;
  tokenUrl: string;
  defaultScopes: string[];
} {
  switch (provider) {
    case "google":
      return {
        authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
        tokenUrl: "https://oauth2.googleapis.com/token",
        defaultScopes: ["openid", "email", "profile"]
      };
    case "apple":
      return {
        authorizeUrl: "https://appleid.apple.com/auth/authorize",
        tokenUrl: "https://appleid.apple.com/auth/token",
        defaultScopes: ["name", "email"]
      };
    case "wechat":
      return {
        authorizeUrl: "https://open.weixin.qq.com/connect/qrconnect",
        tokenUrl: "https://api.weixin.qq.com/sns/oauth2/access_token",
        defaultScopes: ["snsapi_login"]
      };
    case "telegram":
      // Telegram uses the login widget (no OAuth2 code exchange). It is handled
      // as a signed payload (id / auth_date / hash) validated against the bot token.
      return {
        authorizeUrl: "https://oauth.telegram.org/auth",
        tokenUrl: "",
        defaultScopes: []
      };
  }
}

/** Reads a provider config from env string bindings. */
export function readProviderConfig(
  provider: OAuthProvider,
  env: Record<string, string | undefined>
): OAuthProviderConfig {
  if (provider === "telegram") {
    const botToken = env[PROVIDER_ENV.telegram.clientSecret] ?? "";
    // Never expose the full bot token as clientId; bot_id is only the numeric prefix.
    const botId = botToken.includes(":") ? botToken.split(":")[0] : "";
    return {
      clientId: botId,
      clientSecret: botToken
    };
  }

  const vars = PROVIDER_ENV[provider];
  const appleVars = vars as (typeof PROVIDER_ENV)["apple"];
  return {
    clientId: env[vars.clientId] ?? "",
    clientSecret: env[vars.clientSecret] ?? "",
    teamId: appleVars.teamId ? env[appleVars.teamId] : undefined,
    keyId: appleVars.keyId ? env[appleVars.keyId] : undefined,
    privateKey: appleVars.privateKey ? env[appleVars.privateKey] : undefined
  };
}
