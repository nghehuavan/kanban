# AI Kanban

A Kanban board where every task goes through **Plan → Coding → Review → Test → Done**. Each step runs an AI agent CLI (Claude CLI or Antigravity CLI) with its own rules, skills and model, and you decide when to run a step and when to move on.

## Getting started

```bash
npm install
npm start            # http://127.0.0.1:6789
# PORT=4000 npm start               change the port
# KANBAN_DATA_DIR=/path npm start   change where data is stored
npm run dev          # restart the server and reload the page when server/ or public/ changes
npm test
```

Requires Node.js >= 22 and the CLIs you want to use (`claude`, `agy`) in your PATH, or their full paths set in **AI Agents**.

The first time you open the board, it says `hi` to each CLI (this uses a few tokens) to see which ones are installed, signed in and answering. The first one that works becomes the default agent of new projects, Claude before Antigravity. The check comes back when you open the board while there is no default agent or it failed its last test; run it again with **Check agents** in **AI Agents**. There, an agent is tested whenever you choose another CLI, model or effort, and an icon in the list shows whether it works. A new command or new arguments are tested after you save.

## How a task works

1. Press **+** (Add task) in the Plan column. Nothing runs yet. The other columns have the same button, except Done, for a task that does not need the earlier steps.
2. Press **Run Plan**. When the agent finishes, read `plan.md`, and correct it if needed.
3. Press **Move to Coding**, then **Run Coding**, and so on until Done. You can also move a task to any other column, e.g. from Coding straight to Test or Done, unless its agent is running: drag its card, or use **Move to** in the task.

| The step is… | You can |
| --- | --- |
| Not started | Run it |
| Running | Stop it |
| Has Q/A | Answer in the message box and press the send button, or run it again |
| Finished (Plan, Coding) / Passed (Review, Test) | Move to the next step, or run again |
| Failed (Review, Test) | Return to Coding, or run again |
| Error or Stopped | Run it again |
| Outdated | Run it again, because an earlier step has changed since |

- These are the usual actions. In every state but Running, **Move to** and **Return to** in the task also reach any other column. The agent of a later step is told which earlier steps were skipped or are outdated.
- Passed and Failed exist only in Review and Test.
- Each step has one Markdown document, and every change adds a version. After an error the last version stays.
- Coding receives the latest `plan.md`, and your messages that are newer than it. Review and Test work from the task, all your messages and the real code, and open the documents of the earlier steps when they need them. When you edited `plan.md` by hand, they are told to read it, and your older Plan messages are left out. Every step receives your attachments.
- **Send** continues the chat with the agent of the step in the same session, so it still knows the code it has read. Ask a question, and it only answers. Request a change, or settle something the later steps must know, and it adds a new version of the document, also when no file changed. If it only answered and you want to keep the outcome, ask it to record it.
- **Run again** starts a new session. The chat and the versions stay; the **Log**, with what the agent thinks and does on the way, starts over. Use it when a chat has become long, because a long session costs more tokens.
- New sessions receive your messages.
- When you run Coding without a `plan.md`, its agent writes one for the Plan step first, then goes on without waiting for approval.
- Drag a card inside its column to change the order, or to another column to move the task there. A running task cannot leave its column.
- The search box at the bottom of a column shows only its tasks whose title, description or `#ID` contain every word you type. Case and accents do not matter. To search in documents and chats too, ask the **Assistant**.

## Step documents

| Step | Document | Holds |
| --- | --- | --- |
| Plan | `plan.md` | Goal, scope, files to change, steps, risks, verification |
| Coding | `coding.md` | Changed files, differences from the plan, checks with real results |
| Review | `review.md` | Problems found and what was checked |
| Test | `test.md` | What was tested, failures, what was not tested |

They are stored in the database with the task, not in the project folder. What you settle in the chat is listed under **Decisions** at the end of the document, with the reason. Each version is at the end of the reply that brought it: the latest one is open, the older ones are folded, and all of them can be downloaded. Coding works from the latest `plan.md`. For Review and Test, all versions are a reference: before each of their runs they are written to `data/uploads/<task id>/documents/` as `plan.latest.md`, `plan.v1.md` and so on, and the agent opens what it needs. Changes to these files are lost, because the database is the source.

**Edit** on the latest `plan.md` corrects the plan without another run. Saving adds a version and makes later results outdated. A finished task must be returned to an earlier step first.

## Settings

| Item | What it is |
| --- | --- |
| Skills | Guidelines you write for one step, as Markdown. An empty text sends nothing |
| Built-in skills | General practices for each step, on by default. Turn them off for a step in its settings |
| AI Agents | CLI, model, effort, command, extra arguments, permissions and token saving |
| Project | Two tabs. **General**: folder, agent of each step and of the assistant, and a prompt and rules for every step. **Knowledge**: business, architecture and coding style, each with the steps that receive it. |
| Step | The settings button of a column (Plan to Test): prompt, rules and skills of that step in the open project, and whether it uses the built-in skills. |
| Task | Can use another agent for one of its steps: choose it next to **Run** |

Each step also has fixed rules in `server/workflow.js`, e.g. Plan and Review do not change files. The rules of a column are added to them. When instructions disagree: your messages in the task > project rules > project prompt > built-in step rules > rules of the column > prompt of the column > project knowledge > skills of the step > built-in skills.

### Built-in skills

| File in `server/skills/` | Covers |
| --- | --- |
| `plan.md` | Understanding the request, comparing approaches, risks, small steps that can be checked |
| `coding.md` | Small steps, test first where it fits, finding the cause of a failure, handling review findings, checks before finishing |
| `review.md` | Comparing with the request first, then correctness, security and maintainability; severities and when to fail |
| `test.md` | Choosing cases by risk, tests worth keeping, failures, conclusions from evidence |

They fit any language or framework and are sent only to their own step. A change to a file reaches every project after a restart of the server. For one project, write your own skills instead; they win.

The texts were written for this board. Their ideas come from [superpowers](https://github.com/obra/superpowers) (MIT), [agent-skills](https://github.com/addyosmani/agent-skills) (MIT) and [Google Engineering Practices](https://github.com/google/eng-practices) (CC BY 3.0).

## Project knowledge

The **Knowledge** tab of the project settings holds what the agents should know: **Business**, **Architecture** and **Coding Style**. Write or paste each text, choose the steps that receive it, and press **Save**. An empty text sends nothing.

An agent can also study the project folder and propose these texts:

1. Press **Research** next to **Settings** in the header of the project. It has one tab per part: **Project** (business, architecture, coding style), **Plan**, **Coding**, **Review** and **Test** (rules: what the step must always or never do; skills: guides for work that comes back often). The agent takes the role that fits each part, e.g. business analyst for Business and test engineer for Test.
2. In a tab, choose what you need and the agent, write in the prompt what to focus on or what the code does not show (**Built-in prompt** shows the fixed part for what you chose), then press **Research**. The prompt starts with a default text: read the `.md` files in the root of the project first, follow the workflow they describe, and check them against the code. The documents are written in the language of the prompt, so change it for another language. Each part is researched on its own. Start with the project, because the steps build on it. You can close the dialog meanwhile.
3. Correct each result, answer what it lists under "Needs confirmation", and choose the steps that receive it. Delete the results you do not want with the trash button, or all of the tab with **Clean Plan results**. Press **Apply** on each result you want: it moves to **Knowledge** in the project settings, where you can change it later. Applied skills are listed there as **Skill guides**; clear the text of one to delete it.

- Steps receive only applied documents. A new result does not change the version in use until you apply it.
- Researching again updates the current versions, unapplied results included, so your corrections are passed on. For one part, the agent also receives the business, architecture and coding style that exist already.
- A project has one research at a time.
- Applied step rules become the **Rules** in the settings of that column, and replace what was there. The agent receives the rules you already wrote and is asked to keep what is still right.
- Documents belong to one project, are stored in the board and are deleted with the project. The project folder does not change.
- A Claude agent gets only tools that read, whatever its permission setting, and cannot read `.env` files, keys, credentials and `secrets/`. For Antigravity both are only instructions.
- A run ends when the server stops. Start it again; results that were already written are kept.

## Assistant

**Assistant**, next to **Research** in the header of the project and also in an open task, opens the assistant of the project. It reads the board for you, proposes changes, and coordinates the agents of the steps.

- **Ask** about tasks, documents, chats, knowledge and settings, also of other projects: "Which tasks failed the review?", "Summarize the plan of the login task". While a task is open, "this task" is that task. Tasks in an answer are links.
- **Change** the board: the assistant shows a proposal with the values before and after. Select what you want and press **Apply**. It can create, change, move and delete tasks, edit `plan.md`, and change the texts of a project, a step or its knowledge.
- **Get work done**: it proposes one run at a time, e.g. "Move Login to Review and run it", with the agent and its instructions. The agent starts when you press **Run**. When it ends, the result comes back to the same chat: the assistant sums it up, passes on a question of the agent, and proposes the next step.
- Nothing changes and no agent runs before you press the button. A proposal is refused when the task or value has changed since.
- It does not see the source code. It answers from the documents of the steps, or proposes to ask the agent of a step.
- After every run you approved, the assistant answers once by itself, which costs some tokens. It does not when you stopped the run.
- Choose its agent (Claude or Antigravity) in **Settings** of the project, or with its own settings button, which also has its prompt, rules and skills. These three apply from the next new chat.
- It only gets the tools of the board, whatever the permissions and extra arguments of its agent say: it cannot read or write files or run commands. Antigravity still has its own web search, which it is only told not to use, and loads the MCP servers you set up in it.
- Chats are kept in the database until you delete them with the trash button in the list on the left. Stop the assistant first when it is answering there. An agent started from the chat goes on, and its result is on the board. The CLI may keep its own history of the session.
- What it reads is sent to the provider of its agent, as in every step. It never sees the command and arguments of the AI agents.

### API for other tools

A script or another AI on this computer can use everything the assistant can do:

- `GET /api/assistant/actions` lists the 8 queries and 9 changes, each with its description and fields.
- `POST /api/assistant/actions` calls one: `{ "action": "find_tasks", "project_id": 1, "input": { "query": "login" } }`. `project_id` takes the place of the open project. It can be left out when the action needs none or names a task.

A query answers at once. A change is only proposed: it appears as a new chat named `API: …` in the **Assistant** panel of the project, where you apply or dismiss it. The answer has a `chat_id`; `GET /api/assistant/chats/:id` shows what you decided. After a run you approved there, the assistant answers in that chat, as usual.

Like the rest of the API it has no login, so do not open the port to a network you do not trust.

## Permissions

Agents run without a terminal, so the CLI cannot ask you for permission, and a reply in the board does not grant one. **Auto-approve permissions** on an agent is on by default for new agents:

- **Off**: the CLI's own settings decide. Coding and Test may be refused when they edit files or run commands; the conversation says what was refused.
- **On**: every step using that agent works without any permission check. To limit it, turn it off, or create two agents and use the approved one only for the steps that need it.
- **On, but your organization forbids skipping the checks**: Claude may still edit files in the project, except those the policy protects. Commands may be refused; allow the ones a step needs in the extra arguments, e.g. `--allowedTools "Bash(npm test *)"`.

"Do not change files" for Plan and Review is an instruction, not a lock.

## Good to know

- Tasks of one project share its folder. Two agents running at once may change the same files, so the board asks first. Review may also see uncommitted changes of other tasks.
- The server listens on `127.0.0.1` and has no login. Do not expose it to a network.
- Antigravity receives the prompt on the command line, which limits its length. Use a Claude agent for very long tasks.

## Data

Everything is in `data/`: `kanban.db` (SQLite), `uploads/` and `assistant/` (the folders the assistant runs in). To move to another machine, stop the server and copy the folder.

## Saving tokens

- **Save tokens** on a Claude agent is on by default. The CLI then starts without the MCP servers and skills installed on your computer. On a computer with many of them, one start went from about 32,000 to 18,400 tokens. Turn it off for an agent that needs them, e.g. to read Figma, or add only the server you need with `--mcp-config` in the extra arguments.
- Plugin hooks still run and may add text, because a hook can also be a protection. Turn off plugins you do not need in the CLI itself.
- Put a skill in the step that needs it. Knowledge is sent once for every step you choose. Both forms show a rough token count.
- Apply only the knowledge documents that the steps really need, and choose a smaller model or effort for the simple steps.

## Structure

```
server/index.js      REST API, WebSocket, start and stop
server/db.js         SQLite schema and first data
server/settings.js   AI agents and projects
server/knowledge.js  Project knowledge: runs the agent that studies a project, stores drafts and applied documents
server/tasks.js      Tasks: runs steps, stores their documents; emits "finished" after each run
server/workflow.js   Pure rules: allowed actions, step rules, prompts, how a run ended
server/skills/       Built-in skills, one Markdown file per step
server/assistant.js  The assistant: chats, its runs, proposals and the results of the runs you approved
server/assistant-cli.js    Its built-in rules, and how each CLI is limited to the tools of the board
server/assistant-tools.js  The tools that read the board, served to the CLI as an MCP server
server/assistant-actions.js  The same queries and changes as a REST API for tools outside the app
server/proposals.js  The changes it may propose: checks, before and after, applying them
server/runner.js     Starts the CLIs and parses their output
server/agent-check.js  Finds the working CLIs and chooses the default agent
server/files.js      Folder picker, @ suggestions, uploads
public/              Plain HTML, CSS and JS modules (no build step)
  js/ui.js           Icons, DOM helpers, API calls, dialogs
  js/store.js        Data of the page, task states and actions
  js/board.js        Columns and cards
  js/task.js         Task dialog: chat, document versions, plan editor, message box
  js/projects.js     Project list and form with its knowledge, step settings, folder picker
  js/research.js     Research dialog of a project
  js/assistant.js    The assistant panel and its proposals
  js/settings.js     AI Agents editor
  js/agent-check.js  Dialog that checks the agent CLIs
test/                Tests, run with npm test
test-support/        Fake CLI and temporary folders for the tests
```

**Automatic mode later:** listen to the `finished` event in `server/tasks.js` and call `nextStep`, `returnStep` and `runStep`. They enforce the same rules as the buttons; `runCount` can limit the loop.
