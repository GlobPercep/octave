# Languages for using Octave without internet

The app downloads these files when someone chooses languages under **Use it without internet**. Each is a gzip part of an open model, named after its own SHA-256; `js/packs.js` on the `main` branch says what belongs to what, and `tools/offline/build.py` there shows how they were made. They hold numbers and word lists, except for one: the WebAssembly file of ONNX Runtime Web, exactly as Microsoft publishes it.

| Part | From | Licence |
| --- | --- | --- |
| Engine | ONNX Runtime Web 1.31.1 by Microsoft | MIT |
| Hearing Putonghua, Cantonese, Japanese, Korean, English | SenseVoiceSmall by FunAudioLLM, Alibaba Group, https://huggingface.co/FunAudioLLM/SenseVoiceSmall | FunASR Model License 1.1 |
| Hearing English, French, Spanish | NVIDIA NeMo stt_multilingual_fastconformer_hybrid_large_pc_blend_eu | CC BY 4.0 |
| Hearing Thai | icefall-asr-gigaspeech2-th-zipformer by yfyeung | Apache 2.0 |
| Hearing Indonesian | sherpa-onnx-streaming-zipformer2-id by spacewave | MIT |
| Translating | Firefox Translations models by Mozilla, https://github.com/mozilla/translations | MPL 2.0 |
| Chinese characters | OpenCC 1.1.9, https://github.com/BYVoid/OpenCC | Apache 2.0 |

The models were converted to a smaller or more convenient form, not retrained.
