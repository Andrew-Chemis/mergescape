<script lang="ts">
  import { CONTACT_EMAIL } from '../settings';

  interface Props {
    /** Overridden in tests; the page shows the one address in `settings.ts`, and nothing when there is none. */
    email?: string | undefined;
    lead?: string;
  }

  let { email = CONTACT_EMAIL, lead = 'You can also email' }: Props = $props();
</script>

{#if email}
  <p class="contact">{lead} <a href="mailto:{email}">{email}</a>.</p>
{/if}
