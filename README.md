# Gardener & Son — The Studio Store

Static storefront for the Auburn Village studio: objects, books, tools and studio
goods. Plants have their own store at [Plants of Place](https://plantsofplace.com/).

This public source contains only the website and its public catalogue snapshot.
It is a browseable preview: checkout is off, no payment SDK is loaded, and search
indexing is disabled. A public preview is not an access-controlled website.

## Hosting

The [public preview](https://gardener-and-son-store.netlify.app/) is hosted on
Netlify. Pushes to `main` publish automatically, with no build command.
`netlify.toml` publishes only `public/`. Add `shop.gardenerandson.com` as the custom domain, then use the CNAME
shown by Netlify at the existing DNS provider; the main domain's nameservers stay
unchanged. [Netlify external DNS instructions](https://docs.netlify.com/manage/domains/configure-domains/configure-external-dns/).

`public/_headers` contains the security policy for Square card payments, Google
Fonts, same-origin images and the production commerce API. It allows no staging
API or Square Sandbox hosts. The policy permits inline styles required by the
Square SDK, but no inline scripts or `eval`. It follows [Square's production CSP
guidance](https://developer.squareup.com/docs/web-payments/content-security-policy)
and [Netlify's header-file syntax](https://docs.netlify.com/manage/routing/headers/).

## Before enabling checkout

Keep `config.js` in preview mode until payment, stock and fulfilment checks pass.
The current empty API URL and payment identifiers intentionally prevent checkout.
Enabling it also requires server-side readiness and the exact site origin to be
allowed by the commerce API. Card details belong in Square's form; secret keys,
staff tools, orders and customer data do not belong in this repository.

On the deployed HTTPS site, confirm the response headers, fonts, images, carousel,
bag and enquiry links. Check the browser console for CSP errors, then validate the
payment integration separately before activation. Remove both the HTML robots
tags and `X-Robots-Tag` only when the store is ready for indexing.
