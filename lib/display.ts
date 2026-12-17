// Display settings kept on the phone: sunlight mode (black on white, for reading
// meters outdoors). The colors themselves are in constants/theme.ts.
import { getSetting, setSetting } from '../db/queries';
import { getSunlight, setSunlightState } from '../constants/theme';
import { logActivity } from '../db/activity';

/** Load the stored choice; call once after the database is ready. */
export function loadDisplaySettings(): void {
  setSunlightState(getSetting('sunlight_mode') === '1');
}

export function setSunlight(on: boolean): void {
  setSetting('sunlight_mode', on ? '1' : '0');
  setSunlightState(on);
  logActivity('settings.change', { details: { field: 'sunlight_mode', to: on } });
}

export function toggleSunlight(): void {
  setSunlight(!getSunlight());
}
