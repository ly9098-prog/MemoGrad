export type RecentPracticeSubject = { id: number; name: string };

type StorageLike = Pick<Storage, "getItem" | "setItem">;

const MAX_RECENT_SUBJECTS = 4;

function storageKey(userId: number | string): string {
  return `learner:practice:recent-subjects:${userId}`;
}

function defaultStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readRecentPracticeSubjects(
  userId: number | string,
  storage: StorageLike | null = defaultStorage(),
): RecentPracticeSubject[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(storageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Array<{ id?: number; name?: string }>;
    return parsed
      .filter(
        (item): item is RecentPracticeSubject =>
          Number.isInteger(item.id) && typeof item.name === "string",
      )
      .slice(0, MAX_RECENT_SUBJECTS);
  } catch {
    return [];
  }
}

export function writeRecentPracticeSubject(
  userId: number | string,
  subject: RecentPracticeSubject,
  storage: StorageLike | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    const next = [
      subject,
      ...readRecentPracticeSubjects(userId, storage).filter(
        (item) => item.id !== subject.id,
      ),
    ].slice(0, MAX_RECENT_SUBJECTS);
    storage.setItem(storageKey(userId), JSON.stringify(next));
  } catch {
    // Private mode / quota errors must not block starting a practice.
  }
}

