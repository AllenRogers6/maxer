<script lang="ts">
  import { diffText } from '#lib/ui/text-diff.js';

  export let before = '';
  export let after = '';

  $: diff = diffText(before, after);
</script>

<div class="document-diff" role="group" aria-label="Inline text changes">
  <section>
    <h4>Before</h4>
    <p>{#each diff.before as part, index (index)}{#if part.changed}<del>{part.text}</del>{:else}{part.text}{/if}{/each}</p>
  </section>
  <section>
    <h4>Proposed</h4>
    <p>{#each diff.after as part, index (index)}{#if part.changed}<ins>{part.text}</ins>{:else}{part.text}{/if}{/each}</p>
  </section>
</div>

<style>
  .document-diff {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.65rem;
  }

  section {
    min-width: 0;
    padding: 0.65rem 0.75rem;
    border: 1px solid var(--border, currentColor);
    border-radius: 0.55rem;
  }

  h4 {
    margin: 0 0 0.45rem;
    font-size: 0.82rem;
  }

  p {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  del {
    color: var(--danger, #a12b2b);
    background: color-mix(in srgb, var(--danger, #a12b2b) 12%, transparent);
    text-decoration-thickness: 2px;
  }

  ins {
    color: var(--success, #167044);
    background: color-mix(in srgb, var(--success, #167044) 12%, transparent);
    text-decoration: underline;
    text-decoration-thickness: 2px;
  }

  @media (max-width: 42rem) {
    .document-diff {
      grid-template-columns: 1fr;
    }
  }
</style>
