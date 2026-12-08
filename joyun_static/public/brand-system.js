(function exposeJoyunBrandSystem(root) {
  const brandSystem = {
    name: 'Joyun',
    essence: 'The Lab of Play',
    proposition: 'Seriously playful skincare',
    tone: ['playful', 'scientific', 'smart', 'cheeky', 'surprising'],
    typography: {
      headline: { family: 'Bricolage Grotesque', weight: 700 },
      subhead: { family: 'Montserrat', weight: 500 },
      body: { family: 'Montserrat', weight: 400 },
      referenceScale: { headline: 120, subhead: 90, body: 30 }
    },
    colors: {
      core: {
        periwinkle: '#D072F7',
        superglow: '#FDF179',
        darkMauve: '#4E2769',
        white: '#FFFFFF',
        black: '#000000'
      },
      secondary: {
        cloudDew: '#B3DFFF',
        herbalHaze: '#BFE0B1',
        sunsetGlow: '#FCCA92',
        goldenCream: '#FCF2BD',
        blushNectar: '#FFB6D4',
        mauveMist: '#D5BDF9',
        calmingMint: '#C1E5D8',
        petalMilk: '#F0CCEF'
      },
      accents: ['#F23381', '#8F40FF', '#42A9D6', '#E249E2', '#3DA068', '#E86464'],
      packaging: { centellaGreen: '#00843D', rosePink: '#F23381', productBlack: '#221F20' }
    },
    gradients: [
      { id: 'lab-play', name: 'Lab Play', from: '#C289F8', to: '#F1B0CA', angle: 135 },
      { id: 'cloud-glow', name: 'Cloud Glow', from: '#A7D3FB', to: '#F9F7B4', angle: 135 },
      { id: 'superglow-cloud', name: 'Superglow Cloud', from: '#FDF179', to: '#B3DFFF', angle: 135 },
      { id: 'mauve-blush', name: 'Mauve Blush', from: '#D5BDF9', to: '#FFB6D4', angle: 135 },
      { id: 'cloud-herbal', name: 'Cloud Herbal', from: '#B3DFFF', to: '#BFE0B1', angle: 135 },
      { id: 'superglow-blush', name: 'Superglow Blush', from: '#FDF179', to: '#FFB6D4', angle: 135 }
    ],
    comparisonLayout: {
      header: 270,
      footer: 135,
      artworkSizes: { '1:1': '1152x720', '9:16': '1152x1616' }
    },
    imagery: {
      direction: 'Softly iridescent, deeply textural, airy and luminous. Products feel weightless with glossy reflections, subtle shadows and a premium Korean skincare finish.',
      materials: ['transparent lab glass', 'petri dishes', 'glossy bubbles', 'soft foam', 'botanical ingredients'],
      safeArea: { mode: 'localized-per-concept', rule: 'Reserve only the active copy rectangle and use all remaining canvas space without cropping the model or product.' }
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = brandSystem;
  if (root) root.JOYUN_BRAND_SYSTEM = brandSystem;
})(typeof window !== 'undefined' ? window : globalThis);
