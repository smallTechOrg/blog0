// The author kit's text files, made per request (spec/capabilities/html-mode.md → "Author kit"):
// the prompt and the starter file carry the runtime line of the blog0 serving them, so a file an
// author makes from this site's prompt loads this site's runtime and passes this site's upload
// check — localhost on a dev server, the public address in production. The templates are built
// from spec/b0html by `pnpm b0:runtime`.

import { PROMPT_TEMPLATE, STARTER_TEMPLATE } from '@/lib/b0html/kit-templates.generated';
import { CANONICAL_RUNTIME_ORIGIN, RUNTIME_PATH } from '@/lib/b0html/spec';
import { getConfig } from '@/server/config';

const CANONICAL_RUNTIME_URL = `${CANONICAL_RUNTIME_ORIGIN}${RUNTIME_PATH}`;

/** This site's origin (BLOG0_PUBLIC_BASE_URL). */
export function siteOrigin(): string {
  return new URL(getConfig().publicBaseUrl).origin;
}

/** The runtime URL authors' files use on this site. */
export function siteRuntimeUrl(): string {
  return `${siteOrigin()}${RUNTIME_PATH}`;
}

function withRuntime(template: string, runtimeUrl: string): string {
  return template.split(CANONICAL_RUNTIME_URL).join(runtimeUrl);
}

/** The author prompt with this site's runtime URL. */
export function kitPrompt(runtimeUrl = siteRuntimeUrl()): string {
  return withRuntime(PROMPT_TEMPLATE, runtimeUrl);
}

/** The starter file with this site's runtime URL. */
export function kitStarter(runtimeUrl = siteRuntimeUrl()): string {
  return withRuntime(STARTER_TEMPLATE, runtimeUrl);
}
