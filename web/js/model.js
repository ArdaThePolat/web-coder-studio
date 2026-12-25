// Talks to llama-server and streams what the model writes.
//
// Plain completions, not the chat endpoint, for two reasons found by trying (docs/benchmarks.md):
// the model always plans before it answers, also when told not to, so a reply that must be code has
// to be begun for it; and the server has handed back whole pages as "reasoning".

export const engine = { phase: 'starting', base: '', key: '' };

const headers = () => ({ 'Content-Type': 'application/json', ...(engine.key ? { Authorization: 'Bearer ' + engine.key } : {}) });
const clean = (s) => s.replace(/<\|(?:im_start|im_end|endoftext)\|>/g, '');

/** The start of a conversation in the model's own format, up to where it begins to answer. */
export const turn = (system, ...said) => [['system', system], ...said.map((s, i) => [i % 2 ? 'assistant' : 'user', s])].map(([who, s]) => `<|im_start|>${who}\n${clean(s)}<|im_end|>\n`).join('') + '<|im_start|>assistant\n';

/**
 * Continue a prompt. on({ raw, tokens, speed, seconds, reading }) is called as the text grows.
 * ban: words of one token each that must not be written. done(raw) may say that enough has been written. Resolves to the same object with finish:
 * 'stop' | 'length' | 'stopped' (by the person) | 'error' (and an error message).
 */
export async function complete({ prompt, stop = [], limit = -1, temperature = 0.7, grammar, ban = [], signal, on, done }) {
  const out = { raw: '', finish: '', tokens: 0, speed: 0, seconds: 0 }, began = performance.now(), enough = new AbortController();
  const body = { prompt, stop: ['<|im_end|>', ...stop], n_predict: limit, temperature, top_k: 40, top_p: 0.95, min_p: 0.05, repeat_penalty: 1.0, grammar, logit_bias: ban.map((word) => [word, false]), stream: true, cache_prompt: true, timings_per_token: true, return_progress: true };
  try {
    const res = await fetch(engine.base + '/completion', { method: 'POST', headers: headers(), body: JSON.stringify(body), signal: signal ? AbortSignal.any([signal, enough.signal]) : enough.signal });
    if (!res.ok) {
      const e = await res.json().catch(() => ({})), m = e.error?.message || `The model server answered ${res.status}.`;
      throw new Error(/context/i.test(m) ? 'This is too long for the model: the page, the data and the request together. Start a new page, or attach less data.' : m);
    }
    const reader = res.body.getReader(), dec = new TextDecoder();
    let rest = '';
    reading: for (;;) {
      const { value, done: over } = await reader.read();
      if (over) break;
      rest += dec.decode(value, { stream: true });
      const lines = rest.split('\n'); rest = lines.pop();
      let changed = false;
      for (const line of lines) {
        if (!line.startsWith('data: {')) continue;
        const d = JSON.parse(line.slice(6));
        if (d.error) throw new Error(d.error.message || 'The model server reported an error.');
        if (d.prompt_progress) { out.reading = d.prompt_progress.processed / d.prompt_progress.total; changed = true; }
        if (d.timings) { out.tokens = d.timings.predicted_n; out.speed = d.timings.predicted_per_second; }
        if (d.content) { out.raw += d.content; out.reading = undefined; changed = true; }
        if (d.stop) out.finish = d.stop_type === 'limit' ? 'length' : 'stop';
      }
      if (!changed) continue;
      out.seconds = (performance.now() - began) / 1000;
      on?.(out);
      if (!out.finish && done?.(out.raw)) { out.finish = 'stop'; enough.abort(); break reading; }
    }
    if (!out.finish) throw new Error('The model server closed the connection before the reply was finished.');
  } catch (e) {
    if (e.name === 'AbortError') out.finish ||= 'stopped';
    else { out.error = e instanceof TypeError && !out.raw && out.reading === undefined ? 'The model server cannot be reached.' : e.message; out.finish = 'error'; }
  }
  out.seconds = (performance.now() - began) / 1000;
  return out;
}

/** In a plain browser there is no app to say how the server is doing: ask it. */
export async function health() {
  try { const r = await fetch(engine.base + '/health'); return r.ok ? 'ready' : 'starting'; } catch { return 'offline'; }
}
