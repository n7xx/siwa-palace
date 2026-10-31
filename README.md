# Welcome to your Lovable project

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Open your project in the [Lovable editor](https://lovable.dev) and keep building.

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: connect the project to GitHub and every change made in Lovable is committed straight to your repository.
- **Full ownership**: this code is yours. Push to your repository and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

## Built with

- TanStack Start
- TypeScript
- React
- Tailwind CSS

## Deployment images and sharing previews

The production build packages every `src/assets/*.asset.json` image at its original
`/__l5e/assets-v1/...` path in the client output. Deploy the **whole generated public
output**, including that directory; no Lovable proxy is needed at runtime. Bundled
destination photographs and the white-letter logo are processed by Vite normally.
The build needs network access to retrieve CDN image bytes and fails if a photo is unavailable.

Set `VITE_SITE_URL=https://your-public-domain` before building to make social image
tags use your own host. Without it, the branded social image uses the existing
public asset endpoint. Browser and Apple icons are local files from the same logo.

Vercel is auto-detected by the deploy adapter. For your own Node server, set
`NITRO_PRESET=node-server` when building and serve the generated server/public output;
do not deploy this full-stack application as only a bare static folder.

Dashboard edits, including owner photo URLs, remain browser-local demo data—not
shared published content. External owner URLs must be public HTTPS images; expiring,
private, `blob:` or machine-local URLs are not deployable. No Vercel or server
deployment is performed by these code changes.
