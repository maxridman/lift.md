/**
 * A Google Maps link to a building's pin (CRM revision 1, remark 5): the
 * "Share" button copies it so a technician can open directions. Built from
 * the coordinates alone, with no API key; nothing is sent to Google until
 * someone opens the link.
 */
export function googleMapsLink(lat: number, lon: number): string {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new RangeError("coordinates out of range");
  }
  // Six decimals is about 10 cm, finer than any pin we store.
  return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lon.toFixed(6)}`;
}
