/** Cartões de estudo com revisão espaçada. São da pessoa, não da organização. */
import type { SessionAccount } from "@verasjuris/auth";
import { studyCards, type AppDatabase } from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import { nextReview, type studyCardSchema, type studyReviewSchema } from "@verasjuris/validation";
import { and, asc, count, eq, lte, sql } from "drizzle-orm";
import type { z } from "zod";
import { today } from "../backoffice/rules.js";
import { memberOf } from "./home.js";

const MAX_CARDS = 5_000;
type Card = typeof studyCards.$inferSelect;
const view = (row: Card) => ({
  id: row.id,
  deck: row.deck,
  front: row.front,
  back: row.back,
  dueOn: row.dueOn,
  intervalDays: row.intervalDays,
  reviews: row.reviews,
  lapses: row.lapses,
});

export async function readCards(db: AppDatabase, account: SessionAccount) {
  const mine = eq(studyCards.userId, account.user.id);
  const [decks, due, all] = await Promise.all([
    db
      .select({
        name: studyCards.deck,
        total: count(),
        due: sql<number>`count(*) filter (where ${studyCards.dueOn} <= ${today()})::int`,
        learned: sql<number>`count(*) filter (where ${studyCards.intervalDays} >= 21)::int`,
      })
      .from(studyCards)
      .where(mine)
      .groupBy(studyCards.deck)
      .orderBy(asc(studyCards.deck)),
    db.query.studyCards.findMany({
      where: and(mine, lte(studyCards.dueOn, today())),
      orderBy: [asc(studyCards.dueOn), asc(studyCards.createdAt)],
      limit: 100,
    }),
    db.query.studyCards.findMany({ where: mine, orderBy: asc(studyCards.createdAt), limit: 1_000 }),
  ]);
  return { decks, due: due.map(view), cards: all.map(view) };
}

export async function addCards(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  cards: z.infer<typeof studyCardSchema>[],
) {
  memberOf(account, organizationId);
  const [size] = await db
    .select({ n: count() })
    .from(studyCards)
    .where(eq(studyCards.userId, account.user.id));
  if ((size?.n ?? 0) + cards.length > MAX_CARDS) {
    throw new AppError("VALIDATION_ERROR", "Você chegou a 5.000 cartões. Apague alguns antes.");
  }
  await db
    .insert(studyCards)
    .values(
      cards.map((card) => ({ ...card, userId: account.user.id, organizationId, dueOn: today() })),
    );
  return readCards(db, account);
}

const own = (account: SessionAccount, id: string) =>
  and(eq(studyCards.id, id), eq(studyCards.userId, account.user.id));

export async function reviewCard(
  db: AppDatabase,
  account: SessionAccount,
  id: string,
  grade: z.infer<typeof studyReviewSchema>["grade"],
) {
  const card = await db.query.studyCards.findFirst({ where: own(account, id) });
  if (!card) throw new AppError("NOT_FOUND", "Cartão não encontrado.");
  const next = nextReview(card, grade);
  await db
    .update(studyCards)
    .set({
      ...next,
      dueOn: today(new Date(Date.now() + next.intervalDays * 86_400_000)),
      reviews: card.reviews + 1,
      lapses: card.lapses + (grade === "again" ? 1 : 0),
      updatedAt: new Date(),
    })
    .where(own(account, id));
  return readCards(db, account);
}

export async function deleteCard(db: AppDatabase, account: SessionAccount, id: string) {
  const [gone] = await db.delete(studyCards).where(own(account, id)).returning();
  if (!gone) throw new AppError("NOT_FOUND", "Cartão não encontrado.");
  return readCards(db, account);
}
