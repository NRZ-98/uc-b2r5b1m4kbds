// GET, POST and PATCH /api/trips (stored in the Notion "Zolz Trips" database).
import { handlers } from '../../server/items.js';
export const { onRequestGet, onRequestPost, onRequestPatch } = handlers('trips');
