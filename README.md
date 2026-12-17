# PLIX Creative Studio

PLIX Creative Studio runs as a Cloudflare Worker or a local Node.js web app.

During testing, PLIX makes **2 posters per run** (one standard and one product-only detailed). Each generation uses OpenAI credits. `TEST_POSTER_LIMIT` in `worker/api.js` sets the cap.

Upload one trending video. The app automatically reads the visuals and spoken message, identifies the main product and visible person, selects reference frames, writes tagline options, and generates the two test posters. No product or tagline entry is required.

Optionally add creative instructions and attach up to five images before uploading the video. The AI identifies how to use each attachment, such as theme, layout, product detail or a standalone logo. Mention a filename in the notes to clarify which image to use. The video still supplies the model and product set. JPG, PNG and WebP files up to 15 MB each are resized before submission, with transparency preserved. Use a transparent PNG for a logo. An explicitly quoted tagline goes into the brief for both posters. Otherwise, AI writes five headline options.

You can add or remove individual images and edit the notes after a batch. Click **Create 2 test posters** and confirm replacement to analyze the updated brief and start a new paid batch using the existing video transcript.

When analysis detects multiple distinct people, generation pauses at **Who should be in the standard poster?**. Choose a person and click **Lock selected person & create posters**. Their cropped face is the identity reference for the standard poster and its retries. Changing the person after a batch requires confirmation. If the selected person cannot be matched in the video, the app stops. Single-person videos continue automatically. The lock resets on a new upload, and final facial likeness is model-dependent.

## Run locally

Requires Node.js 22 or newer. Run `npm ci` to install the dependencies for hosted mode and its tests.

1. If `joyun_static/.env` does not exist, copy `joyun_static/.env.example` to it.
2. Set `OPENAI_API_KEY` in `joyun_static/.env`. PLIX and Joyun share this file. Terminal variables and settings in an optional root `.env` can override PLIX's configuration.
3. Run `npm run dev` and open `http://127.0.0.1:3000` for the studio home. PLIX is also available directly at `/plix`.
4. Run `npm start` in `joyun_static` to enable the Joyun card. It opens `http://127.0.0.1:4173/` by default. Set `JOYUN_STUDIO_URL` on the landing server to link to a different Joyun deployment.

The header links to the separate Joyun studio at `http://127.0.0.1:4173/` when that studio is running locally.

Without a key, video upload, frame selection and the creative brief still work. Generation stays disabled until configuration is present. Restart the local server after changing `.env`, then click **Check**.

For local poster animation, connect the LemonPeel MCP server in the Codex CLI, install FFmpeg on PATH, then set `LEMONPEEL_CANVAS_ID` in `joyun_static/.env` to share the workflow across both studios. Each finished poster is uploaded to that canvas for a five-second Hailuo 3 estimate. Approve the quoted credits on the poster card. LemonPeel renders at 768p, and PLIX exports a silent 480p MP4 with a looping preview.

## Workflow

- Upload a browser-decodable MP4, MOV or WebM, up to 200 MB and 3 minutes. MP4/H.264 is the most portable choice.
- Upload starts the pipeline automatically once a server API key is configured. The browser samples ten frames and extracts audio as mono 16 kHz WAV. For browser audio decoding failures, supported videos up to 24 MB can be submitted directly for transcription; otherwise the app uses visual analysis and displays an audio-unavailable note.
- OpenAI analyzes chronological frames and the transcript, selects references and padded crops of the person and complete product set, reads packaging, summarizes the story, and writes five short headlines. If a suitable person/product pair is not visible, analysis stops with an explanation.
- Two image generations start automatically. The standard poster features the selected person and product. The product-only poster uses the detected packaging and official PLIX product listings to choose its own composition, palette, and factual callouts. When the lookup is unavailable, the design uses cues from the uploaded packaging. Failed variations can be retried without replacing successful posters.
- Optional adjustments let you override detected details, reference frames, format, quality, or add a packshot. None are required for the first batch.
- Review and download 1080×1080 or 1080×1350 PNGs. Canvas resizes the poster and places the detected standalone logo in the reserved corner. If no attachment is classified as a logo, it uses the original transparent PLIX asset from `assets/plix-logo.png`. The image model leaves standalone logo artwork to the app. No white fade, header or text overlay is added. Check model-rendered headlines before publishing.

## Hosting and configuration

### Render

Import this repository from the Render dashboard using **New → Blueprint**. The root
`render.yaml` deploys one web service from `main`. It serves the studio home at `/`,
PLIX at `/plix`, and Joyun at `/joyun/`. Render's health check is at `/health`.

Create a **Web application** OAuth client in Google Auth Platform. Add the exact
authorized redirect URI `https://YOUR-RENDER-HOST/auth/callback` using the service's
actual public hostname. For a custom domain, also set `PUBLIC_ORIGIN` in Render to
its HTTPS origin. While the Google app is in testing, add the same users as Google
OAuth test users.

Enter these values in Render's environment settings.

- `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from the Google OAuth client.
- `ALLOWED_EMAILS` as a comma-separated list of individual Gmail or Google Workspace addresses.
- `OPENAI_API_KEY` for the deployed studios. Set `GROQ_API_KEY` there too if you use Joyun chat.

Use a single Render instance. Sessions are stored in memory and expire after eight
hours or on restart. Signing in or out clears the browser's saved studio data on
that hostname. Removing an address and applying the updated environment settings
revokes its access. The allowlist controls membership. Per-user spending quotas
are optional future work.

Render's filesystem is ephemeral. Download completed images and animations in the
browser to keep them.

To enable hosted animation, add `LEMONPEEL_API_KEY` as a Render environment secret
and enable Model API in its LemonPeel organization. The key's default workspace
must allow the Hailuo image-to-video model. The app defaults to model ID `1073`.
Set `LEMONPEEL_MODEL_ID` if your workspace lists the same model under another ID.
The model must accept one image and offer five seconds at 768p. The Node runtime
uses FFmpeg to export the result. Each signed-in user approves the credit quote,
and LemonPeel retrieves the input through a short-lived poster link. Job status
and downloads are available to the initiating account until the service restarts.

### Cloudflare Worker

`npm run build` produces a self-contained Cloudflare Worker ES module at `dist/server/index.js` plus `.openai/hosting.json`. The source separates API, browser code and styles; the build embeds the frontend into the Worker. Keep the hosted Site private: its platform access policy protects the paid generation endpoint. A public deployment would require application authentication and spending controls first.

Set `OPENAI_API_KEY` as a **server environment secret** in Site configuration. Optional `OPENAI_IMAGE_MODEL` defaults to `gpt-image-2`. The implementation uses the documented JSON Images Edit API with data URL references, PNG output, standard/high quality and 1024×1024 or 1024×1280 generation sizes. Model overrides must support those sizes and the same API fields. [Official API documentation](https://developers.openai.com/api/reference/resources/images/methods/edit).

Analysis uses `OPENAI_ANALYSIS_MODEL` (default `gpt-5.4-mini`) with Responses API image inputs and a strict JSON schema. Speech uses `OPENAI_TRANSCRIBE_MODEL` (default `gpt-transcribe`). These are optional server environment settings. [Vision documentation](https://developers.openai.com/api/docs/guides/images-vision), [speech transcription](https://developers.openai.com/api/docs/guides/speech-to-text).

The connection check verifies key configuration presence, not billing or model access. Uploading starts paid analysis, audio transcription when available, web product research, and two image calls. Retries are additional calls. No credentials are sent to browser code. Provider errors are sanitized.

## Data and limitations

The video is processed in browser memory. Sampled frames and extracted audio are sent through the server to OpenAI for automatic analysis. A supported small video may be sent for transcription if browser audio decoding fails. Creative attachments are sent for analysis. They are used alongside the selected video references and optional packshot for generation. The latest session is saved in the current browser and can be restored after a refresh. Multiple downloads may require the browser's permission to download several files.

Reference-based image editing aims to preserve likeness and packaging; it does **not** guarantee an identical face, exact packaging, or label text. Review results before publishing. For campaigns requiring pixel-identical subjects and labels, a later compositing pipeline should preserve the original subject/product cutouts rather than regenerate those pixels.

AI writes five distinct taglines using details from the video's hook, narration, captions or product demo. If audio is unavailable, it uses visible actions and packaging details. Use the creative brief to steer the angle, tone or language. Generated copy avoids efficacy promises and clinical claims. Review copy before publishing. Product names can be misread when labels are blurry. The app places the standalone brand mark during export. Packaging labels are part of the generated image.

## Verification

`npm test` checks request validation, reference crops and roles, distinct composition instructions, removal of canvas text overlays, provider integration with mocked responses, missing keys, rate limits, timeouts, body limits and script parsing. `npm run build` and `npm run validate` check the deployable artifact.

With the local server running, `node scripts/check-video.mjs` processes a video in the ignored `test video/` folder using FFmpeg, calls the real application analysis and generation endpoints, and writes two PNGs plus a contact sheet to `outputs/qa-v2/`. This makes paid API calls. Use `--output=outputs/my-check --references-only` to inspect references first, then `--output=outputs/my-check --generate-only` to generate from the saved brief without repeating analysis. Test inputs, generated posters, audio and briefs are ignored by Git and excluded from Site publication. The test script needs FFmpeg and FFprobe available on PATH.
