# Mergescape

An idle RPG powered by your real code review work: the only way to gain XP is to open, review and
merge real pull requests. Plays at **https://mergescape.io**.

- Design: [`SPEC.md`](SPEC.md) and [`.kiro/specs/mergescape/`](.kiro/specs/mergescape/)
- The scorer (auditable): [`packages/shared/src/score.ts`](packages/shared/src/score.ts)
- GitHub App permissions: [`github-app/manifest.json`](github-app/manifest.json) (Pull requests:
  read, Metadata: read; nothing else)
- [Privacy](https://mergescape.io/#/privacy) · [Terms](https://mergescape.io/#/terms)

## Layout

| Package            | What                                                                              |
| ------------------ | --------------------------------------------------------------------------------- |
| `packages/shared`  | D2 experience table, constants, types, the pure scorer and the webhook normaliser |
| `packages/client`  | Svelte 5 + Vite site and game client, deployed to GitHub Pages                    |
| `packages/backend` | Ingest and API Lambdas (next: tasks 6–8)                                          |
| `packages/infra`   | The AWS stack (next: task 5)                                                      |

## Develop

```sh
pnpm install
pnpm test          # vitest across packages (coverage: pnpm exec vitest run --coverage)
pnpm lint
pnpm build
pnpm --filter @mergescape/client dev
```

## Deploy

Pushing to `main` runs `.github/workflows/pages.yml`, which builds `packages/client` and publishes
it to GitHub Pages. One-time setup in the repo: **Settings → Pages → Source: GitHub Actions**, then
custom domain `mergescape.io` with **Enforce HTTPS**. DNS at the registrar:

| Type  | Host  | Value                                                                              |
| ----- | ----- | ---------------------------------------------------------------------------------- |
| A     | `@`   | 185.199.108.153, 185.199.109.153, 185.199.110.153, 185.199.111.153                 |
| AAAA  | `@`   | 2606:50c0:8000::153, 2606:50c0:8001::153, 2606:50c0:8002::153, 2606:50c0:8003::153 |
| CNAME | `www` | `andrew-chemis.github.io`                                                          |

## License

MIT
