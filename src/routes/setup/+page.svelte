<script lang="ts">
  import type { PageProps } from './$types';
  let {form}:PageProps=$props();
</script>
<div class="mx-auto max-w-lg">
  <div class="mb-7">
    <p class="mb-2 text-sm font-bold uppercase tracking-[.16em] text-[#0f766e]">First-time setup</p>
    <h1 class="text-3xl font-bold tracking-tight">Create your local account</h1>
    <p class="mt-2 leading-6 text-[#637673]">Maxer stores your job-search profile and applications on this computer. This account is only for the local owner.</p>
  </div>
  <form method="POST" class="card grid gap-5 p-6">
    <div class="field"><label for="name">Your name</label><input class="control" id="name" name="name" maxlength="80" autocomplete="name" required /></div>
    <div class="field"><label for="password">Password</label><input class="control" id="password" name="password" type="password" minlength="12" maxlength="1024" autocomplete="new-password" required /><p class="text-xs text-[#637673]">Use at least 12 characters.</p></div>
    <div class="field"><label for="confirmation">Confirm password</label><input class="control" id="confirmation" name="confirmation" type="password" minlength="12" maxlength="1024" autocomplete="new-password" required /></div>
    {#if form?.error}<p class="text-sm font-semibold text-red-700" role="alert">{form.error}</p>{/if}
    <button class="primary w-full" type="submit">Create account</button>
  </form>
</div>
