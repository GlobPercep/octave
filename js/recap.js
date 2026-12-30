// A title and the few things worth remembering, once a conversation is over.
import { BY_ID, otherName } from './languages.js';
import { HARD, CAREFUL, readJson } from './gemini.js';

const MOST = 24_000; // characters of conversation

export function buildRecap(entries, lang) {
  const lines = entries.map((e) => `${BY_ID[e.lang]?.english || otherName(e.lang || 'und')}: ${e.text}`);
  while (lines.join('\n').length > MOST) lines.shift();
  return {
    systemInstruction: { parts: [{ text: `Below is the transcript of a conversation that has just ended, in several languages. Write for one of the people in it, in ${BY_ID[lang].write}.
- title: what it was about, in two to six words. No full stop.
- points: what they will want to look up later, at most five, each one short sentence. What was agreed, times, dates, prices, addresses, names, allergies or instructions, and what someone promised to do.
Every line starts with the language it was spoken in, not with who spoke. Never write "I", "we" or "you". Name the person if the transcript does; otherwise say it by language, such as "the Thai speaker". Never guess whose allergy, price or promise it was.
Use only what was said, with every number and name exactly as in the transcript. Leave out small talk. If there is nothing worth keeping, return no points.` }] },
    contents: [{ role: 'user', parts: [{ text: lines.join('\n') }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: { type: 'OBJECT', properties: { title: { type: 'STRING' }, points: { type: 'ARRAY', items: { type: 'STRING' } } }, required: ['title', 'points'], propertyOrdering: ['title', 'points'] },
      thinkingConfig: { thinkingLevel: 'LOW' },
      maxOutputTokens: 4000,
    },
  };
}

export async function recap(gemini, entries, lang, best) {
  return gemini.ask(best ? HARD : CAREFUL, buildRecap(entries, lang), (json) => {
    const { title, points } = readJson(json);
    if (typeof title !== 'string' || !title.trim() || !Array.isArray(points)) throw new Error('Unexpected answer');
    return { lang, title: title.trim(), points: points.map((p) => String(p).trim()).filter(Boolean).slice(0, 5) };
  }, { hedge: 9000, timeout: 25_000 });
}
