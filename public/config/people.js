// Who the two people are and their starting settings. No emails, no Apple IDs,
// no calendar links: those live only in Cloudflare secrets.
// Every value below except id and name can be changed in the app's Settings.
export const PEOPLE = {
  naim: {
    id: 'naim',
    name: 'Naim',
    home: { city: 'London', tz: 'Europe/London' },
    mode: 'weekdays',               // fixed weekday hours
    bedtime: '01:00',
    wake: '08:00',                  // until the Alarm stopped Shortcut fires
    weekendWake: '08:00',
    workHours: { days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00', tz: 'Europe/London' },
    workKeywords: ['Work', 'Extra'],
  },
  annaliese: {
    id: 'annaliese',
    name: 'Annaliese',
    home: { city: 'Brisbane', tz: 'Australia/Brisbane' },
    mode: 'shifts',                 // wake time follows her shifts
    bedtime: '22:30',
    wake: '07:00',
    weekendWake: '08:00',           // used on days off
    workHours: null,
    shiftKeywords: ['Shift', 'ICU', 'On call', 'Long day', 'Night duty'],
    workKeywords: [],
  },
};

export const PERSON_IDS = ['naim', 'annaliese'];
export const CALENDARS = ['naim', 'annaliese', 'joint'];
export const other = (id) => (id === 'naim' ? 'annaliese' : 'naim');

/** Words that mark a calendar event as travel. */
export const TRAVEL_KEYWORDS = ['Flight', 'Fly', 'Flying', 'Travel', 'Train', 'Drive to', 'Return to'];

/** Settings for a person: the defaults above with that person's saved changes on top. */
export function settingsFor(id, saved = {}) {
  const base = PEOPLE[id];
  const s = { ...base, ...(saved || {}) };
  s.id = base.id;
  s.name = base.name;
  s.home = base.home;
  return s;
}
