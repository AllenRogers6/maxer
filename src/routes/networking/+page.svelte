<script lang="ts">
  import type { PageData } from './$types.js';
  import { onMount } from 'svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';

  export let data: PageData;
  type Contact = PageData['contacts'][number];
  type Interaction = {
    id: string; contactId: string; applicationId: string | null; kind: string;
    summary: string; occurredAt: string; nextFollowUpAt: string | null; createdAt: string;
  };
  let contacts: Contact[] = data.contacts;
  let selectedId = contacts[0]?.id ?? '';
  let selectedContact: Contact | null = contacts.find((item) => item.id === selectedId) ?? null;
  let interactions: Interaction[] = [];
  let search = '';
  let editingId = '';
  let saving = false;
  let loadingHistory = false;
  let savingInteraction = false;
  let pendingDelete: Contact | null = null;
  let deleteDialogOpen = false;
  let deletingContact = false;
  let notice = '';
  let errorMessage = '';
  let form = emptyContact();
  let interactionKind = 'email';
  let interactionSummary = '';
  function currentLocalInput(): string {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
  let occurredAt = currentLocalInput();
  let nextFollowUpAt = '';
  let interactionApplicationId = '';
  $: filteredContacts = contacts.filter((item) =>
    [item.fullName, item.company, item.role, item.email ?? '', item.relationshipType, item.status]
      .join(' ').toLowerCase().includes(search.trim().toLowerCase()));
  $: selectedContact = contacts.find((item) => item.id === selectedId) ?? null;

  function emptyContact() {
    return {
      fullName: '', company: '', role: '', email: '', phone: '', linkedinUrl: '',
      relationshipType: 'recruiter', status: 'prospect', source: '', notes: '', nextFollowUpAt: ''
    };
  }

  function toLocal(value: string | null): string {
    if (!value) return '';
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }

  function contactPayload() {
    return {
      ...form,
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      linkedinUrl: form.linkedinUrl.trim() || null,
      nextFollowUpAt: form.nextFollowUpAt ? new Date(form.nextFollowUpAt).toISOString() : null
    };
  }

  function startNew() {
    editingId = '';
    selectedId = '';
    interactions = [];
    form = emptyContact();
    notice = '';
    errorMessage = '';
  }

  function startEdit(contact: Contact) {
    editingId = contact.id;
    form = {
      fullName: contact.fullName, company: contact.company, role: contact.role,
      email: contact.email ?? '', phone: contact.phone ?? '', linkedinUrl: contact.linkedinUrl ?? '',
      relationshipType: contact.relationshipType, status: contact.status,
      source: contact.source, notes: contact.notes, nextFollowUpAt: toLocal(contact.nextFollowUpAt)
    };
    notice = '';
    errorMessage = '';
  }

  async function loadHistory(contactId: string) {
    if (!contactId) { interactions = []; return; }
    loadingHistory = true;
    try {
      const response = await fetch('/api/networking/' + contactId + '/interactions');
      const result = await response.json() as { interactions?: Interaction[]; error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Could not load interaction history.');
      interactions = result.interactions ?? [];
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Could not load interaction history.';
      interactions = [];
    } finally { loadingHistory = false; }
  }

  async function saveContact(event: SubmitEvent) {
    event.preventDefault();
    saving = true; notice = ''; errorMessage = '';
    const wasEditing = Boolean(editingId);
    try {
      const response = await fetch(editingId ? '/api/networking/' + editingId : '/api/networking', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(contactPayload())
      });
      const result = await response.json() as { contact?: Contact; error?: string };
      if (!response.ok || !result.contact) throw new Error(result.error ?? 'Contact could not be saved.');
      const saved = result.contact;
      contacts = editingId
        ? contacts.map((item) => item.id === editingId ? saved : item)
        : [saved, ...contacts];
      selectedId = saved.id;
      editingId = saved.id;
      form = {
        fullName: saved.fullName, company: saved.company, role: saved.role, email: saved.email ?? '',
        phone: saved.phone ?? '', linkedinUrl: saved.linkedinUrl ?? '', relationshipType: saved.relationshipType,
        status: saved.status, source: saved.source, notes: saved.notes, nextFollowUpAt: toLocal(saved.nextFollowUpAt)
      };
      notice = wasEditing ? 'Contact updated.' : 'Contact created.';
      await loadHistory(saved.id);
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Contact could not be saved.';
    } finally { saving = false; }
  }

  async function selectContact(id: string) {
    const contact = contacts.find((item) => item.id === id);
    if (!contact) return;
    selectedId = id;
    startEdit(contact);
    await loadHistory(id);
  }

  function requestDeleteContact() {
    if (!selectedContact) return;
    pendingDelete = selectedContact;
    deleteDialogOpen = true;
  }

  async function deleteContact() {
    const contact = pendingDelete;
    if (!contact || deletingContact) return;
    deletingContact = true;
    errorMessage = ''; notice = '';
    try {
      const response = await fetch('/api/networking/' + contact.id, { method: 'DELETE' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Contact could not be deleted.');
      contacts = contacts.filter((item) => item.id !== contact.id);
      interactions = [];
      startNew();
      const nextContact = contacts[0];
      if (nextContact) {
        selectedId = nextContact.id;
        startEdit(nextContact);
        await loadHistory(nextContact.id);
      }
      notice = 'Contact and interaction history deleted.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Contact could not be deleted.';
    } finally {
      deletingContact = false;
      deleteDialogOpen = false;
      pendingDelete = null;
    }
  }

  async function saveInteraction(event: SubmitEvent) {
    event.preventDefault();
    if (!selectedContact) return;
    savingInteraction = true; errorMessage = ''; notice = '';
    try {
      const response = await fetch('/api/networking/' + selectedContact.id + '/interactions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          kind: interactionKind,
          summary: interactionSummary,
          occurredAt: new Date(occurredAt).toISOString(),
          nextFollowUpAt: nextFollowUpAt ? new Date(nextFollowUpAt).toISOString() : null,
          applicationId: interactionApplicationId || null
        })
      });
      const result = await response.json() as { interaction?: Interaction; error?: string };
      if (!response.ok || !result.interaction) throw new Error(result.error ?? 'Interaction could not be saved.');
      interactions = [result.interaction, ...interactions];
      interactionSummary = '';
      nextFollowUpAt = '';
      interactionApplicationId = '';
      await loadHistory(selectedContact.id);
      const latest = contacts.find((item) => item.id === selectedContact?.id);
      if (latest) {
        const refreshed = await fetch('/api/networking');
        const list = await refreshed.json() as { contacts?: Contact[] };
        if (refreshed.ok && list.contacts) contacts = list.contacts;
      }
      notice = 'Interaction logged.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Interaction could not be saved.';
    } finally { savingInteraction = false; }
  }

  function dateLabel(value: string | null): string {
    if (!value) return 'Not scheduled';
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleString() : 'Not scheduled';
  }

    onMount(() => {
    if (!selectedId) return;
    const initialContact = contacts.find((item) => item.id === selectedId);
    if (initialContact) startEdit(initialContact);
    void loadHistory(selectedId);
  });
</script>

<svelte:head>
  <title>Networking · Maxer</title>
  <meta name="description" content="Track professional contacts, conversations, and follow-up actions." />
</svelte:head>

<main class="content standalone networking-page">
  <PageHeader title="Networking tracker" description="Keep professional relationships organized with contact details, a conversation history, and follow-up dates.">
    <svelte:fragment slot="actions">
      <a class="secondary" href="/professional-development">Professional development</a>
      <a class="quiet-button" href="/integrations">Integrations</a>
    </svelte:fragment>
  </PageHeader>

  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error-message" role="alert">{errorMessage}</p>{/if}

  <section class="networking-summary" aria-label="Networking summary">
    <div><strong>{contacts.length}</strong><span>Contacts</span></div>
    <div><strong>{contacts.filter((item) => item.status === 'connected').length}</strong><span>Connected</span></div>
    <div><strong>{contacts.filter((item) => item.status !== 'inactive' && item.nextFollowUpAt && Date.parse(item.nextFollowUpAt) <= Date.now()).length}</strong><span>Follow-ups due</span></div>
    <div><strong>{contacts.reduce((total, item) => total + item.interactionCount, 0)}</strong><span>Interactions logged</span></div>
  </section>

  <div class="networking-layout">
    <aside class="networking-list panel">
      <div class="section-heading"><h2>Contacts</h2><button class="primary small" type="button" onclick={startNew}>Add contact</button></div>
      <label class="field"><span>Search contacts</span><input bind:value={search} placeholder="Name, company, role…" /></label>
      {#if filteredContacts.length}
        <div class="contact-list">
          {#each filteredContacts as contact (contact.id)}
            <button class:active={selectedId === contact.id} class="contact-list-item" type="button" onclick={() => selectContact(contact.id)}>
              <span class="contact-avatar" aria-hidden="true">{contact.fullName.slice(0, 1).toUpperCase()}</span>
              <span class="contact-list-copy"><strong>{contact.fullName}</strong><small>{[contact.role, contact.company].filter(Boolean).join(' · ') || 'Professional contact'}</small><small>{contact.nextFollowUpAt ? 'Follow up ' + dateLabel(contact.nextFollowUpAt) : contact.relationshipType.replace('_', ' ')}</small></span>
              <Badge>{contact.status}</Badge>
            </button>
          {/each}
        </div>
      {:else}
        <p class="empty-state">{contacts.length ? 'No contacts match this search.' : 'No contacts yet. Add your first professional contact.'}</p>
      {/if}
    </aside>

    <section class="networking-editor panel">
      <div class="section-heading"><div><h2>{editingId ? 'Edit contact' : 'New contact'}</h2><p>Contact details stay in this local Maxer workspace.</p></div></div>
      <form onsubmit={saveContact}>
        <div class="form-grid">
          <label class="field"><span>Full name *</span><input bind:value={form.fullName} maxlength="120" required /></label>
          <label class="field"><span>Company</span><input bind:value={form.company} maxlength="160" /></label>
          <label class="field"><span>Role or title</span><input bind:value={form.role} maxlength="160" /></label>
          <label class="field"><span>Relationship</span><select bind:value={form.relationshipType}>
            <option value="recruiter">Recruiter</option><option value="hiring_manager">Hiring manager</option><option value="colleague">Colleague</option><option value="mentor">Mentor</option><option value="peer">Peer</option><option value="referral">Referral</option><option value="other">Other</option>
          </select></label>
          <label class="field"><span>Email</span><input type="email" bind:value={form.email} maxlength="320" /></label>
          <label class="field"><span>Phone</span><input type="tel" bind:value={form.phone} maxlength="80" /></label>
          <label class="field"><span>LinkedIn profile</span><input type="url" bind:value={form.linkedinUrl} placeholder="https://www.linkedin.com/in/…" maxlength="2048" /></label>
          <label class="field"><span>Status</span><select bind:value={form.status}><option value="prospect">Prospect</option><option value="contacted">Contacted</option><option value="connected">Connected</option><option value="inactive">Inactive</option></select></label>
          <label class="field"><span>Source or how you met</span><input bind:value={form.source} maxlength="160" /></label>
          <label class="field"><span>Next follow-up</span><input type="datetime-local" bind:value={form.nextFollowUpAt} /></label>
        </div>
        <label class="field"><span>Private notes</span><textarea bind:value={form.notes} rows="3" maxlength="4000" placeholder="Context, shared interests, topics to revisit…"></textarea></label>
        <div class="form-actions"><button class="primary" type="submit" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Save contact'}</button><button class="secondary" type="button" onclick={startNew}>Clear</button>{#if editingId}<button class="quiet-button danger" type="button" onclick={requestDeleteContact}>Delete contact</button>{/if}</div>
      </form>

      {#if selectedContact}
        <div class="networking-divider"></div>
        <div class="section-heading"><div><h2>Conversation history</h2><p>{selectedContact.fullName} · {selectedContact.interactionCount} logged interactions</p></div></div>
        <form class="interaction-form" onsubmit={saveInteraction}>
          <div class="form-grid">
            <label class="field"><span>Interaction type</span><select bind:value={interactionKind}><option value="email">Email</option><option value="call">Call</option><option value="meeting">Meeting</option><option value="message">Message</option><option value="event">Event</option><option value="note">Note</option></select></label>
            <label class="field"><span>When</span><input type="datetime-local" bind:value={occurredAt} required /></label>
            <label class="field"><span>Set follow-up</span><input type="datetime-local" bind:value={nextFollowUpAt} /></label>
            <label class="field"><span>Related application (optional)</span><select bind:value={interactionApplicationId}><option value="">No related application</option>{#each data.applications as application (application.id)}<option value={application.id}>{application.label} · {application.status.replaceAll('_', ' ')}</option>{/each}</select></label>
          </div>
          <label class="field"><span>Summary *</span><textarea bind:value={interactionSummary} rows="2" maxlength="2000" required placeholder="What was discussed? What should you remember?"></textarea></label>
          <button class="primary" type="submit" disabled={savingInteraction}>{savingInteraction ? 'Saving…' : 'Log interaction'}</button>
        </form>
        {#if loadingHistory}
          <p class="empty-state">Loading conversation history…</p>
        {:else if interactions.length}
          <ol class="interaction-timeline">
            {#each interactions as interaction (interaction.id)}
              <li><div class="timeline-marker"></div><div><div class="timeline-meta"><strong>{interaction.kind}</strong><time>{dateLabel(interaction.occurredAt)}</time></div><p>{interaction.summary}</p>{#if interaction.applicationId}<small>Related application: {data.applications.find((application) => application.id === interaction.applicationId)?.label ?? 'Application'}</small>{/if}{#if interaction.nextFollowUpAt}<small>Follow up: {dateLabel(interaction.nextFollowUpAt)}</small>{/if}</div></li>
            {/each}
          </ol>
        {:else}
          <p class="empty-state">No interactions logged for this contact yet.</p>
        {/if}
      {:else}
        <p class="empty-state">Select a contact to review their history, or create a new contact above.</p>
      {/if}
    </section>
  </div>
  <Dialog bind:open={deleteDialogOpen} title="Delete contact?" description="This permanently deletes the contact and their complete interaction history from your local workspace.">
    {#if pendingDelete}
      <p>Delete <strong>{pendingDelete.fullName}</strong> and all logged interactions?</p>
      <div class="form-actions">
        <button class="danger-button" type="button" onclick={deleteContact} disabled={deletingContact}>{deletingContact ? 'Deleting…' : 'Delete contact'}</button>
        <button class="secondary" type="button" onclick={() => { deleteDialogOpen = false; pendingDelete = null; }} disabled={deletingContact}>Cancel</button>
      </div>
    {/if}
  </Dialog>
</main>

<style>
  .networking-page{display:grid;gap:1.25rem}.networking-summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.75rem}.networking-summary>div,.panel{border:1px solid var(--mx-border);border-radius:var(--mx-radius-lg,1rem);background:var(--mx-surface);padding:1rem}.networking-summary>div{display:grid;gap:.2rem}.networking-summary strong{font-size:1.45rem;font-variant-numeric:tabular-nums}.networking-summary span,.section-heading p,.contact-list-item small,.field>span,.empty-state,.timeline-meta time,.interaction-timeline small{color:var(--mx-muted);font-size:.84rem}.networking-layout{display:grid;grid-template-columns:minmax(260px,.78fr) minmax(0,1.7fr);gap:1rem;align-items:start}.section-heading{display:flex;align-items:center;justify-content:space-between;gap:1rem;margin-bottom:1rem}.section-heading h2{font-size:1.05rem;margin:0}.section-heading p{margin:.2rem 0 0}.field{display:grid;gap:.35rem;margin-bottom:.85rem}.field input,.field select,.field textarea{width:100%;min-width:0}.form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 .8rem}.contact-list{display:grid;gap:.35rem;margin-top:.8rem}.contact-list-item{display:flex;align-items:center;gap:.65rem;text-align:left;width:100%;padding:.7rem;border:1px solid transparent;border-radius:.75rem;background:transparent;color:inherit}.contact-list-item.active{border-color:var(--mx-accent);background:var(--mx-surface-raised)}.contact-avatar{display:grid;place-items:center;flex:0 0 2.2rem;height:2.2rem;border-radius:50%;background:var(--mx-surface-raised);font-weight:700}.contact-list-copy{display:grid;gap:.12rem;min-width:0;flex:1}.contact-list-copy small{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.form-actions{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}.danger{color:var(--mx-danger, #b42318)}.networking-divider{height:1px;background:var(--mx-border);margin:1.3rem 0}.interaction-form{padding:1rem;border:1px solid var(--mx-border);border-radius:.8rem}.interaction-timeline{display:grid;gap:0;list-style:none;padding:0;margin:1.2rem 0 0}.interaction-timeline li{display:grid;grid-template-columns:1rem minmax(0,1fr);gap:.7rem;padding:0 0 1.1rem}.timeline-marker{width:.6rem;height:.6rem;border-radius:50%;margin-top:.3rem;background:var(--mx-accent)}.timeline-meta{display:flex;justify-content:space-between;gap:1rem;text-transform:capitalize}.interaction-timeline p{margin:.4rem 0;white-space:pre-wrap;overflow-wrap:anywhere}.empty-state{padding:1rem 0}.notice,.error-message{padding:.7rem 1rem;border-radius:.6rem;background:var(--mx-surface-raised)}.error-message{color:var(--mx-danger,#b42318)}@media(max-width:850px){.networking-layout{grid-template-columns:1fr}.networking-summary{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:560px){.form-grid{grid-template-columns:1fr}.networking-summary{gap:.5rem}}
</style>
