#!/usr/bin/env node
/* Generates a fresh batch of quiz questions and inserts the ones that aren't near-duplicates of what's
 * already in Supabase. Run by .github/workflows/generate-questions.yml on a schedule.
 *
 * Needs three secrets (set as GitHub repo secrets, never committed):
 *   ANTHROPIC_API_KEY        — to generate the questions
 *   SUPABASE_URL              — e.g. https://xxxx.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY — service-role key (insert bypasses RLS; never expose this key to the game client)
 *
 * NOTE on "current affairs": this script asks the model for recent, well-known events, which is limited by
 * the model's own knowledge — it does not search the web. For genuinely up-to-the-week current-affairs
 * questions, point this at a news/sports API (an obvious next step, given the Fold Finder / Premier League
 * stats projects already pull from API-Football) and pass real headlines into the prompt as source material.
 */
const CATEGORIES = ['General Knowledge', 'Sport', 'Music', 'Film & TV', 'History', 'Geography', 'Science & Nature', 'Food & Drink', 'Showbiz & Celebrity', 'Art & Literature'];
const PER_CATEGORY = Number(process.env.QUESTIONS_PER_CATEGORY || 6);
const MIX_CURRENT = 0.3; // roughly this fraction of each batch asks for recent/current-affairs questions

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY;

function need(name, v) { if (!v) { console.error(`Missing ${name} — set it as a repo secret.`); process.exit(1); } }
need('SUPABASE_URL', SUPABASE_URL); need('SUPABASE_SERVICE_ROLE_KEY', SUPABASE_KEY); need('ANTHROPIC_API_KEY', ANTHROPIC_KEY);

const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function similar(a, b) {
  // cheap near-duplicate check: same normalised text, or one contains most of the other's words
  const na = norm(a), nb = norm(b);
  if (na === nb) return true;
  const wa = new Set(na.split(' ')), wb = new Set(nb.split(' '));
  const overlap = [...wa].filter(w => wb.has(w)).length;
  return overlap / Math.max(wa.size, wb.size, 1) > 0.8;
}

async function existingQuestions(category) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/questions?category=eq.${encodeURIComponent(category)}&select=question`, {
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY }
  });
  if (!res.ok) throw new Error(`Supabase read failed for ${category}: ${res.status}`);
  return (await res.json()).map(r => r.question);
}

async function generate(category, count, type) {
  const prompt = type === 'current'
    ? `Write ${count} multiple-choice quiz questions in the category "${category}", about genuinely recent, well-known events, releases or results (the kind a general audience would follow) rather than obscure trivia. Avoid anything likely to change or go stale within a few months.`
    : `Write ${count} multiple-choice quiz questions in the category "${category}", general-knowledge level, evergreen facts (not time-sensitive). Mix easy and medium difficulty.`;
  const sys = 'You write quiz questions for a party trivia game. Reply with ONLY a JSON array, no prose, no markdown fences. Each item: {"question": string, "answers": [string,string,string,string], "correctIndex": 0-3, "difficulty": 1-3, "imageQuery": string|null}. Exactly one correct answer per question, four plausible, non-overlapping answers, concise question text. "imageQuery" is the title of the Wikipedia article for the single clearest visual subject of the question (a person, place, film, animal, landmark, flag, etc.) - e.g. "Harrison Ford", "Eiffel Tower", "Bengal tiger" - exactly as it would appear as a Wikipedia page title, so a screenshot/photo of that subject makes sense next to the question. Use null when the question has no single clear visual subject (e.g. "which decade did X happen").';
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': ANTHROPIC_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: 'claude-sonnet-5', max_tokens: 2000, system: sys, messages: [{ role: 'user', content: prompt }] })
  });
  if (!res.ok) throw new Error(`Anthropic API failed for ${category}/${type}: ${res.status} ${await res.text()}`);
  const data = await res.json();
  const text = (data.content || []).map(b => b.text || '').join('');
  let items; try { items = JSON.parse(text.trim().replace(/^```json\s*|```$/g, '')); } catch (e) { console.error('Could not parse model output for', category, type, '\n', text); return []; }
  return (Array.isArray(items) ? items : []).map(q => ({
    category, question: String(q.question || '').trim(),
    answers: Array.isArray(q.answers) && q.answers.length === 4 ? q.answers.map(String) : null,
    correct_index: Number.isInteger(q.correctIndex) ? q.correctIndex : null,
    difficulty: [1, 2, 3].includes(q.difficulty) ? q.difficulty : 2,
    image_query: q.imageQuery ? String(q.imageQuery).trim() : null,
    type
  })).filter(q => q.question && q.answers && q.correct_index !== null);
}

async function insert(rows) {
  if (!rows.length) return;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/questions`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY, 'content-type': 'application/json', prefer: 'return=minimal,resolution=ignore-duplicates' },
    body: JSON.stringify(rows)
  });
  if (!res.ok) throw new Error(`Supabase insert failed: ${res.status} ${await res.text()}`);
}

async function main() {
  let totalInserted = 0;
  for (const category of CATEGORIES) {
    const existing = await existingQuestions(category);
    const currentCount = Math.round(PER_CATEGORY * MIX_CURRENT);
    const historicalCount = PER_CATEGORY - currentCount;
    const candidates = [
      ...(historicalCount ? await generate(category, historicalCount, 'historical') : []),
      ...(currentCount ? await generate(category, currentCount, 'current') : [])
    ];
    const fresh = candidates.filter(c => !existing.some(e => similar(e, c.question)));
    await insert(fresh);
    console.log(`${category}: generated ${candidates.length}, inserted ${fresh.length} (skipped ${candidates.length - fresh.length} near-duplicates)`);
    totalInserted += fresh.length;
  }
  console.log(`Done — ${totalInserted} new questions added.`);
}

main().catch(e => { console.error(e); process.exit(1); });
