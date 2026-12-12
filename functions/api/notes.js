// GET, POST and PATCH /api/notes (stored in the Notion "Zolz Notes" database).
import { handlers } from '../../server/items.js';
export const { onRequestGet, onRequestPost, onRequestPatch } = handlers('notes');
