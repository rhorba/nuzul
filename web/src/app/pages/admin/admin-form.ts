/** Server problems to show at the top of an admin form: the rejection itself, or a failure to save at all. */
export type SaveProblem = { readonly kind: 'rejected'; readonly messages: readonly string[] } | { readonly kind: 'failed' };
