# AI Kanban

A Kanban board where every task goes through **Plan → Coding → Review → Test → Done**. Each step runs an AI agent CLI (Claude CLI or Antigravity CLI) with its own rules, skills and model, and you decide when to run a step and when to move on.

## Getting started

```bash
npm install
npm start            # http://127.0.0.1:6789
# PORT=4000 npm start               change the port
# KANBAN_DATA_DIR=/path npm start   change where data is stored
npm test
```

Requires Node.js >= 18 and the CLIs you want to use (`claude`, `agy`) in your PATH, or their full paths set in **AI Brains**.

## How a task works

1. **Add task** in the Plan column. Nothing runs yet.
2. Press **Run Plan**. When the agent finishes, read its final result.
3. Press **Move to Coding**, then **Run Coding**, and so on until Done.

| The step is… | You can |
| --- | --- |
| Not started | Run it, or return to an earlier step |
| Running | Stop it |
| Needs input | Reply, or run it again |
| Finished (Plan, Coding) / Passed (Review, Test) | Move to the next step, run again, or return |
| Failed (Review, Test) | Return to Coding or another earlier step, or run again |
| Error or Stopped | Run it again. The task stays locked until a run succeeds |
| Outdated | Run it again, because an earlier step has changed since |

- Passed and Failed exist only in Review and Test.
- Each step keeps one final result. A new run replaces it only when it finishes; after an error the old result stays readable but does not unlock the task.
- The next agents receive the complete results of the earlier steps, your messages and your attachments.
- Your messages are kept when a step runs again. Press **Remove** on one to stop sending it.
- Dragging a card only changes its order inside the column.

## Settings

| Item | What it is |
| --- | --- |
| Skills | Guidelines in groups: Plan, Coding, Review, Test, Frontend, Backend, Database, Mobile, plus your own groups. Built-in skills can be edited and reset; custom skills can be added in **Skills** or in the project form |
| AI Brains | CLI, model, effort, command, extra arguments and permissions |
| Project | Folder, a prompt for every step, and the brain and skills of each step |
| Task | Can use another brain for one of its steps: choose it next to **Run** |

A new project starts with the skills of the Plan, Coding, Review and Test groups in the step of the same name. Add the skills of your stack (Laravel, MySQL…) to the steps that need them, or copy the brains and skills of another project.

Each step also has fixed rules in `server/step-rules.js`, e.g. Plan and Review do not change files. When instructions disagree: your messages in the task > step rules > project prompt > skills.

## Permissions

Agents run without a terminal, so the CLI cannot ask you for permission, and a reply in the board does not grant one. **Auto-approve permissions** on a brain is off by default:

- **Off**: the CLI's own settings decide. Coding and Test may be refused when they edit files or run commands; the run log says what was refused.
- **On**: every step using that brain works without any permission check. To limit it, create two brains and use the approved one only for the steps that need it.

"Do not change files" for Plan and Review is an instruction, not a lock.

## Good to know

- Tasks of one project share its folder. Two agents running at once may change the same files, so the board asks first. Review may also see uncommitted changes of other tasks.
- The server listens on `127.0.0.1` and has no login. Do not expose it to a network.
- Antigravity receives the prompt on the command line, which limits its length. Use a Claude brain for very long tasks.

## Data

Everything is in `data/`: `kanban-v2.db` (SQLite) and `uploads-v2/`. To move to another machine, stop the server and copy the folder.

Version 1 data (`kanban.db`, `uploads/`) is neither used nor changed.

## Built-in skills

`server/skills/<group>/<name>.md`; the first line (`# Name`) is the name. Add a file and restart to add a skill. Unedited skills always use the file.

## Structure

```
server/workflow.js     Rules: what a task may do in each state
server/engine.js       Runs steps and applies the rules; emits "finished" after each run
server/outcome.js      Reads how a run ended (RESULT: DONE, PASS, FAIL, NEEDS_INPUT)
server/prompt.js       Builds what an agent receives
server/runner.js       Starts the CLIs and parses their output
server/step-rules.js   Fixed rules of each step
server/catalog.js      Brains, skills and projects
server/db.js           SQLite schema and first data
server/app.js          REST API and WebSocket
public/                Plain HTML, CSS and JS modules (no build step)
test/, testing/        Tests, and the fake CLI they use
```

**Automatic mode later:** listen to the `finished` event in `server/engine.js` and call `nextStep`, `returnStep` and `runStep`. They enforce the same rules as the buttons; `runCount` can limit the loop.
