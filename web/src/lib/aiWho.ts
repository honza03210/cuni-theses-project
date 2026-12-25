import { app } from './state/app.svelte';
import { L } from './locale.svelte';

/** "“declared use / declared no use” theses" for the current AI-declaration filter. */
export function aiWho(): string {
  return L.t['ai.groups'](app.ai.map((a) => L.t[`ai.${a}` as 'ai.1']).join(' / '));
}
