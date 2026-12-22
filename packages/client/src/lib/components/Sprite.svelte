<script lang="ts">
  import { integerScale, spriteArt } from '../sprites';
  import type { SpriteArt, SpriteName } from '../sprites';

  interface Props {
    /** A named sprite on the 16x16 grid; or `art`, already composed (the hero). */
    name?: SpriteName;
    art?: SpriteArt;
    /** Whole-number pixel scale: each sprite pixel becomes `scale` screen pixels. */
    scale?: number;
    /** Accessible name. Leave out when the surrounding text already says what the sprite is. */
    label?: string;
  }

  let { name, art, scale = 4, label }: Props = $props();

  const drawn = $derived(art ?? (name ? spriteArt(name) : { width: 0, height: 0, paths: [] }));
  const factor = $derived(integerScale(scale));
</script>

<span class="spr">
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width={drawn.width * factor}
    height={drawn.height * factor}
    viewBox="0 0 {drawn.width} {drawn.height}"
    shape-rendering="crispEdges"
    role={label ? 'img' : undefined}
    aria-label={label}
    aria-hidden={label ? undefined : 'true'}
    focusable="false"
  >
    {#each drawn.paths as path (path.fill + path.d)}
      <path fill={path.fill} fill-opacity={path.opacity} d={path.d} />
    {/each}
  </svg>
</span>
