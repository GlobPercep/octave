// The languages, in the order they appear as strings.
// hue: the string colour. ink: a darker cut of it that is readable as text on white.
export const LANGUAGES = [
  { id: 'en', name: 'English', english: 'English', badge: 'EN', tag: 'en', asr: 'en-US', voices: ['en-US', 'en-GB', 'en'],
    hue: '#ff4d66', ink: '#c5122f',
    write: 'natural English',
    mind: '她 and elle are "she", 他 and il are "he". Where the speaker\'s language does not tell (佢, dia, 그, เขา) and the conversation has not either, "they"' },
  { id: 'zh', name: '普通话', english: 'Chinese (Putonghua)', badge: '普', tag: 'zh-Hans', asr: 'cmn-Hans-CN', voices: ['zh-CN', 'cmn-Hans-CN', 'cmn-CN'],
    hue: '#ff8a2b', ink: '#ab4300',
    write: 'Mandarin Chinese (Putonghua) in Simplified characters' },
  { id: 'yue', name: '廣東話', english: 'Cantonese', badge: '粵', tag: 'zh-Hant-HK', asr: 'yue-Hant-HK', voices: ['zh-HK', 'yue-HK', 'yue-Hant-HK', 'yue'],
    hue: '#ffc21a', ink: '#855800',
    write: 'Cantonese the way it is spoken in Hong Kong, in Traditional characters with Cantonese wording (係, 唔, 嘅, 喺, 佢哋), never Standard Written Chinese' },
  { id: 'fr', name: 'Français', english: 'French', badge: 'FR', tag: 'fr', asr: 'fr-FR', voices: ['fr-FR', 'fr-CA', 'fr'],
    hue: '#2fc96f', ink: '#0a7538',
    write: 'French' },
  { id: 'es', name: 'Español', english: 'Spanish', badge: 'ES', tag: 'es', asr: 'es-ES', voices: ['es-ES', 'es-MX', 'es-US', 'es'],
    hue: '#12c2cc', ink: '#006d76',
    write: 'Spanish that is understood everywhere' },
  { id: 'id', name: 'Bahasa Indonesia', english: 'Indonesian', badge: 'ID', tag: 'id', asr: 'id-ID', voices: ['id-ID', 'in-ID', 'id'],
    hue: '#2f95ff', ink: '#0a5cbd',
    write: 'Indonesian (Bahasa Indonesia), as people say it in conversation' },
  { id: 'ko', name: '한국어', english: 'Korean', badge: '한', tag: 'ko', asr: 'ko-KR', voices: ['ko-KR', 'ko'],
    hue: '#7f7bff', ink: '#4a43d6',
    write: 'Korean, polite 해요 style unless the speaker is clearly formal or intimate' },
  { id: 'ja', name: '日本語', english: 'Japanese', badge: '日', tag: 'ja', asr: 'ja-JP', voices: ['ja-JP', 'ja'],
    hue: '#cf63f0', ink: '#8a1fb0',
    write: 'Japanese, polite です/ます style unless the speaker is clearly formal or intimate' },
  { id: 'th', name: 'ไทย', english: 'Thai', badge: 'ไท', tag: 'th', asr: 'th-TH', voices: ['th-TH', 'th'],
    hue: '#ff6cb4', ink: '#b8176c',
    write: 'Thai, as people say it in conversation, polite without adding ครับ or ค่ะ unless the speaker\'s own words are clearly polite' },
];

export const BY_ID = Object.fromEntries(LANGUAGES.map((l) => [l.id, l]));
export const ORDER = LANGUAGES.map((l) => l.id);
export const HINTS = LANGUAGES.map((l) => l.asr);

/** BCP-47 code from the recogniser -> one of our ids, the bare code for any other language, or null. */
export function fromCode(code) {
  if (!code || typeof code !== 'string') return null;
  const parts = code.replace(/_/g, '-').toLowerCase().split('-');
  const base = parts[0];
  if (!base || base === 'und') return null;
  if (base === 'yue') return 'yue';
  if (base === 'zh' || base === 'cmn') return parts.includes('hk') || parts.includes('mo') || parts.includes('yue') ? 'yue' : 'zh';
  if (base === 'in') return 'id';
  return base;
}

// Characters that written Cantonese uses all the time and written Mandarin almost never does.
const CANTONESE = /[嘅咗喺冇嘢啲佢哋咁嗰㗎喎囉嚟唔噉咩乜嘥攞睇冧畀俾]|係咪|點解|而家|邊度|幾多/g;

export const cantoneseMarks = (text) => (text.match(CANTONESE) || []).length;

const LATIN_WORDS = {
  en: 'the and you is are to of it that what this for have with do not we was can how my your i a in would like',
  fr: 'le la les des est et vous je que ne pas une un pour nous avec ce dans qui sur au bonjour merci oui être très c\'est j\'ai au aux ça son sa mon ma cette bonne bon',
  es: 'el la los las es y que de no una un por para con está usted yo muy pero cómo qué gracias hola sí en me lo al del se le su mi este esta buena bueno',
  id: 'yang dan di ini itu saya kamu anda tidak untuk dengan ada apa bisa sudah kita akan dari ke mau terima kasih juga belum mana yang pakai sekali kalau mau',
};
const WORD_SETS = Object.fromEntries(Object.entries(LATIN_WORDS).map(([k, v]) => [k, new Set(v.split(' '))]));

/** Best guess from the text alone, for when the recogniser does not say. */
export function guessLanguage(text) {
  if (!text) return null;
  if (/[\uac00-\ud7af\u1100-\u11ff]/.test(text)) return 'ko';
  if (/[\u3040-\u30ff]/.test(text)) return 'ja';
  if (/[\u0e00-\u0e7f]/.test(text)) return 'th';
  if (/[\u3400-\u9fff]/.test(text)) return cantoneseMarks(text) ? 'yue' : 'zh';
  const words = text.toLowerCase().normalize('NFC').match(/[\p{L}']+/gu) || [];
  if (!words.length) return null;
  let best = null, top = 0;
  for (const [id, set] of Object.entries(WORD_SETS)) {
    const hits = words.reduce((n, w) => n + (set.has(w) ? 1 : 0), 0);
    if (hits > top) { top = hits; best = id; }
  }
  if (/[¿¡ñ]/.test(text)) return 'es';
  if (/[çœ]|\b[ldjcn]'/i.test(text) && best !== 'en') return 'fr';
  return best;
}

/** Decide the language of a line. sure = the recogniser said so, rather than us guessing. */
export function detect(code, text) {
  const known = fromCode(code);
  if (known) {
    // The writing settles it when the label cannot be right: Thai letters are Thai whatever the label says.
    const written = /[\u0e00-\u0e7f\u3040-\u30ff\uac00-\ud7af]/.test(text || '') && guessLanguage(text);
    if (written && written !== known) return { lang: written, sure: true };
    // A Mandarin label on text full of Cantonese-only characters is Cantonese.
    if (known === 'zh') {
      if (cantoneseMarks(text || '') >= 2) return { lang: 'yue', sure: true };
    }
    return { lang: known, sure: true };
  }
  return { lang: guessLanguage(text), sure: false };
}

/** Name to show for a language we do not have a string for. */
export function otherName(code) {
  try { return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) || code; } catch { return code; }
}

const WIDE = /[\u0e00-\u0e7f\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/;
/** Join two pieces of speech: no space between Chinese, Japanese or Thai characters. */
export function joinText(a, b) {
  if (!a) return b || '';
  if (!b) return a;
  return WIDE.test(a.at(-1)) || WIDE.test(b[0]) ? a + b : `${a} ${b}`;
}
