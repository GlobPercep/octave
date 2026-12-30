// Checks on what the models write that need no model: the right language, the same numbers, and corrections that stay small.
import { cantoneseMarks, guessLanguage } from './languages.js';

const HAN = /[\u3400-\u9fff]/g, KANA = /[\u3040-\u30ff]/g, HANGUL = /[\uac00-\ud7af]/g, THAI = /[\u0e00-\u0e7f]/g;
const count = (text, re) => (text.match(re) || []).length;
const SIMPLIFIED = /[们这说对时间吗还给么谢过来点后问务员类个开关车东买卖钱贵应该让认识话语请谁难两饭盘虾鱼药医发动现见长门马岁远进边师习写听觉样]/g;
const TRADITIONAL = /[們這說對時間嗎還給麼謝過來點後問務員類個開關車東買賣錢貴應該讓認識話語請誰難兩飯盤蝦魚藥醫發動現見長門馬歲遠進邊師習寫聽覺樣]/g;

/** Is this text plainly not in the language it should be in? Short lines and names get the benefit of the doubt. */
export function wrongLanguage(id, text) {
  const letters = count(text, /\p{L}/gu);
  if (letters < 4) return false;
  const [han, kana, hangul, thai] = [HAN, KANA, HANGUL, THAI].map((re) => count(text, re));
  if (id === 'ko') return hangul < letters * 0.3;
  if (id === 'th') return thai < letters * 0.3;
  if (id === 'ja') return hangul + thai > 0 || kana + han < letters * 0.3 || (!kana && han > 9);
  if (id === 'zh') return kana + hangul + thai > 1 || han < letters * 0.3 || cantoneseMarks(text) > 1 || count(text, TRADITIONAL) > 1;
  if (id === 'yue') return kana + hangul + thai > 1 || han < letters * 0.3 || count(text, SIMPLIFIED) > 1 || (han > 9 && !cantoneseMarks(text));
  if (han + kana + hangul + thai > letters * 0.3) return true;
  if (text.split(/\s+/).length < 8) return false;
  const guess = guessLanguage(text);
  return !!guess && guess !== id;
}

const TIMES = [[/^\s*(?:億|亿|억)/, 1e8], [/^\s*(?:ล้าน|juta\b|jt\b|millions?\b|mill[oó]n(?:es)?\b)/i, 1e6], [/^\s*แสน/, 1e5], [/^\s*(?:万|萬|만|หมื่น)/, 1e4], [/^\s*(?:千|천|พัน|mil\b|mille\b|ribu\b|rb\b|thousand\b|k\b)/i, 1e3], [/^\s*(?:百|백|ร้อย)/, 100]];

/** The values written with digits: 1,200 and 1.200 are the same, and 1.5万 is 15,000. Clock times are left out. */
export function numbersIn(text) {
  let rest = text.normalize('NFKC').replace(/\d{1,2}\s*[:：h]\s*\d{2}(?!\d)/g, ' ');
  const found = [];
  let carry = null;
  for (;;) {
    const m = /\d{1,3}(?: \d{3})+(?!\d)|\d+(?:[.,']\d+)*/.exec(rest); // NFKC has made every kind of space a plain one
    if (!m) break;
    const gap = rest.slice(0, m.index);
    const raw = m[0];
    let v = /^\d{1,3}([., '])\d{3}(?:\1\d{3})*$/.test(raw) ? Number(raw.replace(/\D/g, ''))
      : Number(raw.replace(/[.,'](?=.*[.,'])/g, '').replace(/[,']/, '.'));
    rest = rest.slice(m.index + raw.length);
    let unit = 1;
    for (const [re, by] of TIMES) { const u = re.exec(rest); if (u) { unit = by; v *= by; rest = rest.slice(u[0].length); break; } }
    // 3万5000 is one number.
    if (carry && !gap.trim() && v < carry.unit) { found[found.length - 1] += v; carry.unit = unit; } else { found.push(v); carry = { unit }; }
    if (unit === 1) carry = null;
  }
  return found.map((v) => Math.round(v * 1000) / 1000);
}

/** Numbers that turned into other numbers on the way. "Fifty" for 50 is fine. */
export function numberTrouble(source, target) {
  const digits = (t) => t.normalize('NFKC').replace(/\D/g, '');
  if (digits(source) === digits(target)) return '';
  const a = numbersIn(source), b = numbersIn(target);
  const lost = a.filter((v) => v >= 10 && !b.includes(v));
  const extra = b.filter((v) => v >= 10 && !a.includes(v));
  return lost.length && extra.length ? `${lost.join(', ')} became ${extra.join(', ')}` : '';
}

/** Put one misheard word right. Returns the new line, or null if this is not a small correction to words that are there. */
export function correct(text, misheard, meant) {
  misheard = (misheard || '').trim();
  meant = (meant || '').trim();
  if (!misheard || !meant || misheard === meant) return null;
  let at = text.indexOf(misheard);
  if (at < 0) at = text.toLowerCase().indexOf(misheard.toLowerCase());
  if (at < 0 || misheard.length > Math.max(8, text.length * 0.55) || meant.length > misheard.length * 3 + 12) return null;
  const line = text.slice(0, at) + meant + text.slice(at + misheard.length);
  return line === text ? null : line;
}
