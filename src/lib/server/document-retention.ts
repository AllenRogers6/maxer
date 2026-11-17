import { getDatabase } from './db/index.js';

export type DocumentSnapshotRetentionDays = 30 | 90 | 365;

export function purgeDocumentSourceSnapshots(retentionDays: DocumentSnapshotRetentionDays): {
  cutoff: string;
  resumeSnapshotsPurged: number;
  coverLetterSnapshotsPurged: number;
} {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
  const client = getDatabase().sqlite;
  return client.transaction(() => {
    const resumes = client.prepare(
      "UPDATE resume_tailorings SET source_profile_json = '{}' WHERE created_at < ? AND source_profile_json <> '{}'"
    ).run(cutoff);
    const coverLetters = client.prepare(
      "UPDATE cover_letters SET source_profile_json = '{}' WHERE created_at < ? AND source_profile_json <> '{}'"
    ).run(cutoff);
    return {
      cutoff,
      resumeSnapshotsPurged: Number(resumes.changes),
      coverLetterSnapshotsPurged: Number(coverLetters.changes)
    };
  })();
}
