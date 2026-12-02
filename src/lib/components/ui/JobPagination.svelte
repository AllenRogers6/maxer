<script lang="ts">
  import { page } from '$app/state';
  import { goto } from '$app/navigation';

  type Props = {
    total: number;
    pageSize: number;
    pageCount: number;
    hrefForPage: (page: number) => string;
  };

  let { total, pageSize, pageCount, hrefForPage }: Props = $props();

  let currentPage = $derived.by(() => {
    const requestedPage = Number(page.url.searchParams.get('page') ?? '1');
    return Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? Math.min(requestedPage, pageCount)
      : 1;
  });

  let pages = $derived.by(() => {
    const visiblePages = new Set<number>([1, pageCount]);
    for (let value = Math.max(1, currentPage - 1); value <= Math.min(pageCount, currentPage + 1); value += 1) {
      visiblePages.add(value);
    }
    return [...visiblePages].toSorted((a, b) => a - b);
  });

  let gapIndex = $derived.by(() => {
    let result = -1;
    let largestGap = 1;
    for (let index = 1; index < pages.length; index += 1) {
      const current = pages[index];
      const previous = pages[index - 1];
      if (current === undefined || previous === undefined) continue;
      const gap = current - previous;
      if (gap > largestGap) {
        largestGap = gap;
        result = index - 1;
      }
    }
    return result;
  });

  function jumpToPage(event: KeyboardEvent) {
    if (event.key !== 'Enter') return;
    event.preventDefault();

    const input = event.currentTarget as HTMLInputElement;
    const requestedPage = Number(input.value);
    if (!input.value.trim() || !Number.isInteger(requestedPage) || requestedPage < 1 || requestedPage > pageCount) {
      input.setCustomValidity('Enter a page between 1 and ' + pageCount + '.');
      input.reportValidity();
      return;
    }

    input.setCustomValidity('');
    void goto(hrefForPage(requestedPage));
  }
</script>

{#key currentPage}
  <nav class="pagination-bar job-list-pagination" aria-label="Job result pages">
    <p class="fine-print">Showing {(currentPage - 1) * pageSize + 1}–{Math.min(currentPage * pageSize, total)} of {total.toLocaleString()}</p>
    <div class="pagination-controls">
      <a class="secondary" aria-label="Previous page" aria-disabled={currentPage <= 1} tabindex={currentPage <= 1 ? -1 : undefined} onclick={(event) => { if (currentPage <= 1) event.preventDefault(); }} href={hrefForPage(Math.max(1, currentPage - 1))}>Prev</a>
      {#each pages as pageNumber, index}
        {#if index > 0 && index - 1 === gapIndex}
          <input class="pagination-gap-input" type="number" min="1" max={pageCount} step="1" placeholder="..." aria-label="Jump to page" onkeydown={jumpToPage} />
        {/if}
        <a class:current={pageNumber === currentPage} aria-current={pageNumber === currentPage ? 'page' : undefined} href={hrefForPage(pageNumber)}>{pageNumber}</a>
      {/each}
      <a class="secondary" aria-label="Next page" aria-disabled={currentPage >= pageCount} tabindex={currentPage >= pageCount ? -1 : undefined} onclick={(event) => { if (currentPage >= pageCount) event.preventDefault(); }} href={hrefForPage(Math.min(pageCount, currentPage + 1))}>Next</a>
    </div>
  </nav>
{/key}
