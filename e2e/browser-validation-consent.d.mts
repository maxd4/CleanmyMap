import type { Page, BrowserContextOptions } from "@playwright/test";

export function createRejectedCookieConsentStorageState(
  baseURL: string,
  timestamp?: number,
): BrowserContextOptions["storageState"];

export function startWithoutCookieConsent(page: Page): Promise<void>;
export function dismissRejectedCookieBanner(page: Page): Promise<void>;
