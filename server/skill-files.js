import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILLS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'skills');

// Built-in groups, in display and prompt order. The key is the folder name in server/skills/.
export const DEFAULT_GROUPS = {
  plan: 'Plan', coding: 'Coding', review: 'Review', test: 'Test',
  frontend: 'Frontend', backend: 'Backend', database: 'Database', mobile: 'Mobile',
};

/** Built-in skills by file ("backend/laravel.md"): the first line is "# Name", the rest is the content */
export const defaultSkills = new Map(Object.keys(DEFAULT_GROUPS).flatMap((group) =>
  fs.readdirSync(path.join(SKILLS_DIR, group)).filter((f) => f.endsWith('.md')).sort().map((f) => {
    const file = `${group}/${f}`;
    const [heading, ...rest] = fs.readFileSync(path.join(SKILLS_DIR, file), 'utf8').split(/\r?\n/);
    return [file, { file, group, name: heading.replace(/^#\s+/, '').trim(), content: rest.join('\n').trim() }];
  })));
