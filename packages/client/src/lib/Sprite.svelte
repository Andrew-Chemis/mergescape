<script lang="ts">
  import { spriteSvg, type GearTier, type SpriteName } from './sprites.js';

  let {
    name,
    scale = 4,
    tier = 'rags',
    label = '',
  }: { name: SpriteName; scale?: number; tier?: GearTier; label?: string } = $props();

  const svg = $derived(spriteSvg(name, scale, tier));
</script>

<span class="spr" role={label ? 'img' : undefined} aria-label={label || undefined}>
  {@html svg}
</span>

<style>
  .spr {
    display: inline-block;
    line-height: 0;
    image-rendering: pixelated;
    filter: drop-shadow(3px 3px 0 #000);
  }
</style>
