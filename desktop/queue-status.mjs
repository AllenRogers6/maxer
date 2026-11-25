export function getQueueAttentionChanges(previous, current, hasPreviousSnapshot = true) {
  if (!hasPreviousSnapshot) return [];
  const changes = [];
  const pausedIncrease = current.pausedCount - previous.pausedCount;
  const uncertainIncrease = current.uncertainCount - previous.uncertainCount;
  if (pausedIncrease > 0) changes.push(`${pausedIncrease} newly paused`);
  if (uncertainIncrease > 0) changes.push(`${uncertainIncrease} uncertain`);
  return changes;
}
