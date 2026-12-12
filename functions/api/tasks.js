// GET, POST and PATCH /api/tasks (stored in the Notion "Zolz Tasks" database).
import { handlers } from '../../server/items.js';
export const { onRequestGet, onRequestPost, onRequestPatch } = handlers('tasks');
