/**
 * Public donation page for the project's Lava.top creator.
 * No API key belongs here: the public URL is resolved once on the server side
 * with the author's private key; the browser only opens this https page.
 */
const DEFAULT_SUPPORT_URL = 'https://app.lava.top/4212315326?donate=open';

function configuredSupportUrl(): string {
  const override = import.meta.env.VITE_SUPPORT_URL?.trim();
  if (!override) return DEFAULT_SUPPORT_URL;
  try {
    const url = new URL(override);
    return url.protocol === 'https:' ? url.toString() : DEFAULT_SUPPORT_URL;
  } catch {
    return DEFAULT_SUPPORT_URL;
  }
}

/** Can be overridden for forks via VITE_SUPPORT_URL at build time. */
export const SUPPORT_URL = configuredSupportUrl();
