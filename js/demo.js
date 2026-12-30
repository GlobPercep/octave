// A short dinner conversation in every language, so the app can be seen working before it has a key.
export const DEMO = [
  { from: 'en', text: {
    en: 'Thanks for coming tonight. What would everyone like to eat?',
    zh: '谢谢大家今晚过来。大家想吃点什么？',
    yue: '多謝大家今晚嚟。大家想食啲咩呀？',
    fr: 'Merci d’être venus ce soir. Qu’est-ce que vous aimeriez manger ?',
    es: 'Gracias por venir esta noche. ¿Qué les gustaría comer?',
    id: 'Terima kasih sudah datang malam ini. Semuanya mau makan apa?',
    ko: '오늘 저녁에 와 주셔서 감사해요. 다들 뭐 드시고 싶으세요?',
    ja: '今夜は来てくれてありがとうございます。皆さん、何が食べたいですか？',
    th: 'ขอบคุณทุกคนที่มาคืนนี้นะ อยากกินอะไรกันบ้าง' } },
  { from: 'yue', text: {
    en: 'How about the steamed fish? The seafood here is really fresh.',
    zh: '要不试试蒸鱼吧，这里的海鲜很新鲜。',
    yue: '不如試吓蒸魚啦，呢度啲海鮮好新鮮㗎。',
    fr: 'Et si on essayait le poisson vapeur ? Les fruits de mer sont très frais ici.',
    es: '¿Y si probamos el pescado al vapor? Aquí el marisco es muy fresco.',
    id: 'Bagaimana kalau coba ikan kukus? Makanan laut di sini segar sekali.',
    ko: '생선찜 어때요? 여기 해산물이 정말 신선해요.',
    ja: '蒸し魚はどうですか？ここの海鮮はとても新鮮ですよ。',
    th: 'ลองปลานึ่งกันไหม อาหารทะเลที่นี่สดมาก' } },
  { from: 'es', text: {
    en: 'I love fish. Is it very spicy?',
    zh: '我很喜欢吃鱼。这个很辣吗？',
    yue: '我好鍾意食魚。呢個係咪好辣㗎？',
    fr: 'J’adore le poisson. C’est très épicé ?',
    es: 'Me encanta el pescado. ¿Es muy picante?',
    id: 'Saya suka sekali ikan. Pedas sekali, tidak?',
    ko: '저 생선 정말 좋아해요. 많이 매운가요?',
    ja: '魚は大好きです。とても辛いですか？',
    th: 'ฉันชอบกินปลามาก เผ็ดมากไหม' } },
  { from: 'zh', text: {
    en: 'It isn’t spicy. This dish is very mild, even children can eat it.',
    zh: '不辣，这道菜很清淡，小孩子也能吃。',
    yue: '唔辣㗎，呢碟餸好清淡，小朋友都食得。',
    fr: 'Ce n’est pas épicé. Ce plat est très doux, même les enfants peuvent en manger.',
    es: 'No pica. Este plato es muy suave, hasta los niños pueden comerlo.',
    id: 'Tidak pedas. Masakan ini ringan sekali, anak-anak pun bisa makan.',
    ko: '안 매워요. 이 요리는 아주 담백해서 아이들도 먹을 수 있어요.',
    ja: '辛くないですよ。この料理はとてもあっさりしていて、子どもでも食べられます。',
    th: 'ไม่เผ็ด จานนี้รสอ่อนมาก เด็กๆ ก็กินได้' } },
  { from: 'id', text: {
    en: 'Then I’ll order two portions of rice as well.',
    zh: '那我再点两份米饭。',
    yue: '噉我叫多兩碗白飯啦。',
    fr: 'Alors je commande aussi deux portions de riz.',
    es: 'Entonces pido también dos porciones de arroz.',
    id: 'Kalau begitu, saya pesan dua porsi nasi juga.',
    ko: '그럼 저는 밥도 두 그릇 시킬게요.',
    ja: 'それじゃあ、ご飯も二人前頼みますね。',
    th: 'งั้นฉันสั่งข้าวเพิ่มอีกสองที่' } },
  { from: 'th', slip: ['กุ้ง', 'กู้'], text: {
    en: 'And a plate of shrimp fried rice, please.',
    zh: '再来一盘虾仁炒饭。',
    yue: '仲要一碟蝦仁炒飯，唔該。',
    fr: 'Et une assiette de riz sauté aux crevettes, s’il vous plaît.',
    es: 'Y un plato de arroz frito con camarones, por favor.',
    id: 'Dan sepiring nasi goreng udang, ya.',
    ko: '그리고 새우볶음밥도 하나 주세요.',
    ja: 'それと、えびチャーハンを一つお願いします。',
    th: 'แล้วก็ขอข้าวผัดกุ้งจานนึง' } },
  { from: 'ko', text: {
    en: 'I’m allergic to shellfish. Will that be all right?',
    zh: '我对贝类过敏。没关系吗？',
    yue: '我對貝殼類海鮮敏感。會唔會有問題呀？',
    fr: 'Je suis allergique aux coquillages. Est-ce que ça ira ?',
    es: 'Soy alérgico a los mariscos de concha. ¿No habrá problema?',
    id: 'Saya alergi kerang. Tidak apa-apa?',
    ko: '저는 조개 알레르기가 있어요. 괜찮을까요?',
    ja: '私は貝アレルギーがあります。大丈夫でしょうか？',
    th: 'ฉันแพ้หอย จะเป็นอะไรไหม' } },
  { from: 'fr', text: {
    en: 'Good question. Let’s ask the waiter.',
    zh: '问得好。我们问问服务员吧。',
    yue: '問得好。我哋問吓侍應啦。',
    fr: 'Bonne question. Demandons au serveur.',
    es: 'Buena pregunta. Preguntémosle al camarero.',
    id: 'Pertanyaan bagus. Ayo kita tanya pelayannya.',
    ko: '좋은 질문이에요. 종업원에게 물어봐요.',
    ja: 'いい質問ですね。店員さんに聞いてみましょう。',
    th: 'ถามได้ดี ถามพนักงานกันเถอะ' } },
  { from: 'ja', text: {
    en: 'Excuse me, which dishes don’t have shellfish in them?',
    zh: '不好意思，哪些菜里面没有贝类？',
    yue: '唔好意思，邊啲餸係冇貝殼類㗎？',
    fr: 'Excusez-moi, quels plats ne contiennent pas de coquillages ?',
    es: 'Disculpe, ¿qué platos no llevan mariscos de concha?',
    id: 'Permisi, masakan mana yang tidak pakai kerang?',
    ko: '실례합니다, 조개가 안 들어간 요리는 어떤 건가요?',
    ja: 'すみません、貝が入っていない料理はどれですか？',
    th: 'ขอโทษนะ จานไหนไม่ใส่หอยบ้าง' } },
];

/** Plays the conversation through the same callbacks as the real recogniser. */
export class DemoTranscriber {
  constructor({ onInterim, onFinal, onFix, onEnd }) {
    Object.assign(this, { onInterim, onFinal, onFix, onEnd });
    this.i = 0;
    this.level = 0;
    this.bands = new Float32Array(9);
    this.timers = new Set();
  }
  start() { this.playing = true; this.#later(() => this.#say(), 700); }
  pause() { this.playing = false; this.speaking = false; this.timers.forEach(clearTimeout); this.timers.clear(); }
  close() { this.pause(); }
  #later(f, ms) { const id = setTimeout(() => { this.timers.delete(id); f(); }, ms); this.timers.add(id); }

  #say() {
    const line = DEMO[this.i];
    if (!line) { this.playing = false; return this.onEnd?.(); }
    // One word is misheard at first, to show how it is put right.
    const said = line.slip ? line.text[line.from].replace(...line.slip) : line.text[line.from];
    const words = Array.from(new Intl.Segmenter(line.from, { granularity: 'word' }).segment(said), (s) => s.segment);
    const id = `demo.${this.i}`;
    this.speaking = true;
    let n = 0;
    const step = () => {
      n = Math.min(words.length, n + 1);
      while (n < words.length && !/[\p{L}\p{N}]/u.test(words[n])) n++;
      if (n < words.length) { this.onInterim(id, words.slice(0, n).join(''), line.from); return this.#later(step, 150 + Math.random() * 90); }
      this.speaking = false;
      this.i++;
      this.onFinal(id, words.join(''), line.from, line.text);
      if (line.slip) this.#later(() => this.onFix?.(line.slip[1], line.slip[0]), 1500);
      this.#later(() => this.#say(), line.slip ? 3200 : 1900);
    };
    step();
  }

  sample() {
    const t = performance.now() / 1000;
    const goal = this.speaking ? 0.45 + 0.35 * Math.abs(Math.sin(t * 5.1)) * Math.abs(Math.sin(t * 1.7)) + 0.15 * Math.sin(t * 13) : 0;
    this.level += (goal - this.level) * 0.2;
    for (let b = 0; b < this.bands.length; b++) this.bands[b] = this.level * (0.4 + 0.6 * Math.abs(Math.sin(t * (2.3 + b * 0.7) + b)));
  }
}
