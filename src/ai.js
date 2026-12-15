// "Upgrade my prompt": rewrites a rough idea into a detailed prompt (Anthropic API).
// Off unless ANTHROPIC_API_KEY is set. AI_FAKE=1 answers without the network, for tests.
const SYSTEM = {
  art: [
    'You turn a rough idea into one strong prompt for a top AI image model.',
    'Cover the subject, action, setting, camera and lens, lighting, color palette, mood, texture and composition.',
    'Keep every name, word, place and detail the user gave, and keep their style if they named one.',
    'Do not name real directors, photographers or artists.',
    'Answer with the prompt only: one paragraph under 900 characters, no quotes, no explanation.',
  ].join(' '),
  beat: [
    'You turn a rough idea into one strong description for an AI instrumental (beat) generator.',
    'Cover genre, tempo in BPM, drums and percussion, bass, melody instruments, mood, structure and mix feel.',
    'Keep everything the user gave. Do not name real artists or songs.',
    'Answer with the description only: under 900 characters, no quotes, no explanation.',
  ].join(' '),
};

const ready = () => process.env.AI_FAKE === '1' || !!process.env.ANTHROPIC_API_KEY;

async function upgrade(kind, idea) {
  const system = SYSTEM[kind] || SYSTEM.art;
  const text = String(idea || '').trim().slice(0, 2000);
  if (!text) throw new Error('Type an idea first.');
  if (process.env.AI_FAKE === '1') return text + ', detailed, rich color, cinematic lighting';
  if (!process.env.ANTHROPIC_API_KEY) throw new Error('Prompt upgrades are off (no ANTHROPIC_API_KEY).');
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    signal: AbortSignal.timeout(30000),
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({ model: process.env.AI_MODEL || 'claude-haiku-5-5', max_tokens: 500, system, messages: [{ role: 'user', content: text }] }),
  });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error('The prompt helper failed' + (j && j.error && j.error.message ? ': ' + j.error.message : '.'));
  const out = ((j && j.content) || []).map(c => c.text || '').join('').trim();
  if (!out) throw new Error('The prompt helper sent back nothing.');
  return out.replace(/^"|"$/g, '').slice(0, 1500);
}

module.exports = { ready, upgrade };
