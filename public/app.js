// Starts the page: buttons, keyboard and live updates
import { S, reloadAll, currentProject } from './js/store.js';
import { $, api, paintIcons, isModalOpen, isConfirmOpen, answerConfirm, requestCloseModal } from './js/ui.js';
import { openAgents } from './js/settings.js';
import { openAgentCheck } from './js/agent-check.js';
import { renderBoard } from './js/board.js';
import { openProject, selectProject, loadTasks, isPickerOpen, closePicker } from './js/projects.js';
import { openResearch, onResearch, syncResearch } from './js/research.js';
import { closeTask, isTaskOpen, onEvent, syncTask } from './js/task.js';
import { closeAssistant, isAssistantFocused, onAssistant, syncAssistant } from './js/assistant.js';

paintIcons();
$('#btn-agents').onclick = openAgents;
$('#btn-add-project').onclick = () => openProject();
$('#btn-research').onclick = () => openResearch(currentProject());
$('#btn-project-settings').onclick = () => openProject(currentProject());
document.addEventListener('settings-changed', () => { renderBoard(); syncTask(); });

document.addEventListener('click', (e) => {
  const answer = e.target.closest('[data-confirm]');
  if (answer) return answerConfirm(answer.dataset.confirm === 'yes');
  const close = e.target.closest('[data-close]');
  if (close) close.dataset.close === 'modal' ? requestCloseModal() : closeTask();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (isConfirmOpen()) answerConfirm(false);
  else if (isPickerOpen()) closePicker(null);
  else if (isModalOpen()) requestCloseModal();
  else if (isAssistantFocused()) closeAssistant();
  else if (isTaskOpen()) { document.activeElement?.blur(); closeTask(); } // blur first so pending edits are saved
});

let connectedBefore = false;
function connect() {
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  ws.onopen = () => {
    if (connectedBefore && S.dev) return location.reload(); // nodemon restarted the server after a change
    // Catch up on what happened while disconnected
    if (connectedBefore && currentProject()) { loadTasks().catch(() => {}); syncTask(); }
    if (connectedBefore) { syncResearch(); syncAssistant(); }
    connectedBefore = true;
  };
  ws.onmessage = (e) => {
    const { type, payload } = JSON.parse(e.data);
    if (type === 'task' && payload.project_id === S.projectId) { S.tasks.set(payload.id, payload); renderBoard(); }
    if (type === 'task_deleted' && S.tasks.delete(payload.id)) renderBoard();
    if (type === 'knowledge') return onResearch(payload);
    if (type === 'assistant') return onAssistant(payload);
    onEvent(type, payload);
  };
  ws.onclose = () => setTimeout(connect, S.dev ? 300 : 1500);
}

const [meta] = await Promise.all([api('GET', '/api/meta'), reloadAll()]);
S.home = meta.home;
S.stepRules = meta.step_rules;
S.assistantRules = meta.assistant_rules;
S.builtInSkills = meta.built_in_skills;
S.researchPrompt = meta.research_prompt;
S.dev = meta.dev;
connect();
const saved = Number(localStorage.getItem('projectId'));
await selectProject((S.projects.find((p) => p.id === saved) || S.projects[0])?.id ?? null);
if (!S.agents.some((a) => a.is_preferred && a.works !== 0)) openAgentCheck(); // no default agent, or it failed its last test
