# Octave

Live conversation transcripts and translation for your phone and iPad. Octave hears which language is being spoken, writes it down, and translates it into every language you choose while people talk.

**Open and install: https://globpercep.github.io/octave/**

English · 普通话 · 廣東話 · Français · Español · Bahasa Indonesia · 한국어 · 日本語

## Put it on your phone or iPad

1. Open the address above. On iPhone and iPad use Safari; on Android use Chrome.
2. iPhone and iPad: tap Share, then **Add to Home Screen**. Android: tap **Install the app**.
3. Open Octave from its icon and tap **Start listening**. The first time, it asks for a free Google key and shows you where to get one. This is once per device.

**Watch a demo** works without a key.

## What it does

- **Transcript:** words appear as they are spoken, with translations underneath. Tap the speaker to hear a line.
- **Face to face:** splits the screen so that the person opposite reads their language the right way up.
- **Saved conversations:** kept on the device. Share one as text from the top right.
- **Text size** and drafts while someone is still talking are in Settings.

## Good to know

- It needs the internet to listen and translate.
- Speech and text go from your device straight to Google's Gemini API; there is no other server. On a free key, Google may use them to improve its products. On a paid key it does not.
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
| `js/translator.js` | Translation, rate limits and reserve models |
| `js/mic.js`, `js/pcm-worklet.js` | Microphone and conversion to 16 kHz |
| `js/languages.js` | The eight languages, their colours and how each should be written |
| `js/strings.js` | The moving strings |
| `js/app.js` | Everything on screen |

## Credits

Typefaces: Funnel Display and Funnel Sans, SIL Open Font License (`fonts/OFL.txt`).
