<script lang="ts">
  import type { FaceRef, ThumbSize } from "../api/types";
  import { faceCrop } from "../design/face";
  import type { Catalog } from "../state/catalog.svelte";

  interface Props {
    catalog: Catalog;
    face: FaceRef | null;
    width: number;
    height: number;
    size?: ThumbSize;
    circle?: boolean;
  }

  let { catalog, face, width, height, size = "lg", circle = true }: Props = $props();

  const crop = $derived(face ? faceCrop(face, width, height) : null);
</script>

<div
  class="relative shrink-0 overflow-hidden bg-raised shadow-sm {circle ? 'rounded-full' : 'rounded-md'}"
  style:width="{width}px"
  style:height="{height}px"
>
  {#if face && crop}
    <img
      src={catalog.backend.thumbUrl(size, face.hash)}
      alt=""
      loading="lazy"
      draggable="false"
      class="absolute max-w-none transition-transform duration-300"
      style:width="{crop.width}px"
      style:height="{crop.height}px"
      style:left="{crop.left}px"
      style:top="{crop.top}px"
    />
  {/if}
</div>
