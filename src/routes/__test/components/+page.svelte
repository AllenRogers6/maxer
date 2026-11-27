<script lang="ts">
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
</script>

<svelte:head>
  <title>Isolated component harness</title>
</svelte:head>

<main data-testid="component-harness">
  <h1>Component behavior harness</h1>
  <DisclosureSection
    id="component-test-disclosure"
    title="Advanced test settings"
    summary="Controls used by isolated component regression tests."
    tier="advanced"
    description="This content is only rendered by the test harness."
  >
    <p data-testid="disclosure-content">The disclosure content is available.</p>
    <label>
      Test input
      <input aria-label="Component test input" value="ready" />
    </label>
  </DisclosureSection>
</main>
