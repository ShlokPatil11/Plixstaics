# Ad Multiplier Studio

A local web application that samples a product video in the browser, extracts reusable model/product/prop identity from selected frames, removes source-video captions and UI, and recomposes those elements into four static ads per selected aspect ratio while preserving packaging, labels and brand cues.

## Run

PowerShell:

```powershell
$env:OPENAI_API_KEY = "your-new-key"
$env:OPENAI_ANALYSIS_MODEL = "gpt-5.6-sol"
npm start
```

Open `http://127.0.0.1:4173`.

To switch studios, also run `npm run dev` from the parent project folder on its default port, `3000`. Use the Plix link in the Joyun header to open the video studio on port 3000.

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
3. The analysis model extracts product, packaging, talent, palette, claims, and poster concepts.
4. Select one or more aspect ratios, then generate an aesthetic hero, a detailed product poster, an application close-up, and a before-and-after poster per ratio. The image model uses video frames as references for the person and product and removes source captions and UI.
5. Download the PNGs with browser-rendered headline, price, and button text.

## Text → statics

Open **Text → statics**, enter the product name and poster details, then upload one to three product photos. Tick any combination of **1:1**, **9:16**, and **4:3** before generating. Each format creates four posters in order:

1. Wide-angle AI model
2. Product-only top view
3. Macro product texture during application
4. Full-bleed before-and-after skin appearance comparison

The generator applies the Joyun brand-book palette to the campaign artwork and price styling. It keeps the packaging artwork on the packshot. All three modes export 1080×1080, 1080×1920, or 1080×810 PNGs. Selecting two ratios generates eight images. Regenerating a specific poster keeps its ratio.

With a reference poster, Text → statics adds a fifth poster per selected ratio. Only the fifth poster uses the reference image and its OpenAI analysis. It adapts the layout, lighting, and styling using your product photos and copy. A comparison reference becomes a Before & After poster only when the product details support a visible result. Otherwise the reference guides an application, product showcase, lifestyle, or other suitable design. A visual check flags comparison posters whose Before and After sides lack a clear product-specific finish. Regenerate a flagged card to try again.

For Joyun Application posters, use the product name from the Joyun catalog, including the range if several products share a name. When a single match has a labeled formula close-up, the poster uses it as a texture reference and links to the product page. Otherwise, it uses the uploaded photos and details.

## Auto Generate

Select a product from the Joyun catalog and confirm the editable sale price and optional crossed-out original price. Tick the ratios you want before generating. Each selected ratio gets the same four variants as Text → statics. All four use the official packshot, one freshly written caption, the selected prices, and **Shop Now**. The product-only and application posters also use the official formula close-up when available. Each generation uses OpenAI credits.

Selecting a product reads its official Joyun page, analyzes the available product images with OpenAI, and saves the result under the product handle in `.catalog-cache/`. The saved profile records the product name, page, formula appearance, application method and official source image URLs. Auto Generate and Joyobot reuse the profile. Application posters use the official dispensing images, and comparison posters use the official Before and After photos where available. Comparison posters require a product-specific visual effect supported by the source.

Run `npm run catalog:sync` to import names and page references for the full catalog without calling OpenAI. The visual analysis runs when a product is selected.

**Let Joyobot write captions** suggests four headline and supporting-text options from the official product references. If the selected product already has posters for the same ratios in the current session, **Apply caption to existing posters** keeps the artwork, prices, and CTA and replaces the caption locally. Otherwise, **Generate posters with this caption** uses the standard Auto Generate artwork workflow. Caption suggestions use a text and image analysis call.

## Notes

- Image generation has per-image API cost. Images are generated sequentially.
- Exact packaging preservation depends on source-frame clarity. Use a video with several sharp close-ups of the front label.
- Keep legal/claims review in the publishing workflow; the analyzer is instructed to use only visibly supported claims.
