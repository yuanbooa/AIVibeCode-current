import { defineAction, z, type ActionsModule } from "@hatch/space-sdk";
import { eq } from "drizzle-orm";
import * as schema from "./schema";
import originalBundle from "./content/original.json";
import deepBundle from "./content/deep.json";
import p1Bundle from "./content/p1.json";
import quizAnswers from "./content/quiz-answers.json";
import { workspaceActions } from "./workspace";

// P3：服务端持有答案键（由 client/src/learning-data.ts 的 QUIZ_BANK 生成），
// 作答对错一律服务端判定，不信任客户端上报的 correct。
interface QuizAnswer { correctIndex: number; stageNo: number; optionCount: number }
const QUIZ_ANSWERS = quizAnswers as Record<string, QuizAnswer>;

// P2 代码分包：大内容（原文/融合/纵深）存服务端 JSON，不打进首屏 JS，
// 按需经 action 拉取并在客户端缓存。
const CONTENT_BUNDLES: Record<string, string> = {
  original: JSON.stringify(originalBundle),
  deep: JSON.stringify(deepBundle),
  p1: JSON.stringify(p1Bundle),
};

const markSchema = z.object({
  itemId: z.string(),
  kind: z.string(),
  favorite: z.boolean(),
  mastered: z.boolean(),
  inList: z.boolean(),
});

const checkSchema = z.object({
  checkId: z.string(),
  stageNo: z.number(),
  done: z.boolean(),
});

const quizSchema = z.object({
  quizId: z.string(),
  stageNo: z.number(),
  attempts: z.number(),
  wrongCount: z.number(),
  firstCorrect: z.boolean().nullable(),
  lastCorrect: z.boolean(),
  lastChosen: z.number(),
  streak: z.number(),
  dueAt: z.number().nullable(),
  updatedAt: z.number(),
});

const opsProfileSchema = z.object({
  mode: z.string(),
  tier: z.string(),
  answers: z.array(z.number()),
  updatedAt: z.number(),
}).nullable();

const profileSchema = z.object({
  profile: z.string(),
  answers: z.array(z.number()),
  updatedAt: z.number(),
}).nullable();

const DAY_MS = 24 * 60 * 60 * 1000;
// 间隔复习：答错 1 天后到期；答对按连对次数拉长 3 / 7 / 16 / 35 天
function nextDueAt(correct: boolean, streak: number, now: Date): Date {
  if (!correct) return new Date(now.getTime() + DAY_MS);
  const days = [3, 7, 16, 35][Math.min(Math.max(streak - 1, 0), 3)] ?? 35;
  return new Date(now.getTime() + days * DAY_MS);
}

export const Actions = {
  ...workspaceActions,
  getMarks: defineAction({
    description: "Returns all of the user's item marks: favorites, mastered flags, and learning-list membership.",
    request: z.object({}),
    response: z.object({ marks: z.array(markSchema) }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.marks);
      return {
        marks: rows.map((r) => ({
          itemId: r.itemId,
          kind: r.kind,
          favorite: r.favorite === 1,
          mastered: r.mastered === 1,
          inList: r.inList === 1,
        })),
      };
    },
  }),

  setMark: defineAction({
    description: "Sets one mark field (favorite, mastered, or inList) for a content item, creating the row if needed.",
    request: z.object({
      itemId: z.string().trim().min(1).max(120),
      kind: z.string().trim().min(1).max(30),
      field: z.enum(["favorite", "mastered", "inList"]),
      value: z.boolean(),
    }),
    response: z.object({ mark: markSchema }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.marks)
        .where(eq(schema.marks.itemId, args.itemId))
        .limit(1);
      const prev = existing[0];
      const next = {
        itemId: args.itemId,
        kind: args.kind,
        favorite: prev?.favorite ?? 0,
        mastered: prev?.mastered ?? 0,
        inList: prev?.inList ?? 0,
        updatedAt: new Date(),
      };
      if (args.field === "favorite") next.favorite = args.value ? 1 : 0;
      if (args.field === "mastered") next.mastered = args.value ? 1 : 0;
      if (args.field === "inList") next.inList = args.value ? 1 : 0;
      if (prev) {
        await db.update(schema.marks).set(next).where(eq(schema.marks.itemId, args.itemId));
      } else {
        await db.insert(schema.marks).values(next);
      }
      ctx.invalidateQueries();
      return {
        mark: {
          itemId: next.itemId,
          kind: next.kind,
          favorite: next.favorite === 1,
          mastered: next.mastered === 1,
          inList: next.inList === 1,
        },
      };
    },
  }),

  clearMarks: defineAction({
    description: "Clears all of the user's marks (favorites, mastered flags, and learning list).",
    request: z.object({}),
    response: z.object({ cleared: z.number() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select({ itemId: schema.marks.itemId }).from(schema.marks);
      await db.delete(schema.marks);
      ctx.invalidateQueries();
      return { cleared: rows.length };
    },
  }),

  getContent: defineAction({
    description: "Returns a lazily-loaded content bundle (original guide text, deep stage text, or P1 sections) as JSON so the first screen stays light.",
    request: z.object({ key: z.enum(["original", "deep", "p1"]) }),
    response: z.object({ key: z.string(), json: z.string() }),
    async handler(_ctx, args) {
      return { key: args.key, json: CONTENT_BUNDLES[args.key] ?? "{}" };
    },
  }),

  getLearning: defineAction({
    description: "Returns persisted learning progress: checklist ticks, quiz attempts with review due dates, and the onboarding diagnosis profile.",
    request: z.object({}),
    response: z.object({
      checks: z.array(checkSchema),
      quizzes: z.array(quizSchema),
      profile: profileSchema,
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const checkRows = await db.select().from(schema.learningChecks);
      const quizRows = await db.select().from(schema.quizAttempts);
      const profileRows = await db.select().from(schema.learnerProfile).limit(1);
      const p = profileRows[0];
      let answers: number[] = [];
      if (p) {
        try {
          const parsed: unknown = JSON.parse(p.answersJson);
          if (Array.isArray(parsed)) answers = parsed.filter((x): x is number => typeof x === "number");
        } catch { answers = []; }
      }
      return {
        checks: checkRows.map((r) => ({ checkId: r.checkId, stageNo: r.stageNo, done: r.done === 1 })),
        quizzes: quizRows.map((r) => ({
          quizId: r.quizId,
          stageNo: r.stageNo,
          attempts: r.attempts,
          wrongCount: r.wrongCount,
          firstCorrect: r.firstCorrect === null ? null : r.firstCorrect === 1,
          lastCorrect: r.lastCorrect === 1,
          lastChosen: r.lastChosen,
          streak: r.streak,
          dueAt: r.dueAt ? r.dueAt.getTime() : null,
          updatedAt: r.updatedAt.getTime(),
        })),
        profile: p ? { profile: p.profile, answers, updatedAt: p.updatedAt.getTime() } : null,
      };
    },
  }),

  setCheck: defineAction({
    description: "Persists one checklist or self-test tick (done or not) so progress survives page switches and refreshes.",
    request: z.object({
      checkId: z.string().trim().min(1).max(120),
      stageNo: z.number().int().min(-1).max(9),
      done: z.boolean(),
    }),
    response: z.object({ check: checkSchema }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.learningChecks)
        .where(eq(schema.learningChecks.checkId, args.checkId))
        .limit(1);
      const next = {
        checkId: args.checkId,
        stageNo: args.stageNo,
        done: args.done ? 1 : 0,
        updatedAt: new Date(),
      };
      if (existing[0]) {
        await db.update(schema.learningChecks).set(next)
          .where(eq(schema.learningChecks.checkId, args.checkId));
      } else {
        await db.insert(schema.learningChecks).values(next);
      }
      ctx.invalidateQueries();
      return { check: { checkId: next.checkId, stageNo: next.stageNo, done: next.done === 1 } };
    },
  }),

  answerQuiz: defineAction({
    description: "Records one quiz attempt with server-side grading: a graded attempt counts toward first-answer correctness, wrong count, streak and the spaced-review due date; a practice attempt (same-session retry or before the due date) only counts as an attempt and never brushes streak or due date.",
    request: z.object({
      quizId: z.string().trim().min(1).max(120),
      chosenIndex: z.number().int().min(0).max(7),
      // P3：客户端只声明意图模式，对错由服务端按答案键判定。
      mode: z.enum(["graded", "practice"]).default("graded"),
      // 兼容旧客户端字段，服务端忽略，绝不作为判定依据。
      correct: z.boolean().optional(),
      stageNo: z.number().int().min(-1).max(9).optional(),
    }),
    response: z.object({
      quiz: quizSchema,
      correct: z.boolean(),
      mode: z.enum(["graded", "practice"]),
      downgraded: z.boolean(),
    }),
    async handler(ctx, args) {
      const answer = QUIZ_ANSWERS[args.quizId];
      if (!answer) throw new Error(`未知测验：${args.quizId}`);
      if (args.chosenIndex >= answer.optionCount) {
        throw new Error(`选项超出范围：${args.quizId}`);
      }
      const correct = args.chosenIndex === answer.correctIndex;
      const db = ctx.db<typeof schema>();
      const existing = await db
        .select()
        .from(schema.quizAttempts)
        .where(eq(schema.quizAttempts.quizId, args.quizId))
        .limit(1);
      const prev = existing[0];
      const now = new Date();
      // 防刷：一个到期周期只记一次正式作答。未到复习日就请求 graded，
      // 服务端降级为练习模式——刷新页面或直连接口都刷不掉错题与到期。
      const notYetDue = !!prev?.dueAt && prev.dueAt.getTime() > now.getTime();
      const downgraded = args.mode === "graded" && notYetDue;
      const mode: "graded" | "practice" =
        args.mode === "practice" || downgraded ? "practice" : "graded";
      const next = mode === "practice"
        ? {
            quizId: args.quizId,
            stageNo: answer.stageNo,
            attempts: (prev?.attempts ?? 0) + 1,
            wrongCount: prev?.wrongCount ?? 0,
            firstCorrect: prev ? prev.firstCorrect : null,
            lastCorrect: prev?.lastCorrect ?? 0,
            lastChosen: args.chosenIndex,
            streak: prev?.streak ?? 0,
            dueAt: prev?.dueAt ?? null,
            updatedAt: now,
          }
        : (() => {
            const streak = correct ? (prev?.streak ?? 0) + 1 : 0;
            return {
              quizId: args.quizId,
              stageNo: answer.stageNo,
              attempts: (prev?.attempts ?? 0) + 1,
              wrongCount: (prev?.wrongCount ?? 0) + (correct ? 0 : 1),
              firstCorrect: prev && prev.firstCorrect !== null
                ? prev.firstCorrect
                : correct ? 1 : 0,
              lastCorrect: correct ? 1 : 0,
              lastChosen: args.chosenIndex,
              streak,
              dueAt: nextDueAt(correct, streak, now) as Date | null,
              updatedAt: now,
            };
          })();
      if (prev) {
        await db.update(schema.quizAttempts).set(next)
          .where(eq(schema.quizAttempts.quizId, args.quizId));
      } else {
        await db.insert(schema.quizAttempts).values(next);
      }
      ctx.invalidateQueries();
      return {
        quiz: {
          quizId: next.quizId,
          stageNo: next.stageNo,
          attempts: next.attempts,
          wrongCount: next.wrongCount,
          firstCorrect: next.firstCorrect === null ? null : next.firstCorrect === 1,
          lastCorrect: next.lastCorrect === 1,
          lastChosen: next.lastChosen,
          streak: next.streak,
          dueAt: next.dueAt ? next.dueAt.getTime() : null,
          updatedAt: next.updatedAt.getTime(),
        },
        correct,
        mode,
        downgraded,
      };
    },
  }),

  saveProfile: defineAction({
    description: "Saves the onboarding diagnosis result (learner profile and answers) for path recommendations.",
    request: z.object({
      profile: z.enum(["zero", "some", "product", "engineer"]),
      answers: z.array(z.number().int().min(0).max(7)).max(12),
    }),
    response: z.object({ profile: profileSchema }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const next = {
        id: 1,
        profile: args.profile,
        answersJson: JSON.stringify(args.answers),
        updatedAt: now,
      };
      const existing = await db.select().from(schema.learnerProfile).limit(1);
      if (existing[0]) {
        await db.update(schema.learnerProfile).set(next).where(eq(schema.learnerProfile.id, 1));
      } else {
        await db.insert(schema.learnerProfile).values(next);
      }
      ctx.invalidateQueries();
      return { profile: { profile: next.profile, answers: args.answers, updatedAt: now.getTime() } };
    },
  }),

  getOpsProfile: defineAction({
    description: "Returns the saved solo-business mode diagnosis (mode, tool tier, answers), separate from the onboarding learning profile.",
    request: z.object({}),
    response: z.object({ opsProfile: opsProfileSchema }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const rows = await db.select().from(schema.opsProfile).limit(1);
      const r = rows[0];
      if (!r) return { opsProfile: null };
      let answers: number[] = [];
      try {
        const parsed: unknown = JSON.parse(r.answersJson);
        if (Array.isArray(parsed)) answers = parsed.filter((x): x is number => typeof x === "number");
      } catch { answers = []; }
      return { opsProfile: { mode: r.mode, tier: r.tier, answers, updatedAt: r.updatedAt.getTime() } };
    },
  }),

  saveOpsProfile: defineAction({
    description: "Saves the solo-business mode diagnosis result (mode, recommended tool tier, answers) for the overseas operations system.",
    request: z.object({
      mode: z.enum(["saas", "digital", "ecommerce", "b2b", "service", "mixed"]),
      tier: z.enum(["lean", "pro", "auto"]),
      answers: z.array(z.number().int().min(0).max(7)).max(12),
    }),
    response: z.object({ opsProfile: opsProfileSchema }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const now = new Date();
      const next = {
        id: 1, mode: args.mode, tier: args.tier,
        answersJson: JSON.stringify(args.answers), updatedAt: now,
      };
      const existing = await db.select().from(schema.opsProfile).limit(1);
      if (existing[0]) {
        await db.update(schema.opsProfile).set(next).where(eq(schema.opsProfile.id, 1));
      } else {
        await db.insert(schema.opsProfile).values(next);
      }
      ctx.invalidateQueries();
      return { opsProfile: { mode: next.mode, tier: next.tier, answers: args.answers, updatedAt: now.getTime() } };
    },
  }),

  clearLearning: defineAction({
    description: "Clears persisted learning progress only (checklist ticks, quiz attempts, wrong-book, diagnoses). Never touches business workspace data.",
    request: z.object({}),
    response: z.object({ cleared: z.number() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const checks = await db.select({ id: schema.learningChecks.checkId }).from(schema.learningChecks);
      const quizzes = await db.select({ id: schema.quizAttempts.quizId }).from(schema.quizAttempts);
      await db.delete(schema.learningChecks);
      await db.delete(schema.quizAttempts);
      await db.delete(schema.learnerProfile);
      await db.delete(schema.opsProfile);
      ctx.invalidateQueries();
      return { cleared: checks.length + quizzes.length };
    },
  }),
} satisfies ActionsModule;
