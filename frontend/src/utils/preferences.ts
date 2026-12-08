const VINYL_HOVER_KEY = 'wavelength_vinyl_hover';

export function getVinylHoverEnabled(): boolean {
  try {
    return localStorage.getItem(VINYL_HOVER_KEY) !== '0';
  } catch {
    return true;
  }
}

export function setVinylHoverEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(VINYL_HOVER_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('no-vinyl-peek', !enabled);
  }
}

export function applySavedPreferences(): void {
  const vinylEnabled = getVinylHoverEnabled();
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('no-vinyl-peek', !vinylEnabled);
  }
}
