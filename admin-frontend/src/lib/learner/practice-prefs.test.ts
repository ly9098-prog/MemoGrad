import { describe, expect, it } from "vitest";
import {
  readRecentPracticeSubjects,
  writeRecentPracticeSubject,
} from "./practice-prefs";

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

describe("practice preferences", () => {
  it("keeps four most recent unique subjects", () => {
    const storage = memoryStorage();
    for (const [id, name] of [
      [1, "数据结构"],
      [2, "操作系统"],
      [3, "计算机网络"],
      [4, "组成原理"],
      [2, "操作系统"],
      [5, "数学"],
    ] as const) {
      writeRecentPracticeSubject(7, { id, name }, storage);
    }
    expect(readRecentPracticeSubjects(7, storage)).toEqual([
      { id: 5, name: "数学" },
      { id: 2, name: "操作系统" },
      { id: 4, name: "组成原理" },
      { id: 3, name: "计算机网络" },
    ]);
  });

  it("ignores malformed storage", () => {
    const storage = memoryStorage();
    storage.setItem("learner:practice:recent-subjects:7", "{bad json");
    expect(readRecentPracticeSubjects(7, storage)).toEqual([]);
  });
});

