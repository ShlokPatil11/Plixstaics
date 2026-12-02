# Ad Multiplier Studio

A local web application that samples a product video in the browser, extracts reusable model/product/prop identity from selected frames, removes source-video captions and UI, and recomposes those elements into five square static-ad directions while preserving packaging, labels and brand cues.

## Run

PowerShell:

```powershell
$env:OPENAI_API_KEY = "your-new-key"
$env:OPENAI_ANALYSIS_MODEL = "gpt-5.6-sol"
npm start
```

Open `http://127.0.0.1:4173`.

To switch studios, also run `npm run dev` from `../Plixstaics` on its default port, `3000`. Use the header switch to go between Plix and Joyun in the same tab.

The API key is read only by the local Node server. It is never sent to the browser or saved in this repository. Real recomposition is intentionally locked when no key is configured; the app no longer falls back to displaying video screenshots as finished creatives.

If a key has ever been pasted into chat or another shared surface, revoke it in the OpenAI dashboard and use a newly created replacement here.

Image generation and editing default to `gpt-image-2`. You can override either model:

```powershell
$env:OPENAI_ANALYSIS_MODEL = "gpt-5.6-sol"
$env:OPENAI_IMAGE_MODEL = "gpt-image-2"
```

## Workflow

1. Drop an MP4/MOV/WebM.
2. The browser samples eight frames without uploading the full video.
3. The analysis model extracts product, packaging, talent, palette, claims, and five concepts.
4. The image edits endpoint treats video frames as an identity asset library, removes captions/subtitles/video UI, and rebuilds the same model and products in a new composition guided by the supplied style references.
5. Exact headline/price/CTA typography is composited by the browser and exported as a 1080×1080 PNG.

## Notes

- Image generation has per-image API cost. Five visuals are generated sequentially.
- Exact packaging preservation depends on source-frame clarity. Use a video with several sharp close-ups of the front label.
- Keep legal/claims review in the publishing workflow; the analyzer is instructed to use only visibly supported claims.
