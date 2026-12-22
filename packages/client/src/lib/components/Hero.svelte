<script lang="ts">
  import { heroArt } from '../hero';
  import type { HeroLook } from '../hero';
  import Sprite from './Sprite.svelte';

  interface Props {
    look: HeroLook;
    /** The sleeping character: eyes closed. */
    asleep?: boolean;
    /** Whole-number pixel scale: each sprite pixel becomes `scale` screen pixels. */
    scale?: number;
    /** What the hero wears, in words. Leave out when the hero is decoration. */
    label?: string;
  }

  let { look, asleep = false, scale = 4, label }: Props = $props();

  const art = $derived(heroArt(look, asleep));
</script>

<Sprite {art} {scale} {...label ? { label } : {}} />
