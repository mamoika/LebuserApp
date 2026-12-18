import { isChunkImportError } from './chunkReload.js';

function errorMessages(event, hint) {
  const original = hint?.originalException;
  return [
    typeof original === 'string' ? original : original?.message,
    event?.message,
    event?.logentry?.message,
    ...(event?.exception?.values || []).map(value => value?.value),
  ].filter(Boolean).map(String);
}

export function shouldIgnoreRecoveredPreloadError(event, hint, reloadPending) {
  return Boolean(reloadPending && errorMessages(event, hint).some(message => (
    /Unable to preload CSS/i.test(message) || isChunkImportError(message)
  )));
}
