<script lang="ts">
  import type { PageProps } from './$types';
  let {form}:PageProps=$props();
</script>
<div class="mx-auto max-w-md pt-10">
  <p class="mb-2 text-sm font-bold uppercase tracking-[.16em] text-[#0f766e]">Welcome back</p>
  <h1 class="text-3xl font-bold tracking-tight">Unlock Maxer</h1>
  <p class="mt-2 mb-7 text-[#637673]">Enter your local account password to continue.</p>
  <form method="POST" class="card grid gap-5 p-6">
    <div class="field"><label for="password">Password</label><input class="control" id="password" name="password" type="password" autocomplete="current-password" required autofocus /></div>
    {#if form?.error}<p class="text-sm font-semibold text-red-700" role="alert">{form.error}</p>{/if}
    <button class="primary w-full" type="submit">Unlock</button>
  </form>
</div>
