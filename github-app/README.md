# GitHub App

`manifest.json` is the complete definition of the Mergescape GitHub App: two read permissions
(`Pull requests`, `Metadata`) and three pull-request webhooks. Nothing else is requested, and the
App can't write to GitHub. (`installation` and `installation_repositories` events are always
delivered to an App, so they aren't listed.)

## Registering it

The two `REPLACE-WITH-…` URLs come from the backend stack (task 5). Until it exists the webhook
stays inactive.

1. Sign in to GitHub as the account (or org) that should own the App.
2. Go to **Settings → Developer settings → GitHub Apps → New GitHub App** and copy the values from
   `manifest.json`, or use GitHub's
   [manifest flow](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest).
3. Tick **Request user authorization (OAuth) during installation** off, and **Expire user
   authorization tokens** on.
4. After creating it, generate a private key and a client secret, and put them, the webhook secret
   and a JWT key in SSM as the README's backend section describes. Never commit them.
