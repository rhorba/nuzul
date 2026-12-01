import { EnvironmentProviders, Provider, inject, provideAppInitializer } from '@angular/core';
import { AbstractSecurityStorage, LogLevel, OpenIdConfiguration, provideAuth } from 'angular-auth-oidc-client';
import { AppConfig } from '../config/app-config';
import { AuthService } from './auth.service';
import { InMemorySecurityStorage } from './in-memory-security-storage';

/**
 * Code flow + PKCE (S256) against Keycloak. Renewal uses the hidden prompt=none iframe (silent-renew.html) both at
 * startup and before the access token expires: with useRefreshToken the library renews only from a refresh token,
 * which an in-memory store loses on every reload, and it cannot mix the two modes in one config.
 */
export function oidcConfig(config: AppConfig, origin: string): OpenIdConfiguration {
  return {
    authority: config.oidcIssuer,
    clientId: config.oidcClientId,
    redirectUrl: `${origin}/`,
    // The library only treats the redirect path "/" as a callback, like AuthService.isAuthorizeCallback
    checkRedirectUrlWhenCheckingIfIsCallback: true,
    postLogoutRedirectUri: `${origin}/`,
    responseType: 'code',
    scope: 'openid profile',
    silentRenew: true,
    silentRenewUrl: `${origin}/silent-renew.html`,
    silentRenewTimeoutInSeconds: 10,
    renewTimeBeforeTokenExpiresInSeconds: 30,
    useRefreshToken: false,
    // Display name and roles come from the tokens: no extra userinfo call
    autoUserInfo: false,
    // Stops the library's own router.navigateByUrl('/') after a callback, which would race AuthService.init's
    // landing on the return path; AuthService also cleans ?code=&state= from the URL itself
    triggerAuthorizationResultEvent: true,
    // The library's debug logs print whole token responses; tokens and claims must never reach the console
    logLevel: LogLevel.None,
  };
}

export function provideNuzulAuth(
  config: AppConfig,
  origin: string = window.location.origin,
): (Provider | EnvironmentProviders)[] {
  return [
    provideAuth({ config: oidcConfig(config, origin) }),
    // Listed after provideAuth so it replaces the library's default sessionStorage-backed store
    { provide: AbstractSecurityStorage, useExisting: InMemorySecurityStorage },
    provideAppInitializer(() => inject(AuthService).init()),
  ];
}
