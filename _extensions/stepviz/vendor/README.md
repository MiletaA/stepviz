# Bundled libraries

Loaded locally so stepviz works offline and makes no third-party requests. All MIT licensed;
their licenses are next to them.

| Library | Version | Used for | Source |
|---|---|---|---|
| KaTeX | 0.16.11 | math in titles, panels and side panels | npm `katex` (`dist/katex.min.js`, `dist/katex.min.css`, `dist/fonts/*.woff2`) |
| html-to-image | 1.11.11 | PNG export of a whole figure, GIF frames | npm `html-to-image` (`dist/html-to-image.js`) |
| gifenc | 1.0.3 | GIF export | npm `gifenc` (`dist/gifenc.esm.js`) |

Only the `.woff2` KaTeX fonts are included; every current browser uses them.
