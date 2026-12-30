# Octave

Live conversation transcripts and translation for your phone and iPad. Octave hears which language is being spoken, writes it down, and translates it into every language you choose while people talk.

**Open and install: https://globpercep.github.io/octave/**

English · 普通话 · 廣東話 · Français · Español · Bahasa Indonesia · 한국어 · 日本語 · ไทย

## Put it on your phone or iPad

1. Open the address above. On iPhone and iPad use Safari; on Android use Chrome.
2. iPhone and iPad: tap Share, then **Add to Home Screen**. Android: tap **Install the app**.
3. Open Octave from its icon and tap **Start listening**. The first time, it asks for a free Google key and shows you where to get one. This is once per device.

**Watch a demo** works without a key.

## What it does

- **Transcript:** words appear as they are spoken, with translations underneath. Tap a translation to show it full screen, tap the original words to fix them.
- **Reads everything twice:** a quick translation at once, then a second reader that corrects misheard words, wrong numbers and wrong meanings. A green tick means a line has been read twice. A line that may be misheard says so.
- **Face to face:** splits the screen so that the person opposite reads their language the right way up. The other side follows whoever speaks, and the speaker button reads each translation aloud.
- **Without internet:** tap **Use it without internet** (or Settings, Without internet), choose your languages and download them once, over Wi-Fi. From then on Octave listens and translates on the device alone whenever there is no connection, no key, or no allowance left, and goes over those lines again with Google when it can. Phrases in all nine languages work without downloading anything. In languages that are not downloaded, the sound is kept and translated later.
- **Names and words** (Settings): people, places and medicines to listen for, spelled your way.
- **Afterwards:** a short summary of what was agreed. Conversations are kept on the device; carry on with one later, or share it as text.
- **Updates itself** when you open it, never during a conversation. Settings shows the version.

## Good to know

- On the device alone, Octave makes more mistakes than online, most of all with names, noise and short phrases. Cantonese has no small translation model: it is translated by way of Mandarin, and translations into it come out as standard written Chinese.
- A pair of languages takes 200 to 300 MB to download, all nine 840 MB. It needs iOS or iPadOS 16.4 or later, or a recent Chrome. Listening takes several hundred MB of memory; if a device cannot manage that, Octave goes back to keeping the sound.
- Online, speech and text go from your device straight to Google's Gemini API; there is no other server. The languages to download come from the `offline` branch of this repository, and each file is checked against its SHA-256 before it is used. On a free key, Google may use them to improve its products. On a paid key it does not.
- Several Gemini models share the work, so one that is slow, busy or out of allowance does not hold things up. With a paid key, Gemini 4 Neon reads the hard lines and the finished conversation. It costs more than the others; switch it off in Settings.
- The key is stored only on your device. Never put one in this repository.
- Free keys have a daily allowance, and Google does not offer the API everywhere. Hong Kong and mainland China are reported not to be covered.
- Translation is automatic and can be wrong. Check anything that matters, such as medicine, money or contracts.
- Tell people when you are transcribing them. In some places the law requires it.

## Changing it

No build step: the files in this repository are the app.

    npm start        # http://localhost:8000
    npm test         # engine tests, then the whole app in a browser (needs Playwright)
    npm run stamp    # after any change, so that installed copies update

| File | What it is |
| --- | --- |
| `js/transcriber.js` | Live speech to text, reconnecting and renewing the connection |
| `js/translator.js` | What the models are asked, the quick translation and the second reader |
| `js/gemini.js` | Sharing the work between models, their limits, and asking another when one is slow |
| `js/checks.js` | Checks that need no model: right language, same numbers, small corrections only |
| `js/recap.js` | The summary |
| `js/clips.js` | Cutting speech into lines without a connection, and writing it down later |
| `js/engine.js`, `js/engine-worker.js` | Hearing and translating on the device |
| `js/offline.js`, `js/packs-plan.js`, `js/packs.js` | Downloading languages, which files each needs, and their checksums |
| `js/cantonese.js` | Cantonese words for the Mandarin model, and Simplified and Traditional characters |
| `js/ort/` | ONNX Runtime Web, unchanged |
| `tools/offline/` | How the files to download were made from the published models |
| `js/phrases.js` | The phrases |
| `js/mic.js`, `js/pcm-worklet.js` | Microphone and conversion to 16 kHz |
| `js/languages.js` | The nine languages, their colours and how each should be written |
| `js/strings.js` | The moving strings |
| `js/app.js` | Everything on screen |

## Credits

Typefaces: Funnel Display and Funnel Sans, SIL Open Font License (`fonts/OFL.txt`).

On the device: [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT) runs [SenseVoiceSmall](https://huggingface.co/FunAudioLLM/SenseVoiceSmall) by FunAudioLLM, Alibaba Group (FunASR Model License 1.1), [NVIDIA NeMo FastConformer](https://huggingface.co/nvidia/stt_multilingual_fastconformer_hybrid_large_pc_blend_eu) (CC BY 4.0), a [Thai Zipformer](https://huggingface.co/yfyeung/icefall-asr-gigaspeech2-th-zipformer-2024-06-20) by yfyeung (Apache 2.0), an [Indonesian Zipformer](https://huggingface.co/spacewave/sherpa-onnx-streaming-zipformer2-id) by spacewave (MIT) and [Firefox Translations](https://github.com/mozilla/translations) models by Mozilla (MPL 2.0). Chinese characters: [OpenCC](https://github.com/BYVoid/OpenCC) (Apache 2.0). They were converted, not retrained; see `tools/offline/`.
