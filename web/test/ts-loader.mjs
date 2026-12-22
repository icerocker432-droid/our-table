// Node can strip TypeScript types since v22.18/24, but its ESM resolver still
// does not add the `.ts` extension used by Vite's extensionless imports. This
// tiny loader retries unresolved relative imports with the TypeScript suffix.
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (error) {
    if (!specifier.startsWith('.') || /\.[a-z0-9]+$/i.test(specifier)) throw error;
    for (const extension of ['.ts', '.tsx']) {
      try {
        return await nextResolve(`${specifier}${extension}`, context);
      } catch {
        // Try the next extension.
      }
    }
    throw error;
  }
}
