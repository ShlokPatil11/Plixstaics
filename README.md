# PLIX Creative Studio

## Repository layout (`final` branch)

| Path | What it is | Run |
|---|---|---|
| `/` (this folder) | **PLIX Creative Studio**: Cloudflare Worker + browser app, port 3000 | `npm run dev` |
| [`joyun_static/`](joyun_static) | **Joyun Ad Multiplier Studio**: Node server + browser app, port 4173. Includes the *Static generator* tab (posters from typed details and product photos) | `cd joyun_static && npm start` |

The two studios link to each other from the header switch. Each keeps its own saved session in the browser.

**Test phase:** every generation costs OpenAI credits, so both studios currently make **2 posters per run** (1 standard/aesthetic + 1 product-only detailed). The caps are `TEST_POSTER_LIMIT` in `worker/api.js`, and `TEST_POSTER_COUNT` / `TEST_CONCEPT_IDS` in the Joyun app and server.

**Secrets:** copy `.env.example` to `.env` in each studio and add your own keys. `.env` is git-ignored; never commit a real key.

Upload one trending video. The app automatically reads the visuals and spoken message, identifies the main product and visible person, selects reference frames, writes five distinct taglines, chooses a packaging-inspired background, and generates five static ad posters. No product or tagline entry is required.

Optionally add creative instructions and attach up to five images before uploading the video. The AI identifies how to use each attachment, such as theme, layout, product detail or a standalone logo. Mention a filename in the notes to clarify which image to use. The video still supplies the model and product set. JPG, PNG and WebP files up to 15 MB each are resized before submission, with transparency preserved. Use a transparent PNG for a logo. An explicitly quoted tagline goes into the brief for all five posters. Otherwise, AI writes five headlines.

You can add or remove individual images and edit the notes after a batch. Click **Create 5 posters** and confirm replacement to analyze the updated brief and start a new paid batch using the existing video transcript.

When analysis detects multiple distinct people in the sampled video frames, poster generation pauses. Face thumbnails appear under **Who should be in the posters?**, with no default selection. Choose a person and click **Lock selected person & create posters**. Their cropped face is the first and sole identity reference for all five variations and retries; people in product or style references are ignored for casting. Changing the person after a batch requires confirmation before generating a new batch. If the selected person cannot be matched in the video, the app stops instead of substituting another person. Single-person videos continue automatically. The lock is limited to the current video and resets on a new upload. Detection and final facial likeness remain model-dependent; the choice is reference conditioning, not a biometric identity guarantee.

## Run locally

Requires Node.js 22 or newer. No dependencies to install.

1. Copy `.env.example` to `.env`.
2. Set `OPENAI_API_KEY` in `.env` using your editor. Do not commit the key.
3. Run `npm run dev` and open `http://127.0.0.1:3000`.

To switch studios, also run `npm start` from this repository's `joyun_static/` on its default port, `4173`. The header switch opens Joyun in the same tab, and Joyun links back to Plix on port `3000`.

Without a key, video upload, frame selection and the creative brief still work. Generation stays disabled until configuration is present. Restart the local server after changing `.env`, then click **Check**.

For local poster animation, connect the LemonPeel MCP server in the Codex CLI, install FFmpeg on PATH, then set `LEMONPEEL_CANVAS_ID` to the LemonPeel workflow ID in both studios' `.env` files. Each finished poster is uploaded to that canvas for a five-second Hailuo 3 estimate. Approve the quoted credits on the poster card. LemonPeel renders at 768p, and the studio exports a silent 480p MP4 with a looping preview.

## Workflow

- Upload a browser-decodable MP4, MOV or WebM, up to 200 MB and 3 minutes. MP4/H.264 is the most portable choice.
- Upload starts the pipeline automatically once a server API key is configured. The browser samples ten frames and extracts audio as mono 16 kHz WAV. For browser audio decoding failures, supported videos up to 24 MB can be submitted directly for transcription; otherwise the app uses visual analysis and displays an audio-unavailable note.
- OpenAI analyzes chronological frames and the transcript, selects references and padded crops of the person and complete product set, reads packaging, summarizes the story, and writes five short headlines. If a suitable person/product pair is not visible, analysis stops with an explanation.
- Five image generations start automatically, with two running concurrently. Each uses a distinct art direction: botanical editorial, color-block pop, dark studio, soft complementary colors and a product-led perspective. The image model re-shoots the person holding the products in new poses and designs the complete poster, including typography. Failed variations can be retried without replacing successful posters.
- Optional adjustments let you override detected details, reference frames, format, quality, or add a packshot. None are required for the first batch.
- Review and download 1080×1080 or 1080×1350 PNGs. Canvas resizes the poster and places the detected standalone logo in the reserved corner. If no attachment is classified as a logo, it uses the original transparent PLIX asset from `assets/plix-logo.png`. The image model leaves standalone logo artwork to the app. No white fade, header or text overlay is added. Check model-rendered headlines before publishing.

## Hosting and configuration

`npm run build` produces a self-contained Cloudflare Worker ES module at `dist/server/index.js` plus `.openai/hosting.json`. The source separates API, browser code and styles; the build embeds the frontend into the Worker. Keep the hosted Site private: its platform access policy protects the paid generation endpoint. A public deployment would require application authentication and spending controls first.

Set `OPENAI_API_KEY` as a **server environment secret** in Site configuration. Optional `OPENAI_IMAGE_MODEL` defaults to `gpt-image-2`. The implementation uses the documented JSON Images Edit API with data URL references, PNG output, standard/high quality and 1024×1024 or 1024×1280 generation sizes. Model overrides must support those sizes and the same API fields. [Official API documentation](https://developers.openai.com/api/reference/resources/images/methods/edit).

Analysis uses `OPENAI_ANALYSIS_MODEL` (default `gpt-5.4-mini`) with Responses API image inputs and a strict JSON schema. Speech uses `OPENAI_TRANSCRIBE_MODEL` (default `gpt-transcribe`). These are optional server environment settings. [Vision documentation](https://developers.openai.com/api/docs/guides/images-vision), [speech transcription](https://developers.openai.com/api/docs/guides/speech-to-text).

The connection check verifies key configuration presence, not billing or model access. Uploading starts paid analysis, audio transcription when available, and five image calls. Retries are additional calls. No credentials are sent to browser code. Provider errors are sanitized.

## Data and limitations

The video is processed in browser memory. Sampled frames and extracted audio are sent through the server to OpenAI for automatic analysis. A supported small video may be sent for transcription if browser audio decoding fails. Creative attachments are sent for analysis. They are used alongside the selected video references and optional packshot for generation. Generated images and the current campaign stay in browser memory; there is no database or campaign history. Download before refreshing or leaving. Multiple downloads may require the browser's permission to download several files.

Reference-based image editing aims to preserve likeness and packaging; it does **not** guarantee an identical face, exact packaging, or label text. Review results before publishing. For campaigns requiring pixel-identical subjects and labels, a later compositing pipeline should preserve the original subject/product cutouts rather than regenerate those pixels.

AI writes five distinct taglines using details from the video's hook, narration, captions or product demo. If audio is unavailable, it uses visible actions and packaging details. Use the creative brief to steer the angle, tone or language. Generated copy avoids efficacy promises and clinical claims. Review copy before publishing. Product names can be misread when labels are blurry. The app places the standalone brand mark during export. Packaging labels are part of the generated image.

## Verification

`npm test` checks request validation, reference crops and roles, distinct composition instructions, removal of canvas text overlays, provider integration with mocked responses, missing keys, rate limits, timeouts, body limits and script parsing. `npm run build` and `npm run validate` check the deployable artifact.

With the local server running, `node scripts/check-video.mjs` processes a video in the ignored `test video/` folder using FFmpeg, calls the real application analysis and generation endpoints, and writes five PNGs plus a contact sheet to `outputs/qa-v2/`. This makes paid API calls. Use `--output=outputs/my-check --references-only` to inspect references first, then `--output=outputs/my-check --generate-only` to generate from the saved brief without repeating analysis. Test inputs, generated posters, audio and briefs are ignored by Git and excluded from Site publication. The test script needs FFmpeg and FFprobe available on PATH.
