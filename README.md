# AI Kanban

A Node.js Kanban board for assigning tasks to AI agent CLIs (Claude CLI, Antigravity CLI) and chatting with the agent inside each task.

## Getting started

```bash
npm install
npm start            # http://127.0.0.1:6789
# PORT=4000 npm start          change the port
# KANBAN_DATA_DIR=/path npm start   change where data is stored
```

Requires Node.js >= 18 and the CLIs you want to use (`claude`, `agy`) in your PATH, or their absolute paths set in **AI Brains**.

## Features

| Feature | How to use |
| --- | --- |
| AI Agents | Who does the work: name, one or more roles (Front-End, Back-End, Mobile, or none), prompt and base skills. **FE Dev**, **BE Dev**, **Mobile Dev** and **FullStack Dev** are included. Prompt and skills are sent when a conversation starts |
| Skills | What an agent should know about a technology: frameworks, languages, databases and mobile platforms. 28 are included. Edit them, reset them to the original, or add your own |
| Project technologies | Chosen in **Add project** or **Settings**. An agent receives its base skills plus the project's skills for all of its roles. After a change, the next message in a task starts a new session with recent history |
| AI Brains | What runs the work: CLI (Claude or Antigravity), model, effort (low, medium, high, extra high), command, arguments and permission setting. **claude_default** and **agy_default** are included and use each CLI's own default model and effort. Named automatically: `claude_<model>_<effort>`, `agy_<model>`. An `--effort` in the extra arguments overrides the Effort setting. Antigravity models come from `agy models` |
| Multiple projects | **Add project**, then type the folder path or press **Choose** to open the built-in folder picker (Windows, macOS and Linux). It starts in your home folder. **Settings** in the project header changes its name, prompt, and the default agent and brain preselected for new tasks, or removes it |
| Project prompt | **Settings** in the project header: rules sent with every message to any agent in that project. Starts with a plan-first rule (`DEFAULT_PROJECT_PROMPT` in `server/presets.js`); edit it, reset it, or clear it to send nothing |
| Drag-and-drop board | Queue → To Do → In Progress → Review → Done |
| Switch agent or brain | Pick another one inside a task. A new session starts and recent conversation history is passed to it |
| Conversations | Each task is one conversation; the agent resumes the same session (`--resume` / `--conversation` / `--session`) |
| Restart task | Inside a task: deletes its conversation and runs the agent again in a new session from your first request, using the current title, description, agent and project prompt. Stop the agent first if it is running |
| Attachments | Drop files, paste images (⌘/Ctrl+V) or press **Attach** |
| File suggestions | Type `@` to find files in the project folder (skips `node_modules`, `.git`, `.env`, keys…) |
| Agent status on cards | Spinner (working) · question mark (needs input) · check (finished) · triangle (error) |

Automation:

- Moving a task with no conversation to **In Progress** starts the agent with the task's title and description.
- The project prompt is sent with every message. By default it tells the agent to write a plan first, then carry it out in the same run.
- When the agent finishes a task that is in "In Progress", the task moves to **Review**.
- When the agent ends with a question or is denied a permission, the card shows a question mark. Reply in the chat to continue.

## Data and moving to another machine

All data lives in `data/`:

- `data/kanban.db`: SQLite (agents, edited and custom skills, brains, projects, tasks, conversations)
- `data/uploads/`: attachments
- `data/kanban.backup-*.db`: automatic copy made before a database upgrade

To move to another machine, **stop the server first**, then copy the whole `data/` folder. If project paths differ on the new machine, remove and re-add the project, or update it through `PUT /api/projects/:id`.

The **Queue** column is stored as `backlog` in the database and API.

## Notes

- Agents run non-interactively (`-p` / `run`). "Needs input" is therefore detected when a run ends with a question, uses a tool that asks the user, or is denied a permission.
- **Auto-approve permissions** (`--dangerously-skip-permissions`) is OFF by default. Enable it only for projects you trust.
- Existing OpenCode brains keep working, but new ones can no longer be created in the UI.
- The server listens on `127.0.0.1` only and has no login. Do not expose it to a network.

## Default skills

Default skills are Markdown files in `server/skills/`. The folder decides where a skill appears, and the first line (`# Name`) is its name:

- `<role>/base.md`: base skills, copied into the built-in agent when it is created. Later changes to this file do not update existing agents.
- `<role>/<type>/<name>.md`: a technology, for example `frontend/framework/react.md`.
- `backend/framework/<language>/<name>.md`: a backend framework of that language.

To add a default skill, add a file and restart the server. Unedited skills always use the file; edits made in the UI are stored in the database and win over the file.

## Structure

```
server/index.js   REST API + WebSocket + run orchestration
server/runner.js  Builds CLI commands and parses each agent's stream-json output
server/db.js      SQLite schema, upgrades and default data
server/presets.js Built-in FE / BE / Mobile / FullStack Dev prompts
server/skills/    Default skills, one Markdown file each
server/skills.js  Reads the default skill files
server/skill-store.js  Skills in the database and project selections
test/             Tests (npm test)
public/           Plain HTML/CSS/JS UI (no build step)
public/vendor/    Bulma 1.0.4 (CSS, MIT license)
```
