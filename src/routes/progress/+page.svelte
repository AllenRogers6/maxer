<script lang="ts">
  import { onMount } from 'svelte';
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';

  export let data: PageData;
  let progress = data.progress;
  let goals = data.progress.goals.map(goal => ({ ...goal }));
  let reminders = { ...data.progress.reminders };
  let saving = false;
  let notice = '';
  let error = '';
  let sharing = false;
  let shareNotice = '';
  let achievementFilter = 'all';
  let visibleAchievements = data.progress.achievements;
  let selectedTitleId = data.progress.cosmetics.equippedTitleId ?? '';
  let selectedFrameId = data.progress.cosmetics.equippedFrameId;
  let cosmeticSaving = false;
  let cosmeticNotice = '';
  let cosmeticError = '';
  const achievementFilters = [
    { value: 'all', label: 'All' },
    { value: 'discovery', label: 'Discovery' },
    { value: 'career-path', label: 'Career path' },
    { value: 'preparation', label: 'Preparation' },
    { value: 'applications', label: 'Applications' },
    { value: 'outcomes', label: 'Outcomes' },
    { value: 'consistency', label: 'Consistency' },
    { value: 'quests', label: 'Quests' }
  ];
  $: visibleAchievements = progress.achievements.filter(achievement =>
    achievementFilter === 'all' || achievement.category === achievementFilter
  );

  onMount(() => {
    progress = data.progress;
    selectedTitleId = data.progress.cosmetics.equippedTitleId ?? '';
    selectedFrameId = data.progress.cosmetics.equippedFrameId;
  });

  function periodTitle(period: string): string {
    return period === 'weekly' ? 'This week' : period === 'monthly' ? 'This month' : 'This year';
  }

  function shortDate(value: string): string {
    return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }

  function questResetTime(value: string): string {
    return new Date(value).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }

  function achievementCategoryTitle(category: string): string {
    const titles: Record<string, string> = {
      discovery: 'Discovery',
      preparation: 'Preparation',
      applications: 'Applications',
      outcomes: 'Outcomes',
      consistency: 'Consistency',
      quests: 'Quests',
      'career-path': 'Career path'
    };
    return titles[category] ?? 'Progress';
  }

  async function saveProgressSettings() {
    saving = true;
    notice = '';
    error = '';
    try {
      const response = await fetch('/api/progress', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ goals, reminders })
      });
      const result = await response.json() as { progress?: PageData['progress']; error?: string };
      if (!response.ok || !result.progress) throw new Error(result.error ?? 'Progress settings could not be saved.');
      progress = result.progress;
      goals = result.progress.goals.map(goal => ({ ...goal }));
      reminders = { ...result.progress.reminders };
      notice = 'Goals and reminder settings saved.';
    } catch (cause) {
      error = cause instanceof Error ? cause.message : 'Progress settings could not be saved.';
    } finally {
      saving = false;
    }
  }

  async function saveCosmeticLoadout() {
    cosmeticSaving = true;
    cosmeticNotice = '';
    cosmeticError = '';
    try {
      const response = await fetch('/api/progress/cosmetics', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ titleId: selectedTitleId || null, frameId: selectedFrameId })
      });
      const result = await response.json() as { progress?: PageData['progress']; error?: string };
      if (!response.ok || !result.progress) throw new Error(result.error ?? 'The profile loadout could not be saved.');
      progress = result.progress;
      selectedTitleId = result.progress.cosmetics.equippedTitleId ?? '';
      selectedFrameId = result.progress.cosmetics.equippedFrameId;
      cosmeticNotice = 'Profile loadout saved.';
    } catch (cause) {
      cosmeticError = cause instanceof Error ? cause.message : 'The profile loadout could not be saved.';
    } finally {
      cosmeticSaving = false;
    }
  }

  async function shareRankCard() {
    sharing = true;
    shareNotice = '';
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1200;
      canvas.height = 675;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('This browser could not create the rank card.');
      const theme = getComputedStyle(document.documentElement);
      const backgroundColor = theme.getPropertyValue('--mx-background').trim() || '#F4F7F8';
      const surfaceColor = theme.getPropertyValue('--mx-surface').trim() || '#FFFFFF';
      const textColor = theme.getPropertyValue('--mx-text').trim() || '#152428';
      const mutedColor = theme.getPropertyValue('--mx-muted').trim() || '#52666A';
      const accentColor = theme.getPropertyValue('--mx-accent-strong').trim() || '#006B62';
      const borderColor = theme.getPropertyValue('--mx-border').trim() || '#D9E4E3';
      const background = context.createLinearGradient(0, 0, 1200, 675);
      background.addColorStop(0, backgroundColor);
      background.addColorStop(1, surfaceColor);
      context.fillStyle = background;
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = mutedColor;
      context.font = '700 34px system-ui, sans-serif';
      context.fillText('MAXER PROGRESS', 76, 90);
      context.fillStyle = accentColor;
      context.font = '600 22px system-ui, sans-serif';
      context.fillText('PERSONAL RANK', 80, 172);
      context.fillStyle = textColor;
      context.font = '800 66px system-ui, sans-serif';
      context.fillText(progress.rankTitle, 76, 254);
      context.font = '600 20px system-ui, sans-serif';
      context.fillStyle = mutedColor;
      context.fillText('PROFILE TITLE · ' + (progress.cosmetics.equippedTitle ?? progress.rankTitle), 80, 292);
      context.font = '700 32px system-ui, sans-serif';
      context.fillStyle = accentColor;
      context.fillText('LEVEL ' + progress.level, 80, 346);
      context.font = '700 28px system-ui, sans-serif';
      context.fillText(progress.totalXp.toLocaleString() + ' XP earned', 80, 393);
      context.fillStyle = mutedColor;
      context.font = '500 23px system-ui, sans-serif';
      context.fillText(progress.streakDays + ' day streak', 80, 468);
      context.fillText(progress.unlockedAchievements + ' achievements unlocked', 80, 514);
      context.fillStyle = borderColor;
      context.fillRect(80, 554, 1040, 18);
      context.fillStyle = accentColor;
      context.fillRect(80, 554, 1040 * Math.max(0, Math.min(1, progress.xpIntoLevel / 250)), 18);
      context.fillStyle = mutedColor;
      context.font = '500 18px system-ui, sans-serif';
      context.fillText('Keep building momentum · maxer', 80, 626);
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(value => value ? resolve(value) : reject(new Error('The rank card could not be exported.')), 'image/png');
      });
      const file = new File([blob], 'maxer-rank.png', { type: 'image/png' });
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        try {
          await navigator.share({ title: 'My Maxer progress', text: progress.rankTitle + ' · Level ' + progress.level, files: [file] });
          shareNotice = 'Rank card shared.';
          return;
        } catch (cause) {
          if (cause instanceof Error && cause.name === 'AbortError') return;
        }
      }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'maxer-rank.png';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      shareNotice = 'Rank card exported as a PNG.';
    } catch (cause) {
      if (cause instanceof Error && cause.name === 'AbortError') return;
      shareNotice = cause instanceof Error ? cause.message : 'The rank card could not be shared.';
    } finally {
      sharing = false;
    }
  }
</script>

<svelte:head>
  <title>Progress & achievements · Maxer</title>
  <meta name="description" content="Track job-search goals, achievements, XP, and activity streaks in Maxer." />
</svelte:head>

<main class="content standalone progress-page">
  <PageHeader
    title="Progress & achievements"
    description="Track meaningful progress across discovery, preparation, applications, and career planning. XP is earned from recorded actions, not time spent in the app."
  >
    <button slot="actions" class="secondary" type="button" onclick={shareRankCard} disabled={sharing}>
      <Icon name="share" size={16} />{sharing ? 'Preparing card…' : 'Share my rank'}
    </button>
  </PageHeader>

  <nav class="progress-section-nav" aria-label="Progress page sections">
    <a href="#quests"><Icon name="flag" size={15} />Quests</a>
    <a href="#career-campaign"><Icon name="route" size={15} />Career campaign</a>
    <a href="#journey"><Icon name="trending_up" size={15} />Journey</a>
    <a href="#achievements"><Icon name="workspace_premium" size={15} />Achievements</a>
    <a href="#goals"><Icon name="target" size={15} />Goals</a>
    <a href="#activity-calendar"><Icon name="calendar_month" size={15} />Activity</a>
    <a href="#reminders"><Icon name="notifications" size={15} />Reminders</a>
    <a href="#xp-history"><Icon name="history" size={15} />XP history</a>
  </nav>

  {#if shareNotice}<p class="notice" role="status">{shareNotice}</p>{/if}

  <section class="progress-hero panel">
    <div class={'progress-rank-mark frame-' + progress.cosmetics.equippedFrameId} aria-hidden="true">M</div>
    <div class="progress-rank-copy">
      <p class="eyebrow">LEVEL {progress.level}</p>
      <h2>{progress.rankTitle}</h2>
      {#if progress.cosmetics.equippedTitle}
        <p class="rank-equipped-title">PROFILE TITLE · {progress.cosmetics.equippedTitle}</p>
      {/if}
      <p class="muted">{progress.totalXp.toLocaleString()} total XP · {progress.xpForNextLevel - progress.totalXp} XP to level {progress.level + 1}</p>
      <p class="rank-next">{progress.nextRank ? progress.nextRank.xp - progress.totalXp + ' XP to unlock ' + progress.nextRank.title : 'Highest rank unlocked'}</p>
      <div class="progress-track" role="progressbar" aria-label="Progress to next level" aria-valuemin="0" aria-valuemax="250" aria-valuenow={progress.xpIntoLevel}>
        <span style={'width:' + Math.min(100, progress.xpIntoLevel / 250 * 100) + '%'}></span>
      </div>
      <small>{progress.xpIntoLevel} / 250 XP this level</small>
    </div>
    <div class="progress-stats">
      <div><strong>{progress.streakDays}</strong><span>Current streak</span></div>
      <div><strong>{progress.bestStreakDays}</strong><span>Best streak</span></div>
      <div><strong>{progress.unlockedAchievements}/{progress.achievements.length}</strong><span>Achievements</span></div>
      <div><strong>{progress.activeDays30}</strong><span>Active days · 30d</span></div>
    </div>
  </section>

  <section class="progress-section quest-board-section" id="quests">
    <div class="progress-section-heading">
      <div><p class="eyebrow">CHALLENGE BOARD</p><h2>Daily & weekly quests</h2></div>
      <p class="muted">Complete real job-search actions to earn bonus XP. Each quest can be rewarded once during its active period.</p>
    </div>
    <div class="quest-period-block">
      <div class="quest-period-heading"><h3>Daily quests</h3><small>Resets {questResetTime(progress.dailyQuests[0]?.periodEndsAt ?? '')}</small></div>
      <div class="quest-grid">
        {#each progress.dailyQuests as quest (quest.id)}
          <article class:completed={quest.completedAt !== null} class={'quest-card panel quest-' + quest.category}>
            <div class="quest-card-heading">
              <span class="quest-category">{quest.category.replace('-', ' ')}</span>
              <span class="quest-reward">+{quest.rewardXp} XP</span>
            </div>
            <h4>{quest.title}</h4>
            <p>{quest.description}</p>
            <div class="quest-progress-heading"><strong>{quest.progress} / {quest.target}</strong><span>{quest.percent}%</span></div>
            <div class="quest-track" role="progressbar" aria-label={quest.title} aria-valuemin="0" aria-valuemax={quest.target} aria-valuenow={Math.min(quest.progress, quest.target)}>
              <span style={'width:' + quest.percent + '%'}></span>
            </div>
            <small>{quest.completedAt ? 'Completed ' + shortDate(quest.completedAt) : 'In progress'}</small>
          </article>
        {/each}
      </div>
    </div>
    <div class="quest-period-block">
      <div class="quest-period-heading"><h3>Weekly quests</h3><small>Resets {questResetTime(progress.weeklyQuests[0]?.periodEndsAt ?? '')}</small></div>
      <div class="quest-grid">
        {#each progress.weeklyQuests as quest (quest.id)}
          <article class:completed={quest.completedAt !== null} class={'quest-card panel quest-' + quest.category}>
            <div class="quest-card-heading">
              <span class="quest-category">{quest.category.replace('-', ' ')}</span>
              <span class="quest-reward">+{quest.rewardXp} XP</span>
            </div>
            <h4>{quest.title}</h4>
            <p>{quest.description}</p>
            <div class="quest-progress-heading"><strong>{quest.progress} / {quest.target}</strong><span>{quest.percent}%</span></div>
            <div class="quest-track" role="progressbar" aria-label={quest.title} aria-valuemin="0" aria-valuemax={quest.target} aria-valuenow={Math.min(quest.progress, quest.target)}>
              <span style={'width:' + quest.percent + '%'}></span>
            </div>
            <small>{quest.completedAt ? 'Completed ' + shortDate(quest.completedAt) : 'In progress'}</small>
          </article>
        {/each}
      </div>
    </div>
  </section>

  <section class="progress-section campaign-section" id="career-campaign">
    <div class="progress-section-heading">
      <div><p class="eyebrow">LONG-TERM CAMPAIGN</p><h2>{progress.careerCampaign.title}</h2></div>
      <p class="muted">{progress.careerCampaign.completedChapters} / {progress.careerCampaign.chapters.length} chapters complete. {progress.careerCampaign.description}</p>
    </div>
    <div class="campaign-overview panel">
      <div><strong>{progress.careerCampaign.completedChapters} of {progress.careerCampaign.chapters.length}</strong><span>Chapters completed</span></div>
      <div class="campaign-overview-track" role="progressbar" aria-label="Career campaign progress" aria-valuemin="0" aria-valuemax={progress.careerCampaign.chapters.length} aria-valuenow={progress.careerCampaign.completedChapters}>
        <span style={'width:' + (progress.careerCampaign.completedChapters / progress.careerCampaign.chapters.length * 100) + '%'}></span>
      </div>
    </div>
    <div class="campaign-chapter-grid">
      {#each progress.careerCampaign.chapters as chapter, index (chapter.id)}
        <article class:completed={chapter.completedAt !== null} class:current={!chapter.locked && chapter.completedAt === null} class:locked={chapter.locked} class="campaign-chapter panel">
          <div class="campaign-chapter-top">
            <span class="campaign-step-number">{String(index + 1).padStart(2, '0')}</span>
            <span class="campaign-status">{chapter.completedAt ? 'Completed' : chapter.locked ? 'Locked' : 'In progress'}</span>
          </div>
          <h3>{chapter.title}</h3>
          <p>{chapter.description}</p>
          <div class="campaign-step-list">
            {#each chapter.steps as step (step.id)}
              <div class:step-complete={step.completed} class="campaign-step">
                <span class="campaign-step-check" aria-hidden="true">{#if step.completed}<Icon name="check_circle" size={17} />{:else}<Icon name="radio_button_unchecked" size={17} />{/if}</span>
                <span>{step.label}</span>
                <strong>{step.progress}/{step.target}</strong>
              </div>
            {/each}
          </div>
          <div class="campaign-chapter-footer">
            <span>{chapter.progress}/{chapter.totalSteps} objectives</span>
            <strong>+{chapter.rewardXp} XP</strong>
          </div>
          {#if chapter.completedAt}
            <small>Completed {shortDate(chapter.completedAt)}</small>
          {:else if chapter.locked}
            <small>Complete the previous chapter to unlock</small>
          {:else}
            <small>{chapter.percent}% complete</small>
          {/if}
        </article>
      {/each}
    </div>
  </section>

  <section class="progress-section" id="journey">
    <div class="progress-section-heading">
      <div><p class="eyebrow">CAREER JOURNEY</p><h2>How you are progressing</h2></div>
      <p class="muted">Your activity across the full job-search journey, not just application volume.</p>
    </div>
    <div class="journey-stat-grid">
      {#each progress.journeyMastery as mastery (mastery.domain)}
        <article class="journey-stat panel">
          <span>{mastery.domain.replace('-', ' ')}</span>
          <strong>{mastery.title}</strong>
          <small>{mastery.actions} recorded actions{mastery.nextTitle ? ' · ' + (mastery.nextThreshold! - mastery.actions) + ' to ' + mastery.nextTitle : ' · Maximum mastery'}</small>
          <div class="mastery-track" role="progressbar" aria-label={mastery.domain + ' mastery'} aria-valuemin="0" aria-valuemax="100" aria-valuenow={mastery.percent}>
            <span style={'width:' + mastery.percent + '%'}></span>
          </div>
        </article>
      {/each}
    </div>
    <div class="momentum-stats panel">
      <div><strong>{progress.lifetimeActions.toLocaleString()}</strong><span>Meaningful actions</span></div>
      <div><strong>{progress.questsCompleted}</strong><span>Quests completed</span></div>
      <div><strong>{progress.xpThisWeek.toLocaleString()}</strong><span>XP earned this week</span></div>
    </div>
  </section>

  <section class="progress-section cosmetics-section" id="profile-customization">
    <div class="progress-section-heading">
      <div><p class="eyebrow">COLLECTION & LOADOUT</p><h2>Customize your profile</h2></div>
      <p class="muted">Earn profile titles from achievements and unlock frames through XP. Locked items remain visible as future milestones.</p>
    </div>
    <div class="cosmetics-panel panel">
      <div class="cosmetic-preview">
        <div class={'cosmetic-preview-mark frame-' + progress.cosmetics.equippedFrameId}>M</div>
        <div>
          <strong>{progress.cosmetics.equippedTitle ?? progress.rankTitle}</strong>
          <span>{progress.rankTitle} · Level {progress.level}</span>
          <small>{progress.totalXp.toLocaleString()} XP collected</small>
        </div>
      </div>
      <div class="cosmetic-controls">
        <label>Profile title
          <select bind:value={selectedTitleId}>
            <option value="">Use current rank title</option>
            {#each progress.cosmetics.titles as title (title.id)}
              <option value={title.id} disabled={!title.unlocked}>{title.label}{title.unlocked ? '' : ' · Locked'}</option>
            {/each}
          </select>
        </label>
        <label>Profile frame
          <select bind:value={selectedFrameId}>
            {#each progress.cosmetics.frames as frame (frame.id)}
              <option value={frame.id} disabled={!frame.unlocked}>{frame.label}{frame.unlocked ? '' : ' · ' + frame.unlockXp.toLocaleString() + ' XP'}</option>
            {/each}
          </select>
        </label>
        <button class="primary" type="button" onclick={saveCosmeticLoadout} disabled={cosmeticSaving}>
          {cosmeticSaving ? 'Saving…' : 'Save profile loadout'}
        </button>
      </div>
      {#if cosmeticNotice}<p class="notice" role="status">{cosmeticNotice}</p>{/if}
      {#if cosmeticError}<p class="error" role="alert">{cosmeticError}</p>{/if}
      <div class="cosmetic-collection">
        <h3>Title collection</h3>
        <div class="cosmetic-title-grid">
          {#each progress.cosmetics.titles as title (title.id)}
            <article class:unlocked={title.unlocked} class="cosmetic-title-item">
              <strong>{title.label}</strong>
              <span>{title.unlocked ? 'Unlocked' : 'Locked'}</span>
              <small>{title.description}</small>
            </article>
          {/each}
        </div>
      </div>
    </div>
  </section>

  <section class="progress-section" id="goals">
    <div class="progress-section-heading">
      <div><p class="eyebrow">MILESTONES</p><h2>Your goals</h2></div>
      <p class="muted">Change targets at any time. Progress resets at the start of each period.</p>
    </div>
    <div class="goal-period-grid">
      {#each ['weekly','monthly','yearly'] as period}
        <article class="goal-period panel">
          <h3>{periodTitle(period)}</h3>
          {#each progress.goals.filter(goal => goal.period === period) as goal}
            <div class="goal-row">
              <div class="goal-row-heading"><strong>{goal.label}</strong><span>{goal.progress} / {goal.target || '—'}</span></div>
              <div class="goal-track" role="progressbar" aria-label={periodTitle(period) + ' ' + goal.label} aria-valuemin="0" aria-valuemax={goal.target || 1} aria-valuenow={goal.progress}>
                <span style={'width:' + goal.percent + '%'}></span>
              </div>
              <small>{goal.target > 0 && goal.progress >= goal.target ? 'Goal completed' : goal.target === 0 ? 'Goal paused' : Math.max(0, goal.target - goal.progress) + ' to go'}</small>
            </div>
          {/each}
        </article>
      {/each}
    </div>
  </section>

  <section class="progress-section" id="achievements">
    <div class="progress-section-heading">
      <div><p class="eyebrow">COLLECTION</p><h2>Achievements</h2></div>
      <p class="muted">Unlock milestones by saving jobs, submitting applications, reaching interviews, and creating tailored documents.</p>
    </div>
    <div class="achievement-filters" aria-label="Filter achievements">
      {#each achievementFilters as filter}
        <button
          type="button"
          class:active={achievementFilter === filter.value}
          aria-pressed={achievementFilter === filter.value}
          onclick={() => achievementFilter = filter.value}>
          {filter.label}
          <span>{filter.value === 'all' ? progress.achievements.length : progress.achievements.filter(item => item.category === filter.value).length}</span>
        </button>
      {/each}
    </div>
    <div class="achievement-grid">
      {#each visibleAchievements as achievement (achievement.id)}
        <article class:unlocked={achievement.unlockedAt !== null} class={'achievement-card panel rarity-' + achievement.rarity}>
          <span class="achievement-icon" aria-hidden="true">{achievement.unlockedAt ? achievement.icon : '· · ·'}</span>
          <div>
            <div class="achievement-title-row"><strong>{achievement.title}</strong><span class="achievement-rarity">{achievement.rarity}</span></div>
            <p>{achievement.description}</p>
            <small>{achievementCategoryTitle(achievement.category)} · +{achievement.rewardXp} XP</small>
          </div>
          <small>{achievement.unlockedAt ? 'Unlocked ' + shortDate(achievement.unlockedAt) : 'Locked'}</small>
        </article>
      {/each}
    </div>
  </section>

  <section class="progress-section activity-section" id="activity-calendar">
    <div class="progress-section-heading">
      <div><p class="eyebrow">CONSISTENCY</p><h2>Activity calendar</h2></div>
      <p class="muted">One or more meaningful job-search actions count as an active day.</p>
    </div>
    <div class="activity-calendar" aria-label="Activity over the last 28 days">
      {#each progress.activityCalendar as day (day.date)}
        <span
          class:active={day.count > 0}
          class:activity-1={day.count > 0 && day.count < 3}
          class:activity-2={day.count >= 3 && day.count < 6}
          class:activity-3={day.count >= 6}
          title={day.date + ' · ' + day.count + (day.count === 1 ? ' action' : ' actions')}
          aria-label={day.date + ', ' + day.count + (day.count === 1 ? ' action' : ' actions')}>
        </span>
      {/each}
    </div>
    <div class="activity-legend"><span>Less activity</span><i></i><i></i><i></i><span>More activity</span></div>
  </section>

  <section class="progress-section" id="reminders">
    <div class="progress-section-heading">
      <div><p class="eyebrow">YOUR ROUTINE</p><h2>Goals & reminders</h2></div>
      <p class="muted">Set realistic targets and choose whether Maxer should check in with you.</p>
    </div>
    <div class="panel progress-settings">
      <h3>Goal targets</h3>
      <div class="goal-editor-grid">
        {#each ['weekly','monthly','yearly'] as period}
          <fieldset>
            <legend>{periodTitle(period)}</legend>
            {#each goals.filter(goal => goal.period === period) as goal}
              <label>{goal.label}
                <input type="number" min="0" max="1000" step="1" bind:value={goal.target} />
              </label>
            {/each}
          </fieldset>
        {/each}
      </div>
      <div class="progress-reminder-settings">
        <h3>Reminder schedule</h3>
        <label class="check-option"><input type="checkbox" bind:checked={reminders.enabled} /> Remind me to check my goals</label>
        <div class="reminder-fields">
          <label>Frequency
            <select bind:value={reminders.frequency} disabled={!reminders.enabled}>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly · Monday</option>
              <option value="monthly">Monthly · first day</option>
            </select>
          </label>
          <label>Time
            <input type="time" bind:value={reminders.time} disabled={!reminders.enabled} />
          </label>
          <label>Time zone
            <input type="text" bind:value={reminders.timezone} maxlength="80" disabled={!reminders.enabled} placeholder="America/Chicago" />
          </label>
        </div>
        <p class="fine-print">Reminders are off by default. When enabled, Maxer shows an in-app check-in while open or when you return. Desktop alerts require browser notifications; email delivery requires email notifications in Preferences. The Maxer worker must be running.</p>
      </div>
      {#if notice}<p class="notice" role="status">{notice}</p>{/if}
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <button class="primary" type="button" onclick={saveProgressSettings} disabled={saving}>{saving ? 'Saving…' : 'Save goals and reminders'}</button>
    </div>
  </section>

  <section class="progress-section" id="xp-history">
    <div class="progress-section-heading">
      <div><p class="eyebrow">RECENT ACTIVITY</p><h2>XP history</h2></div>
      <p class="muted">Rewards are issued once per recorded action.</p>
    </div>
    <div class="panel recent-progress">
      {#if progress.recentEvents.length}
        {#each progress.recentEvents as item}
          <div class="recent-progress-row">
            <div><strong>{item.label}</strong><small>{new Date(item.createdAt).toLocaleString()}</small></div>
            <strong>+{item.points} XP</strong>
          </div>
        {/each}
      {:else}
        <p class="empty-hint">Your first saved job or application will start your XP history.</p>
      {/if}
    </div>
  </section>
  <p class="fine-print progress-disclaimer">Your rank is a personal Maxer progression level, not a global leaderboard or comparison with other job seekers. The share card contains only your level, title, XP, streak, and achievement count.</p>
</main>

<style>
  .progress-page :global(.ui-page-header) { align-items: center; }
  .progress-page :global(.ui-page-description) { max-width: 760px; }
  .progress-section-nav { position: sticky; top: 12px; z-index: 4; display: flex; flex-wrap: wrap; gap: 6px; padding: 9px; border: 1px solid var(--mx-border); border-radius: 14px; background: var(--mx-surface); backdrop-filter: none; box-shadow: none; }
  .progress-section-nav a { display: inline-flex; min-height: 44px; align-items: center; gap: 5px; padding: 6px 9px; border-radius: 9px; color: var(--mx-muted); font-size: 11px; font-weight: 750; text-decoration: none; transition: color var(--mx-motion-fast),background var(--mx-motion-fast); }
  .progress-section-nav a:hover { background: var(--mx-accent-soft); color: var(--mx-accent-strong); }
  .progress-section-nav a :global(.material-symbols-outlined) { color: var(--mx-accent-strong); font-size: 11px; }
  .progress-page #quests,.progress-page #career-campaign,.progress-page #journey,.progress-page #profile-customization,.progress-page #goals,.progress-page #achievements,.progress-page #activity-calendar,.progress-page #reminders,.progress-page #xp-history { scroll-margin-top: 88px; }
  .progress-page { display: grid; gap: 30px; }
  .rank-equipped-title { margin: -5px 0 8px; color: var(--mx-accent-foreground); font-size: 12px; font-weight: 800; letter-spacing: .08em; }
  .campaign-overview { display: flex; align-items: center; gap: 22px; padding: 16px 19px; }
  .campaign-overview > div:first-child { display: grid; gap: 2px; min-width: 140px; }
  .campaign-overview strong { font-size: 21px; }
  .campaign-overview span { color: var(--mx-muted); font-size: 12px; }
  .campaign-overview-track { flex: 1; height: 9px; overflow: hidden; border-radius: 99px; background: var(--mx-border); }
  .campaign-overview-track span { display: block; height: 100%; border-radius: inherit; background: var(--mx-accent-strong); transition: width 180ms ease; }
  .campaign-chapter-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  .campaign-chapter { display: grid; align-content: start; gap: 11px; padding: 17px; }
  .campaign-chapter.current { border-color: var(--mx-accent-strong); background: color-mix(in srgb, var(--mx-surface) 92%, var(--mx-accent-soft)); }
  .campaign-chapter.completed { border-color: color-mix(in srgb, var(--mx-accent-strong) 45%, var(--mx-border)); }
  .campaign-chapter.locked { opacity: .66; }
  .campaign-chapter-top { display: flex; justify-content: space-between; align-items: center; }
  .campaign-step-number { color: var(--mx-accent-strong); font-size: 12px; font-weight: 900; letter-spacing: .08em; }
  .campaign-status { padding: 3px 8px; border-radius: 99px; background: var(--mx-surface-muted); color: var(--mx-muted); font-size: 10px; font-weight: 800; text-transform: uppercase; }
  .campaign-chapter h3 { margin: 0; font-size: 15px; }
  .campaign-chapter > p { min-height: 35px; margin: 0; color: var(--mx-muted); font-size: 12px; line-height: 1.45; }
  .campaign-step-list { display: grid; gap: 9px; padding: 11px; border-radius: 10px; background: var(--mx-surface-muted); }
  .campaign-step { display: grid; grid-template-columns: 15px minmax(0, 1fr) auto; align-items: center; gap: 7px; font-size: 12px; }
  .campaign-step strong { color: var(--mx-muted); font-size: 11px; font-variant-numeric: tabular-nums; }
  .campaign-step-check { color: var(--mx-muted); font-size: 12px; }
  .campaign-step.step-complete .campaign-step-check { color: var(--mx-accent-strong); font-weight: 900; }
  .campaign-chapter-footer { display: flex; justify-content: space-between; gap: 8px; color: var(--mx-muted); font-size: 11px; }
  .campaign-chapter-footer strong { color: var(--mx-accent-strong); }
  .campaign-chapter > small { color: var(--mx-muted); font-size: 11px; }
  .cosmetics-panel { display: grid; gap: 18px; padding: 20px; }
  .cosmetic-preview { display: flex; align-items: center; gap: 14px; padding: 15px; border: 1px solid var(--mx-border); border-radius: 13px; background: var(--mx-surface-muted); }
  .cosmetic-preview > div:last-child { display: grid; gap: 3px; }
  .cosmetic-preview strong { font-size: 16px; }
  .cosmetic-preview span, .cosmetic-preview small { color: var(--mx-muted); font-size: 12px; }
  .cosmetic-preview-mark { display: grid; flex: 0 0 54px; width: 54px; height: 54px; place-items: center; border: 2px solid var(--mx-accent-strong); border-radius: 16px; background: var(--mx-accent-soft); color: var(--mx-accent-strong); font-size: 25px; font-weight: 900; }
  .cosmetic-controls { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto; align-items: end; gap: 12px; }
  .cosmetic-controls label { font-size: 12px; }
  .cosmetic-controls button { white-space: nowrap; }
  .cosmetic-collection { display: grid; gap: 10px; padding-top: 17px; border-top: 1px solid var(--mx-border); }
  .cosmetic-collection h3 { margin: 0; font-size: 13px; }
  .cosmetic-title-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 9px; }
  .cosmetic-title-item { display: grid; align-content: start; gap: 4px; padding: 11px; border: 1px solid var(--mx-border); border-radius: 10px; opacity: .62; }
  .cosmetic-title-item.unlocked { opacity: 1; border-color: color-mix(in srgb, var(--mx-accent-strong) 35%, var(--mx-border)); background: color-mix(in srgb, var(--mx-surface) 94%, var(--mx-accent-soft)); }
  .cosmetic-title-item strong { font-size: 12px; }
  .cosmetic-title-item span { color: var(--mx-accent-strong); font-size: 10px; font-weight: 800; text-transform: uppercase; }
  .cosmetic-title-item small { color: var(--mx-muted); font-size: 11px; line-height: 1.4; }
  .frame-standard { border-color: #9ccfc4; }
  .frame-bronze { border-color: #b87949; box-shadow: 0 0 0 3px #b879492b; }
  .frame-silver { border-color: #9aa8b8; box-shadow: 0 0 0 3px #9aa8b82b; }
  .frame-gold { border-color: #c69c37; box-shadow: 0 0 0 3px #c69c3733; }
  .frame-prism { border-color: #8c71cf; box-shadow: 0 0 0 3px #8c71cf44; }
  .frame-legendary { border-color: #cf7ba7; box-shadow: 0 0 0 4px #cf7ba733, 0 0 24px #cf7ba744; }
  .quest-board-section { gap: 20px; }
  .quest-period-block { display: grid; gap: 12px; }
  .quest-period-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  .quest-period-heading h3 { margin: 0; }
  .quest-period-heading small { color: var(--mx-muted); }
  .quest-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  .quest-card { display: grid; align-content: start; gap: 9px; padding: 17px; }
  .quest-card.completed { border-color: color-mix(in srgb, var(--mx-accent-strong) 50%, var(--mx-border)); background: color-mix(in srgb, var(--mx-surface) 92%, var(--mx-accent-soft)); }
  .quest-card-heading { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
  .quest-category { color: var(--mx-muted); font-size: 11px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; }
  .quest-reward { color: var(--mx-accent-strong); font-size: 12px; font-weight: 800; white-space: nowrap; }
  .quest-card h4 { margin: 0; font-size: 15px; }
  .quest-card p { min-height: 38px; margin: 0; color: var(--mx-muted); font-size: 12px; line-height: 1.5; }
  .quest-progress-heading { display: flex; justify-content: space-between; color: var(--mx-muted); font-size: 12px; }
  .quest-progress-heading strong { color: var(--mx-text); font-variant-numeric: tabular-nums; }
  .quest-track { height: 8px; overflow: hidden; border-radius: 99px; background: var(--mx-border); }
  .quest-track span { display: block; height: 100%; border-radius: inherit; background: var(--mx-accent-strong); transition: width 180ms ease; }
  .quest-card.completed .quest-track span { background: var(--mx-success); }
  .quest-card > small { color: var(--mx-muted); font-size: 11px; }
  .rank-next { margin: 0 0 10px; color: var(--mx-accent-foreground); font-size: 12px; font-weight: 700; }
  .journey-stat-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
  .journey-stat { display: grid; gap: 5px; padding: 17px; }
  .journey-stat span { color: var(--mx-muted); font-size: 12px; font-weight: 750; text-transform: uppercase; letter-spacing: .05em; }
  .journey-stat strong { font-size: 21px; line-height: 1.1; font-variant-numeric: tabular-nums; }
  .journey-stat small { color: var(--mx-muted); font-size: 11px; line-height: 1.4; }
  .mastery-track { height: 7px; overflow: hidden; border-radius: 99px; background: var(--mx-border); }
  .mastery-track span { display: block; height: 100%; border-radius: inherit; background: var(--mx-accent-strong); transition: width 180ms ease; }
  .momentum-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; padding: 16px; }
  .momentum-stats div { display: grid; gap: 3px; text-align: center; }
  .momentum-stats strong { font-size: 22px; font-variant-numeric: tabular-nums; }
  .momentum-stats span { color: var(--mx-muted); font-size: 12px; }
  .progress-page .page-heading { align-items: center; }
  .progress-page .page-heading .muted { max-width: 680px; margin-bottom: 0; }
  .panel { border: 1px solid var(--mx-border); border-radius: var(--mx-radius-card); background: var(--mx-surface); box-shadow: none; }
  .progress-hero { display: grid; grid-template-columns: auto minmax(220px, 1fr) auto; align-items: center; gap: 28px; padding: 28px; border-color: color-mix(in srgb, var(--mx-accent) 25%, var(--mx-border)); background: linear-gradient(120deg, color-mix(in srgb, var(--mx-accent) 10%, var(--mx-surface)), var(--mx-surface)); color: var(--mx-text); }
  .progress-hero h2, .progress-hero p, .progress-hero small, .progress-hero strong, .progress-hero span { color: inherit; }
  .progress-rank-mark { display: grid; width: 88px; height: 88px; place-items: center; border: 1px solid color-mix(in srgb, var(--mx-accent) 34%, var(--mx-border)); border-radius: 25px; background: var(--mx-accent-soft); color: var(--mx-accent-strong); font-size: 48px; font-weight: 850; }
  .progress-rank-copy .eyebrow { color: var(--mx-accent-strong); }
  .progress-rank-copy h2 { color: var(--mx-text); font-size: clamp(25px, 3vw, 38px); }
  .progress-rank-copy .muted { color: var(--mx-muted); margin: 7px 0 14px; }
  .progress-rank-copy small { color: var(--mx-muted); }
  .progress-track, .goal-track { overflow: hidden; height: 10px; border-radius: 99px; background: var(--mx-border); }
  .progress-track span, .goal-track span { display: block; height: 100%; border-radius: inherit; background: var(--mx-accent-strong); transition: width 180ms ease; }
  .progress-hero .progress-track { background: var(--mx-border); }
  .progress-hero .progress-track span { background: var(--mx-accent); }
  .progress-stats { display: flex; gap: 24px; }
  .progress-stats div { display: grid; gap: 2px; min-width: 76px; }
  .progress-stats strong { color: var(--mx-text); font-size: 27px; line-height: 1.1; }
  .progress-stats span { color: var(--mx-muted); font-size: 12px; }
  .progress-section { display: grid; gap: 15px; }
  .progress-section-heading { display: flex; justify-content: space-between; align-items: end; gap: 18px; }
  .progress-section-heading .eyebrow { margin-bottom: 5px; }
  .progress-section-heading h2 { margin-bottom: 0; }
  .progress-section-heading .muted { max-width: 560px; margin: 0; text-align: right; font-size: 12px; }
  .goal-period-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
  .goal-period { padding: 19px; }
  .goal-period h3 { margin-bottom: 17px; }
  .goal-row { display: grid; gap: 7px; margin-top: 15px; }
  .goal-row-heading { display: flex; justify-content: space-between; gap: 10px; font-size: 12px; }
  .goal-row-heading span { color: var(--mx-muted); white-space: nowrap; font-variant-numeric: tabular-nums; }
  .goal-track { height: 8px; background: var(--mx-border); }
  .goal-track span { background: var(--mx-accent-strong); }
  .goal-row small { color: var(--mx-muted); }
  .achievement-filters { display: flex; flex-wrap: wrap; gap: 7px; }
  .achievement-filters button { display: inline-flex; align-items: center; gap: 7px; padding: 7px 10px; border: 1px solid var(--mx-border); border-radius: 99px; background: var(--mx-surface); color: var(--mx-muted); font-size: 12px; font-weight: 700; cursor: pointer; }
  .achievement-filters button.active { border-color: var(--mx-accent-strong); background: var(--mx-accent-soft); color: var(--mx-text); }
  .achievement-filters button span { font-variant-numeric: tabular-nums; opacity: .75; }
  .achievement-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  .achievement-card { display: grid; grid-template-columns: 48px minmax(0, 1fr); align-items: center; gap: 12px; padding: 15px; opacity: .68; }
  .achievement-card.unlocked { opacity: 1; border-color: color-mix(in srgb, var(--mx-accent-strong) 45%, var(--mx-border)); background: color-mix(in srgb, var(--mx-surface) 88%, var(--mx-accent-soft)); }
  .achievement-icon { display: grid; width: 46px; height: 46px; place-items: center; border-radius: 14px; background: var(--mx-surface-muted); color: var(--mx-accent-strong); font-size: 22px; font-weight: 800; }
  .achievement-card.unlocked .achievement-icon { background: var(--mx-accent-soft); }
  .achievement-title-row { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 5px; }
  .achievement-card strong { font-size: 13px; }
  .achievement-rarity { padding: 2px 6px; border-radius: 99px; background: var(--mx-surface-muted); color: var(--mx-muted); font-size: 10px; font-weight: 800; text-transform: uppercase; letter-spacing: .04em; }
  .rarity-uncommon .achievement-rarity { color: var(--mx-success); }
  .rarity-rare .achievement-rarity { color: var(--mx-info); }
  .rarity-epic .achievement-rarity { color: var(--mx-accent-strong); }
  .rarity-legendary .achievement-rarity { color: var(--mx-warning); }
  .achievement-card div > small { display: block; margin-top: 5px; color: var(--mx-muted); font-size: 11px; }
  .achievement-card p { margin: 3px 0 0; color: var(--mx-muted); font-size: 12px; line-height: 1.4; }
  .achievement-card > small { grid-column: 2; color: var(--mx-muted); }
  .activity-calendar { display: grid; grid-template-columns: repeat(14, minmax(0, 1fr)); gap: 8px; padding: 17px; border: 1px solid var(--mx-border); border-radius: var(--mx-radius-card); background: var(--mx-surface); }
  .activity-calendar span { aspect-ratio: 1; border-radius: 5px; background: var(--mx-surface-muted); }
  .activity-calendar span.active { background: color-mix(in srgb, var(--mx-accent-strong) 35%, var(--mx-surface-muted)); }
  .activity-calendar span.activity-2 { background: color-mix(in srgb, var(--mx-accent-strong) 65%, var(--mx-surface-muted)); }
  .activity-calendar span.activity-3 { background: var(--mx-accent-strong); }
  .activity-legend { display: flex; align-items: center; justify-content: flex-end; gap: 5px; color: var(--mx-muted); font-size: 11px; }
  .activity-legend i { width: 10px; height: 10px; border-radius: 3px; background: var(--mx-surface-muted); }
  .activity-legend i:nth-of-type(2) { background: color-mix(in srgb, var(--mx-accent-strong) 65%, var(--mx-surface-muted)); }
  .activity-legend i:nth-of-type(3) { background: var(--mx-accent-strong); }
  .progress-settings { padding: 22px; }
  .progress-settings h3 { margin-bottom: 14px; }
  .goal-editor-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
  .goal-editor-grid fieldset { min-width: 0; margin: 0; padding: 14px; border: 1px solid var(--mx-border); border-radius: 12px; }
  .goal-editor-grid legend { padding: 0 5px; font-size: 13px; font-weight: 750; }
  .goal-editor-grid label { margin-bottom: 12px; font-size: 12px; }
  .goal-editor-grid label:last-child { margin-bottom: 0; }
  .goal-editor-grid input { min-height: 44px; }
  .progress-reminder-settings { margin-top: 24px; padding-top: 20px; border-top: 1px solid var(--mx-border); }
  .check-option { display: flex; grid-template-columns: auto 1fr; align-items: center; gap: 9px; width: fit-content; }
  .check-option input { width: 17px; min-height: 17px; margin: 0; }
  .reminder-fields { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 14px; }
  .reminder-fields label { font-size: 12px; }
  .recent-progress { padding: 4px 18px; }
  .recent-progress-row { display: flex; justify-content: space-between; align-items: center; gap: 14px; padding: 14px 0; border-bottom: 1px solid var(--mx-border); }
  .recent-progress-row:last-child { border-bottom: 0; }
  .recent-progress-row div { display: grid; gap: 4px; }
  .recent-progress-row strong { font-size: 12px; }
  .recent-progress-row small { color: var(--mx-muted); }
  .recent-progress-row > strong { color: var(--mx-accent-strong); white-space: nowrap; }
  .progress-disclaimer { margin: -10px 0 0; }
  @media (max-width: 900px) {
    .quest-grid, .campaign-chapter-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .cosmetic-title-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .journey-stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .progress-hero { grid-template-columns: auto minmax(0, 1fr); }
    .progress-stats { grid-column: 1 / -1; justify-content: space-between; padding-top: 10px; }
    .achievement-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 650px) {
    .progress-page .page-heading, .progress-section-heading { align-items: start; flex-direction: column; }
    .progress-section-nav { position: static; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: thin; }
    .progress-section-nav a { flex: 0 0 auto; }
    .progress-page :global(.ui-page-actions) { width: 100%; }
    .progress-page :global(.ui-page-actions button) { flex: 1; }
    .progress-section-heading .muted { text-align: left; }
    .goal-period-grid, .goal-editor-grid, .reminder-fields, .achievement-grid, .quest-grid, .journey-stat-grid, .campaign-chapter-grid, .cosmetic-title-grid { grid-template-columns: minmax(0, 1fr); }
    .campaign-overview { align-items: flex-start; flex-direction: column; gap: 10px; }
    .campaign-overview-track { width: 100%; flex: auto; }
    .cosmetic-controls { grid-template-columns: minmax(0, 1fr); }
    .cosmetic-controls button { width: 100%; }
    .momentum-stats { padding: 12px 7px; gap: 4px; }
    .momentum-stats strong { font-size: 18px; }
    .quest-period-heading { align-items: flex-start; flex-direction: column; }
    .progress-hero { grid-template-columns: minmax(0, 1fr); padding: 20px; gap: 17px; }
    .progress-rank-mark { width: 64px; height: 64px; font-size: 34px; border-radius: 18px; }
    .progress-stats { display: grid; grid-column: auto; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
    .progress-stats div { min-width: 0; }
    .progress-stats strong { font-size: 22px; }
    .activity-calendar { grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 7px; }
    .progress-page .page-heading button { width: 100%; }
  }
</style>
