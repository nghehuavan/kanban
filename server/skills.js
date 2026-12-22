import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILLS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'skills');

// What a project can choose for each role. The order is also the order inside the prompt.
export const SLOTS = {
  frontend: ['framework'],
  backend: ['language', 'framework', 'database'],
  mobile: ['platform'],
};
export const ROLES = Object.keys(SLOTS);

/** Read one skill file: the first line is "# Name", the rest is the content */
function readSkill(file) {
  const [heading, ...rest] = fs.readFileSync(path.join(SKILLS_DIR, file), 'utf8').split(/\r?\n/);
  return { name: heading.replace(/^#\s+/, '').trim(), content: rest.join('\n').trim() };
}
export const baseSkill = (role) => readSkill(`${role}/base.md`).content;

/**
 * Default skills by file. The folder decides what a skill is:
 * <role>/<kind>/<name>.md, or backend/framework/<language>/<name>.md
 */
function loadSkills() {
  const skills = new Map();
  const add = (role, kind, folder, parent = null) => {
    for (const f of fs.readdirSync(path.join(SKILLS_DIR, folder)).filter((n) => n.endsWith('.md')).sort()) {
      const file = `${folder}/${f}`;
      skills.set(file, { file, role, kind, parent, ...readSkill(file) });
    }
  };
  for (const role of ROLES) {
    for (const kind of SLOTS[role]) {
      const folder = `${role}/${kind}`;
      if (role === 'backend' && kind === 'framework') {
        for (const d of fs.readdirSync(path.join(SKILLS_DIR, folder), { withFileTypes: true })) {
          if (d.isDirectory()) add(role, kind, `${folder}/${d.name}`, `backend/language/${d.name}.md`);
        }
      } else add(role, kind, folder);
    }
  }
  return skills;
}
export const defaultSkills = loadSkills();
