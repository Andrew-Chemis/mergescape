<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    href: string;
    children: Snippet;
  }

  let { href, children }: Props = $props();
</script>

<!-- A link to another site opens in a new tab, so the game stays where it was. -->
<a {href} target="_blank" rel="noopener noreferrer">{@render children()}</a>
