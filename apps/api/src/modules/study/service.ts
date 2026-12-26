/** Venda de cursos e materiais. O curso só vira produto depois que o Admin libera. */
import { recordAudit } from "@verasjuris/audit";
import type { SessionAccount } from "@verasjuris/auth";
import {
  commercialEntitlements,
  courseEnrollments,
  educationCourses,
  monetizationProducts,
  organizations,
  productPrices,
  type AppDatabase,
} from "@verasjuris/database";
import { AppError } from "@verasjuris/types";
import {
  COMMERCIAL_VERSION,
  STUDENT_TRAIL_DISCOUNT_BPS,
  STUDY_FORMATS,
  type StudyFormat,
  type studySaleSchema,
} from "@verasjuris/validation";
import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import type { z } from "zod";
import type { RequestMeta } from "../auth/service.js";
import { courseSku } from "../education/service.js";
import { EntitlementService } from "../finance/entitlement-service.js";
import { requirePlatformPermission } from "../platform-admin/authorize.js";
import { insightShelf } from "./insights.js";

const saleView = (row: typeof educationCourses.$inferSelect) => ({
  id: row.id,
  slug: row.slug,
  title: row.title,
  text: row.shortDescription ?? row.description ?? "",
  format: row.saleFormat as StudyFormat | null,
  priceCents: row.priceCents ?? 0,
  sku: courseSku(row.id),
});

/** O que está à venda agora e o que ainda vem. */
export async function studyShelf(db: AppDatabase) {
  const [courses, areas] = await Promise.all([
    db.query.educationCourses.findMany({
      where: and(
        eq(educationCourses.status, "published"),
        isNotNull(educationCourses.saleApprovedAt),
      ),
      orderBy: desc(educationCourses.publishedAt),
      limit: 200,
    }),
    insightShelf(db),
  ]);
  return {
    formats: (Object.keys(STUDY_FORMATS) as StudyFormat[]).map((key) => ({
      key,
      ...STUDY_FORMATS[key],
      items: courses.filter((row) => row.saleFormat === key).map(saleView),
    })),
    insights: areas,
  };
}

async function studentDiscount(db: AppDatabase, organizationId: string) {
  const tutor = await new EntitlementService(db).checkFeature({
    organizationId,
    featureKey: "education.tutor",
  });
  return tutor.allowed ? STUDENT_TRAIL_DISCOUNT_BPS : 0;
}

/** Desconto da trilha para quem assina o Estudante. Também impede comprar o que já é seu. */
export async function courseDiscount(
  db: AppDatabase,
  organizationId: string,
  userId: string,
  sku: string,
): Promise<number> {
  const rows = await db.query.educationCourses.findMany({
    where: isNotNull(educationCourses.saleApprovedAt),
    columns: { id: true, saleFormat: true },
  });
  const course = rows.find((row) => courseSku(row.id) === sku);
  if (!course) throw new AppError("CONFLICT", "Este curso saiu de venda. Nada foi cobrado.");
  const own = await db.query.courseEnrollments.findFirst({
    where: and(
      eq(courseEnrollments.courseId, course.id),
      eq(courseEnrollments.userId, userId),
      inArray(courseEnrollments.status, ["active", "completed"]),
    ),
  });
  if (own) throw new AppError("CONFLICT", "Este curso já é seu.");
  return course.saleFormat === "trilha" ? studentDiscount(db, organizationId) : 0;
}

/** O que a conta já tem, para a tela não oferecer de novo. */
export async function myStudy(db: AppDatabase, account: SessionAccount, organizationId: string) {
  const entitlements = new EntitlementService(db);
  const [mine, campus, discountBps, trails] = await Promise.all([
    db.query.courseEnrollments.findMany({
      where: and(
        eq(courseEnrollments.userId, account.user.id),
        inArray(courseEnrollments.status, ["active", "completed"]),
      ),
      columns: { courseId: true },
    }),
    entitlements.checkFeature({ organizationId, featureKey: "study.all" }),
    studentDiscount(db, organizationId),
    db.query.educationCourses.findMany({
      where: and(
        eq(educationCourses.saleFormat, "trilha"),
        isNotNull(educationCourses.saleApprovedAt),
      ),
      columns: { id: true },
    }),
  ]);
  return {
    owned: mine.map((row) => row.courseId),
    campus: campus.allowed,
    discountBps,
    discountSkus: discountBps ? trails.map((row) => courseSku(row.id)) : [],
  };
}

/** Aluno de instituição assinante entra nas trilhas sem pagar de novo. */
export async function joinFromCampus(
  db: AppDatabase,
  account: SessionAccount,
  organizationId: string,
  courseId: string,
) {
  const { campus } = await myStudy(db, account, organizationId);
  const course = await db.query.educationCourses.findFirst({
    where: and(eq(educationCourses.id, courseId), eq(educationCourses.status, "published")),
  });
  if (!campus || course?.saleFormat !== "trilha" || !course.saleApprovedAt) {
    throw new AppError("AUTHORIZATION_ERROR", "Esta trilha não está incluída na sua instituição.");
  }
  const values = {
    source: "subscription" as const,
    status: "active" as const,
    updatedAt: new Date(),
  };
  await db
    .insert(courseEnrollments)
    .values({ courseId, userId: account.user.id, organizationId, startedAt: new Date(), ...values })
    .onConflictDoNothing();
  return myStudy(db, account, organizationId);
}

export async function studyAdmin(db: AppDatabase, account: SessionAccount) {
  requirePlatformPermission(account, "platform.commercial.read");
  const rows = await db
    .select({ course: educationCourses, organization: organizations.name })
    .from(educationCourses)
    .leftJoin(organizations, eq(organizations.id, educationCourses.organizationId))
    .orderBy(desc(educationCourses.updatedAt))
    .limit(300);
  return {
    items: rows.map(({ course, organization }) => ({
      ...saleView(course),
      status: course.status,
      organization,
      onSale: course.saleApprovedAt !== null,
      reviewer: course.saleReviewer,
    })),
  };
}

export async function saveStudySale(
  db: AppDatabase,
  account: SessionAccount,
  courseId: string,
  input: z.output<typeof studySaleSchema>,
  meta: RequestMeta,
) {
  requirePlatformPermission(account, "platform.commercial.homologate");
  const course = await db.query.educationCourses.findFirst({
    where: eq(educationCourses.id, courseId),
  });
  if (!course) throw new AppError("NOT_FOUND", "Curso não encontrado.");
  if (input.onSale) {
    if (course.status !== "published") {
      throw new AppError("CONFLICT", "Publique o curso antes de colocar à venda.");
    }
    if (!input.reviewed || input.reviewer.length < 5) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Informe quem revisou o conteúdo e confirme o direito de uso.",
        [{ path: "reviewer", message: "Obrigatório para vender." }],
      );
    }
  }
  const sku = courseSku(courseId);
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(educationCourses)
      .set({
        saleFormat: input.format,
        saleReviewer: input.reviewer || null,
        saleApprovedAt: input.onSale ? (course.saleApprovedAt ?? now) : null,
        priceCents: input.priceCents,
        ...(input.onSale ? { visibility: "paid" as const } : {}),
        updatedAt: now,
      })
      .where(eq(educationCourses.id, courseId));
    const values = {
      name: course.title,
      description: course.shortDescription ?? STUDY_FORMATS[input.format].text,
      active: input.onSale,
      public: input.onSale,
      updatedAt: now,
    };
    const [product] = await tx
      .insert(monetizationProducts)
      .values({
        key: sku,
        skuCode: sku,
        productType: "other",
        commercialType: "course",
        commercialVersion: COMMERCIAL_VERSION,
        homologationStatus: "homologated",
        metadataJson: { sortOrder: 900, courseId },
        ...values,
      })
      .onConflictDoUpdate({ target: monetizationProducts.key, set: values })
      .returning();
    const prices = await tx.query.productPrices.findMany({
      where: eq(productPrices.productId, product!.id),
    });
    if (!prices.some((row) => row.active && row.amountCents === input.priceCents)) {
      await tx
        .update(productPrices)
        .set({ active: false, validTo: now })
        .where(and(eq(productPrices.productId, product!.id), eq(productPrices.active, true)));
      await tx.insert(productPrices).values({
        productId: product!.id,
        amountCents: input.priceCents,
        currency: "BRL",
        interval: "one_time",
        usageBased: false,
        active: true,
        version: prices.reduce((top, row) => Math.max(top, row.version), 0) + 1,
      });
    }
    await tx
      .insert(commercialEntitlements)
      .values({
        productId: product!.id,
        skuCode: sku,
        featureKey: `course.${courseId}`,
        limitType: "boolean",
        limitValue: 1,
        commercialVersion: COMMERCIAL_VERSION,
        active: true,
      })
      .onConflictDoNothing();
    await recordAudit(tx, {
      actorUserId: account.user.id,
      action: input.onSale ? "study.course_on_sale" : "study.course_off_sale",
      resourceType: "education_course",
      resourceId: courseId,
      source: "api",
      requestId: meta.requestId,
      ip: meta.ip,
      after: { format: input.format, priceCents: input.priceCents, reviewer: input.reviewer },
    });
  });
  return studyAdmin(db, account);
}
