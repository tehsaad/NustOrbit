import { describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { foldLmsDuplicates, importLmsData, type LmsProvider } from "@/server/integrations/providers/lms";
import { bellFor } from "@/server/queries/notifications";
import { makeUser } from "./helpers";

const due = new Date(Date.now() + 5 * 3600_000);

function provider(): LmsProvider {
  return {
    listCourses: async () => [
      { externalId: "l110", code: "CS-110-F'26 DE 2K26-BSCS-16", name: "CS-110-F'26 DE 2K26-BSCS-16", url: "https://lms.example.edu/course/view.php?id=1" },
      { externalId: "lvote", name: "E Voting for Batch Reps for 2026" },
    ],
    listAssignments: async () => [
      { externalId: "as1", courseExternalId: "l110", title: "Assignment #2", dueAt: due },
      { externalId: "as2", courseExternalId: "lvote", title: "Cast your vote", dueAt: due },
    ],
    listDeadlines: async () => [],
    listGrades: async () => [{ externalId: "g1", courseExternalId: "l110", title: "Assignment 1", obtained: 9, max: 10, weightPct: null }],
  };
}

describe("LMS courses fold into Qalam courses", () => {
  it("puts LMS work on the Qalam course, skips non-course pages and stores no LMS marks", async () => {
    const userId = await makeUser("merge");
    const qalam = await db.course.create({ data: { userId, name: "Fundamentals of Computer Programming", code: "CS-110", source: "QALAM", externalId: "qalam:course:1" } });
    await importLmsData(userId, provider());
    await importLmsData(userId, provider());
    const courses = await db.course.findMany({ where: { userId, archived: false } });
    expect(courses.map((c) => c.id)).toEqual([qalam.id]);
    const assignments = await db.assignment.findMany({ where: { userId } });
    expect(assignments.map((a) => [a.title, a.courseId])).toEqual([["Assignment #2", qalam.id]]);
    expect(await db.assessment.count({ where: { userId } })).toBe(0);
    expect((await db.course.findUniqueOrThrow({ where: { id: qalam.id } })).url).toContain("lms.example.edu");
  });

  it("cleans up duplicates an earlier sync already created", async () => {
    const userId = await makeUser("fold");
    // Old behaviour: LMS sync ran first and made its own courses with a grade.
    const lms = await db.course.create({ data: { userId, name: "CS-117-Applications of ICT DE 2K26-BSCS-16", source: "LMS", externalId: "l117", targetPct: 85 } });
    const vote = await db.course.create({ data: { userId, name: "E Voting for Batch Reps for 2026", source: "LMS", externalId: "lvote" } });
    await db.assignment.create({ data: { userId, courseId: lms.id, title: "Lab 3", source: "LMS", externalId: "a117", dueAt: due } });
    await db.assessment.create({ data: { userId, courseId: lms.id, title: "Lab 1", maxMarks: 10, obtainedMarks: 9, source: "LMS", externalId: "g117" } });
    const qalam = await db.course.create({ data: { userId, name: "Applications of ICT", code: "CS-117", source: "QALAM", externalId: "qalam:course:2" } });

    expect(await foldLmsDuplicates(userId)).toBeGreaterThan(0);
    expect(await db.course.findUnique({ where: { id: lms.id } })).toBeNull();
    expect((await db.course.findUniqueOrThrow({ where: { id: vote.id } })).archived).toBe(true);
    expect((await db.assignment.findFirstOrThrow({ where: { userId } })).courseId).toBe(qalam.id);
    expect(await db.assessment.count({ where: { userId } })).toBe(0);
    expect((await db.course.findUniqueOrThrow({ where: { id: qalam.id } })).targetPct).toBe(85);
  });

  it("feeds the bell with a deadline due today and unseen updates", async () => {
    const userId = await makeUser("bell");
    await db.assignment.create({ data: { userId, title: "Report", source: "LMS", externalId: "r1", dueAt: due } });
    await db.activityEvent.create({ data: { userId, kind: "NEW_MARK", source: "QALAM", entityKey: "QALAM:m1", title: "New mark: Quiz 1", url: "/marks" } });
    const bell = await bellFor(userId);
    expect(bell.items.map((i) => [i.kind, i.seen])).toEqual([
      ["deadline", false],
      ["mark", false],
    ]);
  });
});
