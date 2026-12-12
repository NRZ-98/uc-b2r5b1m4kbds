// GET, POST and PATCH /api/reminders (stored in the Notion "Zolz Reminders" database).
import { handlers } from '../../../server/items.js';
export const { onRequestGet, onRequestPost, onRequestPatch } = handlers('reminders');
