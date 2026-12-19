/**
 * Biometrics OAuth Configuration & Token Exchange Helpers
 *
 * Holds wearable platform OAuth configuration, authorization URL generation,
 * authorization code exchange, and OAuth token refresh HTTP helpers.
 *
 * @module services/biometrics/oauth-config
 */

import { createLogger } from '../../utils/safe-logger.js';
import type { BiometricPlatform } from './types.js';

const log = createLogger({ module: 'Biometrics' });

// Configuration
export const biometricsConfig = {
  // HealthKit requires native iOS app - use Terra API for web integration
  // See: https://tryterra.co - aggregates Apple Health + 300 other wearables
  healthkit: {
    clientId: process.env.HEALTHKIT_CLIENT_ID || '',
    clientSecret: process.env.HEALTHKIT_CLIENT_SECRET || '',
    redirectUri: process.env.HEALTHKIT_REDIRECT_URI || '',
  },
  // Terra API - Recommended for HealthKit/Apple Health web integration
  terra: {
    apiKey: process.env.TERRA_API_KEY || '',
    devId: process.env.TERRA_DEV_ID || '',
    webhookSecret: process.env.TERRA_WEBHOOK_SECRET || '',
  },
  googlefit: {
    clientId: process.env.GOOGLE_FIT_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_FIT_CLIENT_SECRET || '',
    redirectUri: process.env.GOOGLE_FIT_REDIRECT_URI || '',
  },
  whoop: {
    clientId: process.env.WHOOP_CLIENT_ID || '',
    clientSecret: process.env.WHOOP_CLIENT_SECRET || '',
    redirectUri: process.env.WHOOP_REDIRECT_URI || '',
  },
};

export interface OAuthTokenPayload {
  accessToken: string;
  refreshToken?: string;
  expiresIn: number;
}

/**
 * OAuth authorization URL for a biometric platform. `state` is an opaque value
 * from servers/token/oauth-link-state.ts: it must not encode the user id.
 */
export function getAuthorizationUrl(
  platform: BiometricPlatform,
  userId: string,
  state: string,
  scopes?: string[]
): string {
  switch (platform) {
    case 'healthkit':
      return `ferni://healthkit/auth?state=${state}`;

    case 'googlefit': {
      const googleScopes =
        scopes?.join(' ') ||
        [
          'https://www.googleapis.com/auth/fitness.heart_rate.read',
          'https://www.googleapis.com/auth/fitness.sleep.read',
          'https://www.googleapis.com/auth/fitness.activity.read',
        ].join(' ');
      return (
        `https://accounts.google.com/o/oauth2/v2/auth?` +
        `client_id=${biometricsConfig.googlefit.clientId}&` +
        `redirect_uri=${encodeURIComponent(biometricsConfig.googlefit.redirectUri)}&` +
        `response_type=code&` +
        `scope=${encodeURIComponent(googleScopes)}&` +
        `state=${state}&` +
        `access_type=offline`
      );
    }

    case 'whoop': {
      const whoopScopes =
        scopes?.join(' ') || 'read:recovery read:sleep read:workout read:body_measurement';
      return (
        `https://api.prod.whoop.com/oauth/oauth2/auth?` +
        `client_id=${biometricsConfig.whoop.clientId}&` +
        `redirect_uri=${encodeURIComponent(biometricsConfig.whoop.redirectUri)}&` +
        `response_type=code&` +
        `scope=${encodeURIComponent(whoopScopes)}&` +
        `state=${state}`
      );
    }

    case 'terra':
      if (!biometricsConfig.terra.devId || !biometricsConfig.terra.apiKey) {
        throw new Error('Terra API not configured. Set TERRA_DEV_ID and TERRA_API_KEY env vars.');
      }
      return `TERRA_SESSION_REQUIRED:${state}:${userId}`;

    default:
      throw new Error(`Unsupported platform: ${platform}`);
  }
}

function getOAuthTokenEndpoint(platform: BiometricPlatform): {
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
} | null {
  const platformConfig = biometricsConfig[platform as keyof typeof biometricsConfig];
  if (!platformConfig || !('clientId' in platformConfig)) {
    return null;
  }
  if (platform === 'googlefit') {
    return { tokenUrl: 'https://oauth2.googleapis.com/token', ...platformConfig };
  }
  if (platform === 'whoop') {
    return { tokenUrl: 'https://api.prod.whoop.com/oauth/oauth2/token', ...platformConfig };
  }
  return null;
}

export async function requestOAuthTokenExchange(
  platform: BiometricPlatform,
  code: string
): Promise<OAuthTokenPayload | null> {
  const endpoint = getOAuthTokenEndpoint(platform);
  if (!endpoint) {
    return null;
  }

  const body = new URLSearchParams({
    client_id: endpoint.clientId,
    client_secret: endpoint.clientSecret,
    code,
    grant_type: 'authorization_code',
    redirect_uri: endpoint.redirectUri,
  });

  const response = await fetch(endpoint.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!response.ok) {
    log.error({ platform, status: response.status }, 'Token exchange failed');
    return null;
  }

  const tokens = (await response.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };

  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresIn: tokens.expires_in,
  };
}

export async function requestOAuthTokenRefresh(
  platform: BiometricPlatform,
  refreshTokenValue: string
): Promise<OAuthTokenPayload | null> {
  const endpoint = getOAuthTokenEndpoint(platform);
  if (!endpoint) {
    return null;
  }

  const body = new URLSearchParams({
    client_id: endpoint.clientId,
    client_secret: endpoint.clientSecret,
    refresh_token: refreshTokenValue,
    grant_type: 'refresh_token',
  });

  const response = await fetch(endpoint.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!response.ok) {
    log.error({ platform, status: response.status }, 'Token refresh failed');
    return null;
  }

  const tokens = (await response.json()) as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
  };

  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    expiresIn: tokens.expires_in,
  };
}
