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

/** True when the provider is configured (has at least a client id). */
export function isProviderConfigured(
  provider: OAuthProvider,
  env: Record<string, string | undefined>
): boolean {
  const vars = PROVIDER_ENV[provider];
  return Boolean(env[vars.clientId]);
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
  const vars = PROVIDER_ENV[provider];
  const appleVars = vars as (typeof PROVIDER_ENV)["apple"];
  return {
    clientId: env[vars.clientId] ?? "",
    clientSecret: env[vars.clientSecret] ?? "",
    teamId: env[appleVars.teamId],
    keyId: env[appleVars.keyId],
    privateKey: env[appleVars.privateKey]
  };
}
