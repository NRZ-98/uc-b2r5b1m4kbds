// Built-in city table: used for the travel time-zone switch, "Next time together"
// and the sunrise/sunset fallback when location is off. Coordinates are city centres.
export const CITIES = [
  { name: 'London', tz: 'Europe/London', lat: 51.5074, lon: -0.1278, codes: ['LHR', 'LGW', 'STN', 'LTN', 'LCY'] },
  { name: 'Brisbane', tz: 'Australia/Brisbane', lat: -27.4698, lon: 153.0251, codes: ['BNE'] },
  { name: 'Gold Coast', tz: 'Australia/Brisbane', lat: -28.0167, lon: 153.4, codes: ['OOL'] },
  { name: 'Sydney', tz: 'Australia/Sydney', lat: -33.8688, lon: 151.2093, codes: ['SYD'] },
  { name: 'Melbourne', tz: 'Australia/Melbourne', lat: -37.8136, lon: 144.9631, codes: ['MEL'] },
  { name: 'Perth', tz: 'Australia/Perth', lat: -31.9505, lon: 115.8605, codes: ['PER'] },
  { name: 'Cairns', tz: 'Australia/Brisbane', lat: -16.9186, lon: 145.7781, codes: ['CNS'] },
  { name: 'Adelaide', tz: 'Australia/Adelaide', lat: -34.9285, lon: 138.6007, codes: ['ADL'] },
  { name: 'Auckland', tz: 'Pacific/Auckland', lat: -36.8485, lon: 174.7633, codes: ['AKL'] },
  { name: 'Singapore', tz: 'Asia/Singapore', lat: 1.3521, lon: 103.8198, codes: ['SIN'] },
  { name: 'Kuala Lumpur', tz: 'Asia/Kuala_Lumpur', lat: 3.139, lon: 101.6869, codes: ['KUL'] },
  { name: 'Bangkok', tz: 'Asia/Bangkok', lat: 13.7563, lon: 100.5018, codes: ['BKK'] },
  { name: 'Hong Kong', tz: 'Asia/Hong_Kong', lat: 22.3193, lon: 114.1694, codes: ['HKG'] },
  { name: 'Tokyo', tz: 'Asia/Tokyo', lat: 35.6762, lon: 139.6503, codes: ['HND', 'NRT'] },
  { name: 'Bali', tz: 'Asia/Makassar', lat: -8.6705, lon: 115.2126, codes: ['DPS', 'Denpasar'] },
  { name: 'Dubai', tz: 'Asia/Dubai', lat: 25.2048, lon: 55.2708, codes: ['DXB'] },
  { name: 'Abu Dhabi', tz: 'Asia/Dubai', lat: 24.4539, lon: 54.3773, codes: ['AUH'] },
  { name: 'Doha', tz: 'Asia/Qatar', lat: 25.2854, lon: 51.531, codes: ['DOH'] },
  { name: 'Paris', tz: 'Europe/Paris', lat: 48.8566, lon: 2.3522, codes: ['CDG', 'ORY'] },
  { name: 'Amsterdam', tz: 'Europe/Amsterdam', lat: 52.3676, lon: 4.9041, codes: ['AMS'] },
  { name: 'Frankfurt', tz: 'Europe/Berlin', lat: 50.1109, lon: 8.6821, codes: ['FRA'] },
  { name: 'Manchester', tz: 'Europe/London', lat: 53.4808, lon: -2.2426, codes: ['MAN'] },
  { name: 'Edinburgh', tz: 'Europe/London', lat: 55.9533, lon: -3.1883, codes: ['EDI'] },
  { name: 'Dublin', tz: 'Europe/Dublin', lat: 53.3498, lon: -6.2603, codes: ['DUB'] },
  { name: 'New York', tz: 'America/New_York', lat: 40.7128, lon: -74.006, codes: ['JFK', 'EWR', 'NYC'] },
  { name: 'Los Angeles', tz: 'America/Los_Angeles', lat: 34.0522, lon: -118.2437, codes: ['LAX'] },
];

/** Default city for a zone (first match), or null. */
export function cityForZone(tz) {
  return CITIES.find((c) => c.tz === tz) || null;
}

export function cityByName(name) {
  if (!name) return null;
  const n = String(name).trim().toLowerCase();
  return CITIES.find((c) => c.name.toLowerCase() === n) || null;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Every city named in a text, with its position. Names match case-insensitively, codes only in capitals. */
export function citiesInText(text) {
  const out = [];
  if (!text) return out;
  for (const c of CITIES) {
    const re = new RegExp(`\\b${escapeRe(c.name)}\\b`, 'gi');
    let m;
    while ((m = re.exec(text))) out.push({ city: c, index: m.index });
    for (const code of c.codes) {
      const rc = new RegExp(`\\b${escapeRe(code)}\\b`, /^[A-Z]{3}$/.test(code) ? 'g' : 'gi');
      while ((m = rc.exec(text))) out.push({ city: c, index: m.index });
    }
  }
  return out.sort((a, b) => a.index - b.index);
}
