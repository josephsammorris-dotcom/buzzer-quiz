#!/usr/bin/env node
/* Drives Meshy AI's API to generate/rig/animate 3D character models for the game's stage (host + audience).
 * Run by .github/workflows/meshy-generate.yml via workflow_dispatch (manual, not scheduled - these are
 * one-off art generation jobs, not a recurring top-up).
 *
 * Needs one secret (set as a GitHub repo secret, never committed): MESHY_API_KEY
 *
 * Usage: node scripts/meshy-generate.js <action> <name> [extra]
 *   preview  <name> <prompt...>   - kick off a cheap untextured Text-to-3D preview, poll to completion,
 *                                   download the thumbnail + glb for a quick look before spending credits
 *                                   on texture/rig/animation
 *   refine   <name>               - take an approved preview and generate the final textured mesh
 *   rig      <name>               - auto-rig the refined mesh (adds a skeleton so it can be animated)
 *   animate  <name> <animation>   - apply a stock animation to the rigged mesh (e.g. "idle", "walking")
 *
 * Task ids are persisted in meshy-output/tasks.json (committed to the repo by the workflow) so each stage
 * can be run as a separate workflow dispatch and still find the previous stage's task id.
 */
const fs = require('fs');
const path = require('path');

const MESHY_KEY = process.env.MESHY_API_KEY;
const BASE = 'https://api.meshy.ai/openapi';
const OUT_DIR = path.join(__dirname, '..', 'meshy-output');
const TASKS_FILE = path.join(OUT_DIR, 'tasks.json');

function loadTasks() {
  if (!fs.existsSync(TASKS_FILE)) return {};
  return JSON.parse(fs.readFileSync(TASKS_FILE, 'utf8'));
}
function saveTasks(tasks) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(TASKS_FILE, JSON.stringify(tasks, null, 2) + '\n');
}

async function meshyFetch(urlPath, options = {}) {
  const res = await fetch(`${BASE}${urlPath}`, {
    ...options,
    headers: { Authorization: `Bearer ${MESHY_KEY}`, 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  if (!res.ok) throw new Error(`Meshy ${options.method || 'GET'} ${urlPath} failed: ${res.status} ${JSON.stringify(body)}`);
  return body;
}

async function pollTask(taskId, label, basePath = '/v2/tasks') {
  const start = Date.now();
  while (Date.now() - start < 10 * 60 * 1000) { // 10 min ceiling - text-to-3d/rig/animate all finish well inside this
    const task = await meshyFetch(`${basePath}/${taskId}`);
    console.log(`${label}: ${task.status} (${task.progress ?? '?'}%)`);
    if (task.status === 'SUCCEEDED') return task;
    if (task.status === 'FAILED' || task.status === 'CANCELED') throw new Error(`${label} ${task.status}: ${task.task_error?.message || 'no error message'}`);
    await new Promise(r => setTimeout(r, 6000));
  }
  throw new Error(`${label} timed out waiting for Meshy`);
}

async function download(url, destPath) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download failed (${res.status}): ${url}`);
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, Buffer.from(await res.arrayBuffer()));
}

async function doPreview(name, rawPrompt) {
  // An optional leading "pose:t-pose " or "pose:a-pose " prefix picks the generated pose - worth setting
  // for anything headed for rigging later (characters), left out (natural pose) for background/static use.
  let prompt = rawPrompt, poseMode = '';
  const poseMatch = rawPrompt.match(/^pose:(t-pose|a-pose)\s+/i);
  if (poseMatch) { poseMode = poseMatch[1].toLowerCase(); prompt = rawPrompt.slice(poseMatch[0].length); }
  console.log(`[${name}] creating preview task${poseMode ? ` (${poseMode})` : ''}: "${prompt}"`);
  const created = await meshyFetch('/v2/text-to-3d', {
    method: 'POST',
    body: JSON.stringify({ mode: 'preview', prompt, ai_model: 'meshy-6-lite', should_remesh: true, ...(poseMode ? { pose_mode: poseMode } : {}) }),
  });
  const task = await pollTask(created.result, `[${name}] preview`);
  const glbUrl = task.model_urls?.glb || task.output?.model_urls?.glb;
  const thumbUrl = task.thumbnail_url || task.output?.thumbnail_url;
  if (!glbUrl || !thumbUrl) { console.log('unexpected task shape:', JSON.stringify(task, null, 2)); throw new Error('could not find glb/thumbnail URL in the completed task'); }
  const dir = path.join(OUT_DIR, name);
  await download(glbUrl, path.join(dir, 'preview.glb'));
  await download(thumbUrl, path.join(dir, 'preview.png'));
  const tasks = loadTasks();
  tasks[name] = { ...(tasks[name] || {}), prompt, previewTaskId: created.result };
  saveTasks(tasks);
  console.log(`[${name}] preview ready: meshy-output/${name}/preview.png (and .glb)`);
}

async function doRefine(name) {
  const tasks = loadTasks();
  const entry = tasks[name];
  if (!entry?.previewTaskId) throw new Error(`no preview task recorded for "${name}" - run "preview" first`);
  console.log(`[${name}] refining preview task ${entry.previewTaskId}`);
  const created = await meshyFetch('/v2/text-to-3d', {
    method: 'POST',
    body: JSON.stringify({ mode: 'refine', preview_task_id: entry.previewTaskId }),
  });
  const task = await pollTask(created.result, `[${name}] refine`);
  const glbUrl = task.model_urls?.glb || task.output?.model_urls?.glb;
  const thumbUrl = task.thumbnail_url || task.output?.thumbnail_url;
  if (!glbUrl || !thumbUrl) { console.log('unexpected task shape:', JSON.stringify(task, null, 2)); throw new Error('could not find glb/thumbnail URL in the completed task'); }
  const dir = path.join(OUT_DIR, name);
  await download(glbUrl, path.join(dir, 'refined.glb'));
  await download(thumbUrl, path.join(dir, 'refined.png'));
  entry.refineTaskId = created.result;
  tasks[name] = entry;
  saveTasks(tasks);
  console.log(`[${name}] refined model ready: meshy-output/${name}/refined.png (and .glb)`);
}

async function doRig(name) {
  const tasks = loadTasks();
  const entry = tasks[name];
  const sourceTaskId = entry?.refineTaskId || entry?.previewTaskId;
  if (!sourceTaskId) throw new Error(`no refined/preview task recorded for "${name}"`);
  console.log(`[${name}] rigging from task ${sourceTaskId}`);
  const created = await meshyFetch('/v1/rigging', {
    method: 'POST',
    body: JSON.stringify({ input_task_id: sourceTaskId, animation_type: 'biped', height_meters: 1.7 }),
  });
  const task = await pollTask(created.result, `[${name}] rig`, '/v1/rigging');
  const glbUrl = task.result?.rigged_character_glb_url;
  if (!glbUrl) { console.log('unexpected task shape:', JSON.stringify(task, null, 2)); throw new Error('could not find rigged glb URL in the completed task'); }
  const dir = path.join(OUT_DIR, name);
  await download(glbUrl, path.join(dir, 'rigged.glb'));
  entry.rigTaskId = created.result;
  tasks[name] = entry;
  saveTasks(tasks);
  console.log(`[${name}] rigged model ready: meshy-output/${name}/rigged.glb`);
}

// Looks up a preset animation's action_id by name/keyword via Meshy's free animation library search,
// rather than requiring the caller to already know the numeric id.
async function findActionId(search) {
  if (/^\d+$/.test(search)) return Number(search);
  const results = await meshyFetch(`/v1/animations/library?search=${encodeURIComponent(search)}`);
  const list = Array.isArray(results) ? results : results.items || results.result || [];
  if (!list.length) throw new Error(`no animation found in Meshy's library matching "${search}"`);
  console.log(`[animation search "${search}"] using "${list[0].name}" (action_id ${list[0].action_id}) of ${list.length} match(es)`);
  return list[0].action_id;
}

// Free (no-credit) lookup so the library can be browsed before spending credits on "animate".
async function doList(search) {
  const results = await meshyFetch(`/v1/animations/library?search=${encodeURIComponent(search)}`);
  const list = Array.isArray(results) ? results : results.items || results.result || [];
  console.log(`${list.length} match(es) for "${search}":`);
  for (const a of list.slice(0, 15)) console.log(`  action_id ${a.action_id}: "${a.name}" (${a.category}/${a.sub_category}, ${a.rig_type})`);
}

// animationSearch may be a bare search term/action_id, or "<search>:<label>" to control the saved
// file/task-registry name independently of the search text (e.g. "wave hello:Big_Wave_Hello" so the
// output lands at animations/Big_Wave_Hello.glb, matching a specific in-game action name directly).
async function doAnimate(name, animationSearch) {
  const tasks = loadTasks();
  const entry = tasks[name];
  if (!entry?.rigTaskId) throw new Error(`no rig task recorded for "${name}" - run "rig" first`);
  const sepIdx = animationSearch.lastIndexOf(':');
  const search = sepIdx === -1 ? animationSearch : animationSearch.slice(0, sepIdx);
  const label = sepIdx === -1 ? animationSearch : animationSearch.slice(sepIdx + 1);
  const actionId = await findActionId(search);
  console.log(`[${name}] applying action_id ${actionId} ("${search}") to rig task ${entry.rigTaskId}, saving as "${label}"`);
  const created = await meshyFetch('/v1/animations', {
    method: 'POST',
    body: JSON.stringify({ rig_task_id: entry.rigTaskId, action_id: actionId }),
  });
  const task = await pollTask(created.result, `[${name}] animate:${search}`, '/v1/animations');
  const glbUrl = task.result?.animation_glb_url;
  if (!glbUrl) { console.log('unexpected task shape:', JSON.stringify(task, null, 2)); throw new Error('could not find animation glb URL in the completed task'); }
  const dir = path.join(OUT_DIR, name, 'animations');
  const safeName = label.replace(/[^a-z0-9_-]+/gi, '-');
  await download(glbUrl, path.join(dir, `${safeName}.glb`));
  entry.animationTaskIds = { ...(entry.animationTaskIds || {}), [safeName]: created.result };
  tasks[name] = entry;
  saveTasks(tasks);
  console.log(`[${name}] animation ready: meshy-output/${name}/animations/${safeName}.glb`);
}

async function main() {
  if (!MESHY_KEY) throw new Error('MESHY_API_KEY is not set');
  const [, , action, name, ...rest] = process.argv;
  if (!action || !name) throw new Error('usage: node scripts/meshy-generate.js <preview|refine|rig|animate|list> <name|search term> [prompt|animation]');
  if (action === 'preview') return doPreview(name, rest.join(' '));
  if (action === 'refine') return doRefine(name);
  if (action === 'rig') return doRig(name);
  if (action === 'animate') return doAnimate(name, rest[0]);
  if (action === 'list') return doList([name, ...rest].join(' '));
  throw new Error(`unknown action "${action}"`);
}

main().catch(e => { console.error(e.message); process.exit(1); });
