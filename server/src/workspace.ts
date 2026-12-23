import { defineAction, z, type Ctx } from "@hatch/space-sdk";
import { eq } from "drizzle-orm";
import * as schema from "./schema";

// P1 经营工作台 actions：用户自己的项目/竞品/工具栈/实验/CRM/周复盘。
// 与学习数据分表；clearLearning 不触碰这里，经营数据只由 clearWorkspace 清空。

const S = (max: number) => z.string().trim().max(max).default("");
const NAME = z.string().trim().min(1, "名称不能为空").max(80);
const MONEY = z.number().finite().min(0, "金额不能为负").max(1e12);
const COUNT = z.number().int().min(0, "数量不能为负").max(1e12);
const CURRENCY = z.enum(["USD", "CNY", "EUR", "GBP", "JPY", "HKD", "AUD", "CAD", "SGD"]);
const DATE = z.string().trim().max(10).refine(
  (v) => v === "" || (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))),
  "日期格式应为 YYYY-MM-DD").default("");
const DATE_REQ = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, "日期格式应为 YYYY-MM-DD")
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), "日期不合理");
const URLF = z.string().trim().max(500).refine((v) => {
  if (v === "") return true;
  try { const u = new URL(v); return u.protocol === "http:" || u.protocol === "https:"; }
  catch { return false; }
}, "链接应为 http/https 开头的完整 URL").default("");
const ID = z.string().trim().min(1).max(80);

export const projectIn = z.object({
  id: ID.optional(), name: NAME,
  mode: z.enum(["saas", "digital", "ecommerce", "b2b", "service", "mixed"]).default("mixed"),
  tier: z.enum(["lean", "pro", "auto"]).default("lean"),
  positioning: S(300), targetCustomer: S(200), targetMarket: S(200), productForm: S(100),
  stage: z.enum(["idea", "validating", "mvp", "launched", "growing", "paused"]).default("idea"),
  pricingModel: S(100), priceAmount: MONEY.nullable().default(null), priceCurrency: CURRENCY.default("USD"),
  websiteUrl: URLF,
  paymentRoute: z.enum(["gateway", "mor", "platform", "undecided"]).default("undecided"),
  monthlyGoal: S(300), monthlyBudgetCap: MONEY.nullable().default(null),
  notes: S(2000), archived: z.boolean().default(false),
});
export const competitorIn = z.object({
  id: ID.optional(), projectId: ID, name: NAME, url: URLF,
  positioning: S(300), targetCustomer: S(200), pricing: S(200), channels: S(300),
  strengths: S(500), weaknesses: S(500), takeaways: S(500),
  threat: z.enum(["high", "medium", "low"]).default("medium"), lastChecked: DATE,
});
export const toolIn = z.object({
  id: ID.optional(), projectId: ID, name: NAME, area: S(60),
  tier: z.enum(["lean", "pro", "auto"]).default("lean"),
  cost: MONEY.default(0), currency: CURRENCY.default("USD"),
  cycle: z.enum(["monthly", "yearly", "oneoff", "free"]).default("monthly"),
  renewalDate: DATE,
  necessity: z.enum(["essential", "common", "advanced", "optional"]).default("common"),
  alternative: S(200),
  status: z.enum(["active", "trial", "stopped"]).default("active"),
});
const experimentBase = z.object({
  id: ID.optional(), projectId: ID, name: NAME, channel: S(80),
  hypothesis: S(500), audience: S(200), link: URLF,
  startDate: DATE, endDate: DATE,
  budget: MONEY.default(0), spend: MONEY.default(0), currency: CURRENCY.default("USD"),
  impressions: COUNT.default(0), clicks: COUNT.default(0),
  signups: COUNT.default(0), paid: COUNT.default(0), revenue: MONEY.default(0),
  status: z.enum(["planned", "running", "done", "stopped"]).default("planned"),
  conclusion: S(1000), nextStep: S(500),
});
export const experimentIn = experimentBase.refine(
  (v) => !v.startDate || !v.endDate || v.endDate >= v.startDate,
  { message: "结束日期不能早于开始日期", path: ["endDate"] });
export const contactIn = z.object({
  id: ID.optional(), projectId: ID, name: NAME, company: S(120),
  type: z.enum(["lead", "trial", "customer", "partner"]).default("lead"),
  source: S(80), country: S(60),
  stage: z.enum(["new", "contacted", "demo", "negotiating", "won", "lost"]).default("new"),
  amount: MONEY.nullable().default(null), currency: CURRENCY.default("USD"),
  nextFollowUp: DATE, lastContact: DATE, notes: S(1000),
});
export const weeklyIn = z.object({
  id: ID.optional(), projectId: ID, weekStart: DATE_REQ,
  visits: COUNT.default(0), signups: COUNT.default(0), paidUsers: COUNT.default(0),
  revenue: MONEY.default(0), expenses: MONEY.default(0), currency: CURRENCY.default("USD"),
  tickets: COUNT.default(0), posts: COUNT.default(0),
  doneText: S(1000), problems: S(1000), nextFocus: S(500),
});

// P2 模板与自动化
export const bizTemplateIn = z.object({
  id: ID.optional(), projectId: ID,
  sourceTemplateId: S(80), title: z.string().trim().min(1, "模板名不能为空").max(120),
  category: S(40), body: S(20000), favorite: z.boolean().default(false),
});
export const bizActionIn = z.object({
  id: ID.optional(), projectId: ID,
  source: z.enum(["manual", "crm", "renewal", "experiment", "weekly",
    "automation", "plan90", "budget", "competitor"]).default("manual"),
  sourceKey: S(160),
  title: z.string().trim().min(1, "行动标题不能为空").max(200),
  priority: z.enum(["high", "medium", "low"]).default("medium"),
  dueDate: DATE,
  status: z.enum(["todo", "doing", "done"]).default("todo"),
  module: S(40), notes: S(1000),
});
export const bizReportIn = z.object({
  id: ID.optional(), projectId: ID,
  month: z.string().trim().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "月份格式应为 YYYY-MM"),
  doneText: S(3000), problems: S(3000), nextFocus: S(3000), snapshot: S(60000),
});
export const automationCheckIn = z.object({
  projectId: ID, checkId: z.string().trim().min(1).max(80), done: z.boolean(),
});

const stamps = { createdAt: z.number(), updatedAt: z.number() };
const projectOut = projectIn.extend({ id: ID, ...stamps });
const competitorOut = competitorIn.extend({ id: ID, ...stamps });
const toolOut = toolIn.extend({ id: ID, ...stamps });
const experimentOut = experimentBase.extend({ id: ID, ...stamps });
const contactOut = contactIn.extend({ id: ID, ...stamps });
const weeklyOut = weeklyIn.extend({ id: ID, ...stamps });
const bizTemplateOut = bizTemplateIn.extend({ id: ID, ...stamps });
const bizActionOut = bizActionIn.extend({ id: ID, ...stamps });
const bizReportOut = bizReportIn.extend({ id: ID, ...stamps });
const automationCheckOut = automationCheckIn.extend({ id: ID, ...stamps });

type Row = Record<string, unknown> & { createdAt: Date; updatedAt: Date };
const out = (r: Row) => ({ ...r, createdAt: r.createdAt.getTime(), updatedAt: r.updatedAt.getTime() });
const newId = () => crypto.randomUUID();

async function requireProject(ctx: Ctx, projectId: string) {
  const db = ctx.db<typeof schema>();
  const rows = await db.select({ id: schema.bizProjects.id }).from(schema.bizProjects)
    .where(eq(schema.bizProjects.id, projectId)).limit(1);
  if (!rows[0]) throw new Error("项目不存在或已被删除，请刷新后重试");
  return db;
}

// 通用 upsert：id 存在且属于该表则更新，否则新建（服务端生成 id）
async function upsert(ctx: Ctx, table: never, values: Record<string, unknown>) {
  const db = ctx.db<typeof schema>();
  const now = new Date();
  const id = typeof values.id === "string" && values.id ? values.id : newId();
  const t = table as typeof schema.bizProjects;
  const existing = await db.select().from(t).where(eq(t.id, id)).limit(1);
  const row = { ...values, id, updatedAt: now,
    createdAt: existing[0]?.createdAt ?? now };
  if (existing[0]) await db.update(t).set(row as never).where(eq(t.id, id));
  else await db.insert(t).values(row as never);
  ctx.invalidateQueries();
  return row;
}

async function remove(ctx: Ctx, table: never, id: string) {
  const db = ctx.db<typeof schema>();
  const t = table as typeof schema.bizProjects;
  const existing = await db.select({ id: t.id }).from(t).where(eq(t.id, id)).limit(1);
  if (!existing[0]) throw new Error("记录不存在或已被删除，请刷新后重试");
  await db.delete(t).where(eq(t.id, id));
  ctx.invalidateQueries();
  return { deleted: id };
}

const childSave = (
  table: never,
  input: typeof competitorIn | typeof toolIn | typeof experimentIn | typeof contactIn
    | typeof bizTemplateIn | typeof bizActionIn,
  response: z.ZodTypeAny, label: string,
) => defineAction({
  description: `Creates or updates one ${label} record in the user's business workspace project.`,
  request: input,
  response: z.object({ row: response }),
  async handler(ctx, args) {
    await requireProject(ctx, args.projectId);
    const row = await upsert(ctx, table, { ...args });
    return { row: out(row as Row) };
  },
});
const childDelete = (table: never, label: string) => defineAction({
  description: `Deletes one ${label} record from the user's business workspace.`,
  request: z.object({ id: ID }),
  response: z.object({ deleted: z.string() }),
  async handler(ctx, args) { return remove(ctx, table, args.id); },
});

export const workspaceActions = {
  getWorkspace: defineAction({
    description: "Returns all of the user's business workspace data: projects, competitors, tool stack, experiments, CRM, weekly reviews, saved templates, action list, monthly reports and automation maturity checks.",
    request: z.object({}),
    response: z.object({
      projects: z.array(projectOut), competitors: z.array(competitorOut),
      tools: z.array(toolOut), experiments: z.array(experimentOut),
      contacts: z.array(contactOut), weekly: z.array(weeklyOut),
      bizTemplates: z.array(bizTemplateOut), bizActions: z.array(bizActionOut),
      bizReports: z.array(bizReportOut), automationChecks: z.array(automationCheckOut),
    }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [projects, competitors, tools, experiments, contacts, weekly,
        bizTemplates, bizActions, bizReports, automationChecks] = await Promise.all([
        db.select().from(schema.bizProjects), db.select().from(schema.bizCompetitors),
        db.select().from(schema.bizTools), db.select().from(schema.bizExperiments),
        db.select().from(schema.bizContacts), db.select().from(schema.bizWeekly),
        db.select().from(schema.bizTemplates), db.select().from(schema.bizActions),
        db.select().from(schema.bizReports), db.select().from(schema.bizAutomationChecks),
      ]);
      return {
        projects: projects.map((r) => out({ ...r, archived: r.archived === 1 } as unknown as Row)),
        competitors: competitors.map((r) => out(r as Row)),
        tools: tools.map((r) => out(r as Row)),
        experiments: experiments.map((r) => out(r as Row)),
        contacts: contacts.map((r) => out(r as Row)),
        weekly: weekly.map((r) => out(r as Row)),
        bizTemplates: bizTemplates.map((r) => out({ ...r, favorite: r.favorite === 1 } as unknown as Row)),
        bizActions: bizActions.map((r) => out(r as Row)),
        bizReports: bizReports.map((r) => out(r as Row)),
        automationChecks: automationChecks.map((r) => out({ ...r, done: r.done === 1 } as unknown as Row)),
      } as never;
    },
  }),

  saveProject: defineAction({
    description: "Creates or updates a business project (mode, positioning, market, stage, pricing, payment route, monthly goal, budget cap, archive flag).",
    request: projectIn,
    response: z.object({ row: projectOut }),
    async handler(ctx, args) {
      const row = await upsert(ctx, schema.bizProjects as never,
        { ...args, archived: args.archived ? 1 : 0 });
      return { row: out({ ...row, archived: args.archived }) as never };
    },
  }),

  deleteProject: defineAction({
    description: "Deletes a business project together with all its competitors, tools, experiments, contacts and weekly reviews.",
    request: z.object({ id: ID }),
    response: z.object({ deleted: z.string() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const existing = await db.select({ id: schema.bizProjects.id }).from(schema.bizProjects)
        .where(eq(schema.bizProjects.id, args.id)).limit(1);
      if (!existing[0]) throw new Error("项目不存在或已被删除，请刷新后重试");
      await db.delete(schema.bizCompetitors).where(eq(schema.bizCompetitors.projectId, args.id));
      await db.delete(schema.bizTools).where(eq(schema.bizTools.projectId, args.id));
      await db.delete(schema.bizExperiments).where(eq(schema.bizExperiments.projectId, args.id));
      await db.delete(schema.bizContacts).where(eq(schema.bizContacts.projectId, args.id));
      await db.delete(schema.bizWeekly).where(eq(schema.bizWeekly.projectId, args.id));
      await db.delete(schema.bizTemplates).where(eq(schema.bizTemplates.projectId, args.id));
      await db.delete(schema.bizActions).where(eq(schema.bizActions.projectId, args.id));
      await db.delete(schema.bizReports).where(eq(schema.bizReports.projectId, args.id));
      await db.delete(schema.bizAutomationChecks).where(eq(schema.bizAutomationChecks.projectId, args.id));
      await db.delete(schema.bizProjects).where(eq(schema.bizProjects.id, args.id));
      ctx.invalidateQueries();
      return { deleted: args.id };
    },
  }),

  saveCompetitor: childSave(schema.bizCompetitors as never, competitorIn, competitorOut, "competitor"),
  deleteCompetitor: childDelete(schema.bizCompetitors as never, "competitor"),
  saveTool: childSave(schema.bizTools as never, toolIn, toolOut, "tool stack"),
  deleteTool: childDelete(schema.bizTools as never, "tool stack"),
  saveExperiment: childSave(schema.bizExperiments as never, experimentIn, experimentOut, "acquisition experiment"),
  deleteExperiment: childDelete(schema.bizExperiments as never, "acquisition experiment"),
  saveContact: childSave(schema.bizContacts as never, contactIn, contactOut, "CRM contact"),
  deleteContact: childDelete(schema.bizContacts as never, "CRM contact"),

  saveWeekly: defineAction({
    description: "Creates or updates the weekly operations review for a project; the same project and week is overwritten instead of duplicated.",
    request: weeklyIn,
    response: z.object({ row: weeklyOut }),
    async handler(ctx, args) {
      const db = await requireProject(ctx, args.projectId);
      const same = await db.select().from(schema.bizWeekly)
        .where(eq(schema.bizWeekly.projectId, args.projectId));
      const dup = same.find((r) => r.weekStart === args.weekStart && r.id !== args.id);
      const row = await upsert(ctx, schema.bizWeekly as never,
        { ...args, id: dup ? dup.id : args.id });
      return { row: out(row as Row) as never };
    },
  }),
  deleteWeekly: childDelete(schema.bizWeekly as never, "weekly review"),

  // P2 我的模板（收藏常用、编辑、重命名、关联项目）
  saveBizTemplate: defineAction({
    description: "Creates or updates one of the user's saved business templates (filled from the template library or written from scratch), linked to a project.",
    request: bizTemplateIn,
    response: z.object({ row: bizTemplateOut }),
    async handler(ctx, args) {
      await requireProject(ctx, args.projectId);
      const row = await upsert(ctx, schema.bizTemplates as never,
        { ...args, favorite: args.favorite ? 1 : 0 });
      return { row: out({ ...row, favorite: args.favorite }) as never };
    },
  }),
  deleteBizTemplate: childDelete(schema.bizTemplates as never, "saved template"),

  // P2 行动清单
  saveBizAction: defineAction({
    description: "Creates or updates one action item in the user's business action list.",
    request: bizActionIn,
    response: z.object({ row: bizActionOut }),
    async handler(ctx, args) {
      await requireProject(ctx, args.projectId);
      const row = await upsert(ctx, schema.bizActions as never, { ...args });
      return { row: out(row as Row) as never };
    },
  }),
  deleteBizAction: childDelete(schema.bizActions as never, "action item"),

  addBizActions: defineAction({
    description: "Bulk-generates action items from workspace signals (overdue CRM, renewals, experiments without conclusions, missing weekly review, automation gaps, next 90-day task), skipping unfinished duplicates with the same source key or title.",
    request: z.object({
      projectId: ID,
      actions: z.array(bizActionIn.omit({ id: true, projectId: true })).max(60),
    }),
    response: z.object({ added: z.number(), skipped: z.number() }),
    async handler(ctx, args) {
      const db = await requireProject(ctx, args.projectId);
      const existing = await db.select().from(schema.bizActions)
        .where(eq(schema.bizActions.projectId, args.projectId));
      const open = existing.filter((a) => a.status !== "done");
      const keys = new Set(open.map((a) => a.sourceKey).filter(Boolean));
      const titles = new Set(open.map((a) => a.title.trim().toLowerCase()));
      let added = 0; let skipped = 0;
      for (const a of args.actions) {
        const key = a.sourceKey.trim();
        if ((key && keys.has(key)) || titles.has(a.title.trim().toLowerCase())) {
          skipped += 1; continue;
        }
        if (key) keys.add(key);
        titles.add(a.title.trim().toLowerCase());
        await upsert(ctx, schema.bizActions as never,
          { ...a, id: undefined, projectId: args.projectId });
        added += 1;
      }
      ctx.invalidateQueries();
      return { added, skipped };
    },
  }),

  // P2 月度经营报告（按项目+月份唯一，重新生成覆盖快照并保留编辑文本由客户端合并）
  saveBizReport: defineAction({
    description: "Saves the monthly business report snapshot for a project and month (unique per project+month), including the user's edited done/problems/next-focus text.",
    request: bizReportIn,
    response: z.object({ row: bizReportOut }),
    async handler(ctx, args) {
      const db = await requireProject(ctx, args.projectId);
      const same = await db.select().from(schema.bizReports)
        .where(eq(schema.bizReports.projectId, args.projectId));
      const dup = same.find((r) => r.month === args.month && r.id !== args.id);
      const row = await upsert(ctx, schema.bizReports as never,
        { ...args, id: dup ? dup.id : args.id });
      return { row: out(row as Row) as never };
    },
  }),
  deleteBizReport: childDelete(schema.bizReports as never, "monthly report"),

  // P2 自动化成熟度打卡（按项目，与学习清单完全分开）
  setAutomationCheck: defineAction({
    description: "Persists one automation maturity checklist tick for a project, separate from learning checklists.",
    request: automationCheckIn,
    response: z.object({ row: automationCheckOut }),
    async handler(ctx, args) {
      const db = await requireProject(ctx, args.projectId);
      const same = await db.select().from(schema.bizAutomationChecks)
        .where(eq(schema.bizAutomationChecks.projectId, args.projectId));
      const dup = same.find((r) => r.checkId === args.checkId);
      const row = await upsert(ctx, schema.bizAutomationChecks as never, {
        id: dup?.id, projectId: args.projectId, checkId: args.checkId,
        done: args.done ? 1 : 0,
      });
      return { row: out({ ...row, done: args.done }) as never };
    },
  }),

  addWorkspaceTools: defineAction({
    description: "Bulk-adds tool stack entries to a project (e.g. importing a recommended tool tier), skipping names already present.",
    request: z.object({ projectId: ID, tools: z.array(toolIn.omit({ projectId: true })).max(60) }),
    response: z.object({ added: z.number(), skipped: z.number() }),
    async handler(ctx, args) {
      const db = await requireProject(ctx, args.projectId);
      const existing = await db.select().from(schema.bizTools)
        .where(eq(schema.bizTools.projectId, args.projectId));
      const names = new Set(existing.map((t) => t.name.toLowerCase()));
      let added = 0; let skipped = 0;
      for (const t of args.tools) {
        if (names.has(t.name.toLowerCase())) { skipped += 1; continue; }
        names.add(t.name.toLowerCase());
        await upsert(ctx, schema.bizTools as never,
          { ...t, id: undefined, projectId: args.projectId });
        added += 1;
      }
      ctx.invalidateQueries();
      return { added, skipped };
    },
  }),

  importWorkspace: defineAction({
    description: "Imports a previously exported workspace JSON payload as a new project, or overwrites an existing project's data after user confirmation.",
    request: z.object({
      mode: z.enum(["new", "overwrite"]),
      targetProjectId: ID.optional(),
      data: z.object({
        version: z.string().max(40),
        project: projectIn.omit({ id: true }),
        competitors: z.array(competitorIn.omit({ id: true, projectId: true })).max(500).default([]),
        tools: z.array(toolIn.omit({ id: true, projectId: true })).max(500).default([]),
        experiments: z.array(experimentBase.omit({ id: true, projectId: true })).max(500).default([]),
        contacts: z.array(contactIn.omit({ id: true, projectId: true })).max(1000).default([]),
        weekly: z.array(weeklyIn.omit({ id: true, projectId: true })).max(500).default([]),
        // P2 v2 新增；v1 文件没有这些字段，默认空数组向后兼容
        bizTemplates: z.array(bizTemplateIn.omit({ id: true, projectId: true })).max(500).default([]),
        bizActions: z.array(bizActionIn.omit({ id: true, projectId: true })).max(1000).default([]),
        bizReports: z.array(bizReportIn.omit({ id: true, projectId: true })).max(240).default([]),
        automationChecks: z.array(automationCheckIn.omit({ projectId: true })).max(200).default([]),
      }),
    }),
    response: z.object({ projectId: z.string(), counts: z.record(z.string(), z.number()) }),
    async handler(ctx, args) {
      if (!/^biz-workspace\/[12](\b|$)/.test(args.data.version)) {
        throw new Error(`不支持的导出格式版本：${args.data.version || "（空）"}，需要 biz-workspace/1 或 biz-workspace/2`);
      }
      const db = ctx.db<typeof schema>();
      let projectId: string;
      if (args.mode === "overwrite") {
        if (!args.targetProjectId) throw new Error("覆盖导入需要选择目标项目");
        await requireProject(ctx, args.targetProjectId);
        projectId = args.targetProjectId;
        await db.delete(schema.bizCompetitors).where(eq(schema.bizCompetitors.projectId, projectId));
        await db.delete(schema.bizTools).where(eq(schema.bizTools.projectId, projectId));
        await db.delete(schema.bizExperiments).where(eq(schema.bizExperiments.projectId, projectId));
        await db.delete(schema.bizContacts).where(eq(schema.bizContacts.projectId, projectId));
        await db.delete(schema.bizWeekly).where(eq(schema.bizWeekly.projectId, projectId));
        await db.delete(schema.bizTemplates).where(eq(schema.bizTemplates.projectId, projectId));
        await db.delete(schema.bizActions).where(eq(schema.bizActions.projectId, projectId));
        await db.delete(schema.bizReports).where(eq(schema.bizReports.projectId, projectId));
        await db.delete(schema.bizAutomationChecks).where(eq(schema.bizAutomationChecks.projectId, projectId));
        await upsert(ctx, schema.bizProjects as never,
          { ...args.data.project, id: projectId, archived: args.data.project.archived ? 1 : 0 });
      } else {
        const row = await upsert(ctx, schema.bizProjects as never,
          { ...args.data.project, archived: args.data.project.archived ? 1 : 0 });
        projectId = row.id as string;
      }
      const seenWeeks = new Set<string>();
      for (const c of args.data.competitors) await upsert(ctx, schema.bizCompetitors as never, { ...c, projectId });
      for (const t of args.data.tools) await upsert(ctx, schema.bizTools as never, { ...t, projectId });
      for (const e of args.data.experiments) await upsert(ctx, schema.bizExperiments as never, { ...e, projectId });
      for (const c of args.data.contacts) await upsert(ctx, schema.bizContacts as never, { ...c, projectId });
      let weeklyCount = 0;
      for (const w of args.data.weekly) {
        if (seenWeeks.has(w.weekStart)) continue;
        seenWeeks.add(w.weekStart);
        await upsert(ctx, schema.bizWeekly as never, { ...w, projectId });
        weeklyCount += 1;
      }
      for (const t of args.data.bizTemplates) {
        await upsert(ctx, schema.bizTemplates as never,
          { ...t, projectId, favorite: t.favorite ? 1 : 0 });
      }
      for (const a of args.data.bizActions) {
        await upsert(ctx, schema.bizActions as never, { ...a, projectId });
      }
      const seenMonths = new Set<string>();
      let reportCount = 0;
      for (const r of args.data.bizReports) {
        if (seenMonths.has(r.month)) continue;
        seenMonths.add(r.month);
        await upsert(ctx, schema.bizReports as never, { ...r, projectId });
        reportCount += 1;
      }
      const seenChecks = new Set<string>();
      let checkCount = 0;
      for (const c of args.data.automationChecks) {
        if (seenChecks.has(c.checkId)) continue;
        seenChecks.add(c.checkId);
        await upsert(ctx, schema.bizAutomationChecks as never,
          { projectId, checkId: c.checkId, done: c.done ? 1 : 0 });
        checkCount += 1;
      }
      ctx.invalidateQueries();
      return { projectId, counts: {
        competitors: args.data.competitors.length, tools: args.data.tools.length,
        experiments: args.data.experiments.length, contacts: args.data.contacts.length,
        weekly: weeklyCount, bizTemplates: args.data.bizTemplates.length,
        bizActions: args.data.bizActions.length, bizReports: reportCount,
        automationChecks: checkCount,
      } };
    },
  }),

  clearWorkspace: defineAction({
    description: "Clears all business workspace data (all projects and their records). Does not touch learning progress.",
    request: z.object({}),
    response: z.object({ cleared: z.number() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const projects = await db.select({ id: schema.bizProjects.id }).from(schema.bizProjects);
      await db.delete(schema.bizCompetitors);
      await db.delete(schema.bizTools);
      await db.delete(schema.bizExperiments);
      await db.delete(schema.bizContacts);
      await db.delete(schema.bizWeekly);
      await db.delete(schema.bizTemplates);
      await db.delete(schema.bizActions);
      await db.delete(schema.bizReports);
      await db.delete(schema.bizAutomationChecks);
      await db.delete(schema.bizProjects);
      ctx.invalidateQueries();
      return { cleared: projects.length };
    },
  }),
};
