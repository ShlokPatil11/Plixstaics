# PLIX Creative Studio

Upload a trending video, choose clear references of the model and product, and generate five simple static ad posters with approved taglines and product-inspired backgrounds.

## Run locally

Requires Node.js 22 or newer. No dependencies to install.

1. Copy `.env.example` to `.env`.
2. Set `OPENAI_API_KEY` in `.env` using your editor. Do not commit the key.
3. Run `npm run dev` and open `http://127.0.0.1:3000`.

Without a key, video upload, frame selection and the creative brief still work. Generation stays disabled until configuration is present. Restart the local server after changing `.env`, then click **Check**.

## Workflow

- Upload a browser-decodable MP4, MOV or WebM, up to 200 MB and 3 minutes. MP4/H.264 is the most portable choice.
- The browser samples ten frames. Choose one to three frames showing the same model and product clearly, or scrub the video and capture a specific frame.
- Optionally add a product packshot (JPEG, PNG or WebP, up to 15 MB). References are resized before submission.
- Enter the product name and one approved tagline for all five posters, or five lines for separate taglines. Background direction is optional.
- Generate five distinct art directions. Two requests run concurrently; failed variations can be retried individually without replacing successful images.
- Review and download 1080×1080 or 1080×1350 PNGs. Your exact tagline is composed using canvas instead of asking the image model to spell it.

## Hosting and configuration

`npm run build` produces a self-contained Cloudflare Worker ES module at `dist/server/index.js` plus `.openai/hosting.json`. The source separates API, browser code and styles; the build embeds the frontend into the Worker. Keep the hosted Site private: its platform access policy protects the paid generation endpoint. A public deployment would require application authentication and spending controls first.

Set `OPENAI_API_KEY` as a **server environment secret** in Site configuration. Optional `OPENAI_IMAGE_MODEL` defaults to `gpt-image-2.5-sunburst`. The implementation uses the documented JSON Images Edit API with data URL references, PNG output, standard/high quality and 1024×1024 or 1024×1280 generation sizes. Model overrides must support those sizes and the same API fields. [Official API documentation](https://developers.openai.com/api/reference/resources/images/methods/edit).

The connection check verifies key configuration presence, not billing or model access. Five paid image calls are made per full batch; retries are additional calls. No credentials are sent to browser code. Provider errors are sanitized.

## Data and limitations

The video stays in browser memory. Selected reference frames and the optional packshot are sent through the server to OpenAI only on generation. Generated images and the current campaign stay in browser memory; there is no database or campaign history. Download before refreshing or leaving. Multiple downloads may require the browser's permission to download several files.

Reference-based image editing aims to preserve likeness and packaging; it does **not** guarantee an identical face, exact packaging, or label text. Review results before publishing. For campaigns requiring pixel-identical subjects and labels, a later compositing pipeline should preserve the original subject/product cutouts rather than regenerate those pixels.

This MVP uses supplied approved taglines, and does not automatically infer benefits or write health claims from the video. The wordmark is a text treatment; replace it with the official PLIX brand asset before final brand approval.

## Verification

`npm test` checks request validation, reference order, prompt constraints, provider integration with mocked responses, missing keys, rate limits, timeouts, body limits and script parsing. `npm run build` and `npm run validate` check the deployable artifact. Live paid generation needs a configured API key and a real campaign video.
