import { isMissingRpcError, recordTrolleyScan } from './laundryRpc';

// Zapis skanów „w tle”: skaner działa dalej, nawet gdy zapis się nie uda.
// Gdy w bazie nie ma jeszcze funkcji record_trolley_scan (migracja nie
// uruchomiona), przestajemy próbować do przeładowania strony.
let scanLogUnavailable = false;

export function logTrolleyScan({ sessionToken, trolleyNo, source, clientName = null }) {
  if (scanLogUnavailable || !sessionToken || !trolleyNo || !source) return;
  recordTrolleyScan(sessionToken, trolleyNo, source, clientName).catch(error => {
    if (isMissingRpcError(error)) scanLogUnavailable = true;
  });
}
