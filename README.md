# Gardener & Son Store

Public storefront source for [shop.gardenerandson.com](https://shop.gardenerandson.com), hosted on Netlify Free. The storefront is configured for the production commerce API; server checkout gates remain authoritative.

The Auburn studio range includes objects, books, tools and studio goods. Plants stay on their separate website. Unknown quantities remain enquiry-only.

Prices include GST. Books and tools can be posted Australia-wide for A$22 including GST per order, or collected free by arrangement after confirmation. Objects and studio goods are collection-only. Dispatch is within three business days; change-of-mind returns are accepted within 14 days, unused and in original condition.

The public artifact contains only static storefront files. Payment credentials, server sources, inventory exports, Counter implementation and the sandbox and private acceptance pages are excluded. Square credentials belong only in encrypted server settings.

Netlify builds from this repository's main branch and publishes `public/`. The shop CNAME targets `gardener-and-son-store.netlify.app`; other Gardener & Son DNS records are unrelated to this deployment.

To preview locally, serve `public/` using any static HTTP server. `public/config.js` controls the browser connection; server checkout gates remain authoritative.
