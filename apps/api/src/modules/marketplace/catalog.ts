/** Regras da vitrine: preço de advocacia, arquivos do anúncio, página da oferta e favoritos. */
import type { SessionAccount } from "@verasjuris/auth";
import {
  lawyerProfiles,
  partnerAccounts,
  marketplaceCheckoutAttemptItems,
  marketplaceDeliveries,
  marketplaceEngagements,
  marketplaceFavorites,
  marketplaceRequests,
  marketplaceServiceCategories,
  marketplaceServiceViews,
  mediaFiles,
  organizationMembers,
  professionalServices,
  profiles,
  serviceReviews,
  type AppDatabase,
} from "@verasjuris/database";
import { civilDate } from "@verasjuris/notifications";
import { AppError } from "@verasjuris/types";
import { and, count, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { EntitlementService } from "../finance/entitlement-service.js";
import { attachMedia, mediaRef } from "../media/service.js";
import { commercialSettings } from "../platform-admin/settings.js";

/** Provimento OAB 205/2021: honorário não é anunciado. O preço aparece só no orçamento. */
export async function pricesVisible(db: AppDatabase, categoryId: string): Promise<boolean> {
  const [category, settings] = await Promise.all([
    db.query.marketplaceServiceCategories.findFirst({
      where: eq(marketplaceServiceCategories.id, categoryId),
    }),
    commercialSettings(db),
  ]);
  return category?.regulated === false || settings.showLegalPrices;
}

export async function attachServiceMedia(
  db: AppDatabase,
  userId: string,
  serviceId: string,
  input: { imageMediaId?: string | null; fileMediaId?: string | null },
): Promise<{ imageMediaId?: string | null; fileMediaId?: string | null }> {
  if (input.imageMediaId) {
    await attachMedia(db, userId, [input.imageMediaId], "service", serviceId, /^image\//);
  }
  if (input.fileMediaId) await attachMedia(db, userId, [input.fileMediaId], "product", serviceId);
  return {
    ...(input.imageMediaId !== undefined ? { imageMediaId: input.imageMediaId } : {}),
    ...(input.fileMediaId !== undefined ? { fileMediaId: input.fileMediaId } : {}),
  };
}

/** Serviço que originou a contratação: comprado no carrinho ou pedido em orçamento. */
export async function serviceOfEngagement(db: AppDatabase, engagementId: string) {
  const item = await db.query.marketplaceCheckoutAttemptItems.findFirst({
    where: eq(marketplaceCheckoutAttemptItems.engagementId, engagementId),
  });
  let id = item?.professionalServiceId ?? null;
  if (!id) {
    const [row] = await db
      .select({ serviceId: marketplaceRequests.serviceId })
      .from(marketplaceEngagements)
      .innerJoin(marketplaceRequests, eq(marketplaceRequests.id, marketplaceEngagements.requestId))
      .where(eq(marketplaceEngagements.id, engagementId));
    id = row?.serviceId ?? null;
  }
  return id
    ? ((await db.query.professionalServices.findFirst({
        where: eq(professionalServices.id, id),
      })) ?? null)
    : null;
}

/** Produto digital: o pagamento confirmado já libera o arquivo. */
export async function deliverDigitalProduct(db: AppDatabase, engagementId: string): Promise<void> {
  const service = await serviceOfEngagement(db, engagementId);
  if (service?.kind !== "product" || !service.fileMediaId) return;
  const file = await db.query.mediaFiles.findFirst({
    where: eq(mediaFiles.id, service.fileMediaId),
  });
  if (!file) return;
  await db.insert(marketplaceDeliveries).values({
    engagementId,
    deliveredByUserId: service.professionalProfileId,
    description: "Arquivo liberado após a confirmação do pagamento.",
    attachments: [mediaRef(file)],
    status: "submitted",
  });
  await db
    .update(marketplaceEngagements)
    .set({ status: "delivered", updatedAt: new Date() })
    .where(
      and(eq(marketplaceEngagements.id, engagementId), eq(marketplaceEngagements.status, "active")),
    );
}

/** Soma por dia, sem guardar quem viu. */
async function countView(db: AppDatabase, serviceId: string) {
  await db
    .insert(marketplaceServiceViews)
    .values({ serviceId, day: civilDate(new Date(), "America/Sao_Paulo"), views: 1 })
    .onConflictDoUpdate({
      target: [marketplaceServiceViews.serviceId, marketplaceServiceViews.day],
      set: { views: sql`${marketplaceServiceViews.views} + 1` },
    });
}

/** Direitos pagos do anunciante, por qualquer organização de que ele participa. */
export async function sellerPerks(db: AppDatabase, userId: string) {
  const memberships = await db.query.organizationMembers.findMany({
    where: and(eq(organizationMembers.userId, userId), eq(organizationMembers.status, "active")),
    columns: { organizationId: true },
  });
  const entitlements = new EntitlementService(db);
  let pro = false;
  let sponsoredSlots = 0;
  for (const { organizationId } of memberships) {
    const [a, b] = await Promise.all(
      ["marketplace.pro", "marketplace.sponsored"].map((featureKey) =>
        entitlements.checkFeature({ organizationId, featureKey }),
      ),
    );
    pro ||= a!.allowed;
    if (b!.allowed) sponsoredSlots += b!.limitValue ?? 0;
  }
  return { pro, sponsoredSlots };
}

export async function setSponsored(
  db: AppDatabase,
  account: SessionAccount,
  serviceId: string,
  on: boolean,
) {
  const me = account.user.id;
  const [row] = await db
    .select({ service: professionalServices, regulated: marketplaceServiceCategories.regulated })
    .from(professionalServices)
    .innerJoin(
      marketplaceServiceCategories,
      eq(marketplaceServiceCategories.id, professionalServices.categoryId),
    )
    .where(
      and(
        eq(professionalServices.id, serviceId),
        eq(professionalServices.professionalProfileId, me),
      ),
    );
  if (!row) throw new AppError("NOT_FOUND", "Anúncio não encontrado.");
  if (on && !row.service.sponsoredAt) {
    if (row.regulated) {
      throw new AppError("CONFLICT", "Serviço de advocacia não pode ter destaque pago.");
    }
    const { sponsoredSlots } = await sellerPerks(db, me);
    const [used] = await db
      .select({ value: count() })
      .from(professionalServices)
      .where(
        and(
          eq(professionalServices.professionalProfileId, me),
          isNotNull(professionalServices.sponsoredAt),
        ),
      );
    if ((used?.value ?? 0) >= sponsoredSlots) {
      throw new AppError(
        "PLAN_LIMIT_REACHED",
        sponsoredSlots
          ? `Sua assinatura inclui ${sponsoredSlots} destaque(s). Tire um para pôr outro.`
          : "Contrate o Destaque patrocinado em Assinatura.",
      );
    }
  }
  await db
    .update(professionalServices)
    .set({ sponsoredAt: on ? (row.service.sponsoredAt ?? new Date()) : null })
    .where(eq(professionalServices.id, serviceId));
  return sellerProfile(db, account);
}

/** Desempenho dos anúncios nos últimos 30 dias. */
export async function sellerPerformance(db: AppDatabase, account: SessionAccount) {
  const me = account.user.id;
  if (!(await sellerPerks(db, me)).pro) {
    throw new AppError("PLAN_LIMIT_REACHED", "O desempenho faz parte do Marketplace Profissional.");
  }
  const since = new Date(Date.now() - 30 * 86_400_000);
  const rows = await db
    .select({
      id: professionalServices.id,
      title: professionalServices.title,
      views: sql<number>`coalesce((select sum(v.views) from marketplace_service_views v where v.service_id = ${professionalServices.id} and v.day >= ${since.toISOString().slice(0, 10)}::date), 0)::int`,
      favorites: sql<number>`(select count(*) from marketplace_favorites f where f.service_id = ${professionalServices.id})::int`,
      quotes: sql<number>`(select count(*) from marketplace_requests r where r.service_id = ${professionalServices.id} and r.created_at >= ${since.toISOString()}::timestamptz)::int`,
    })
    .from(professionalServices)
    .where(eq(professionalServices.professionalProfileId, me))
    .orderBy(desc(professionalServices.createdAt));
  return { days: 30, items: rows };
}

export async function publicOffer(
  db: AppDatabase,
  account: SessionAccount | null,
  serviceId: string,
) {
  const [row] = await db
    .select({
      service: professionalServices,
      category: marketplaceServiceCategories,
      lawyer: lawyerProfiles,
    })
    .from(professionalServices)
    .innerJoin(
      marketplaceServiceCategories,
      eq(marketplaceServiceCategories.id, professionalServices.categoryId),
    )
    .innerJoin(
      lawyerProfiles,
      eq(lawyerProfiles.userId, professionalServices.professionalProfileId),
    )
    .where(
      and(
        eq(professionalServices.id, serviceId),
        eq(professionalServices.active, true),
        isNull(professionalServices.hiddenReason),
        eq(lawyerProfiles.marketplaceEnabled, true),
        eq(lawyerProfiles.marketplaceStatus, "active"),
      ),
    );
  if (!row) throw new AppError("NOT_FOUND", "Esta oferta não está disponível.");
  const { service, category, lawyer } = row;
  const [visible, reviews, favorite, settings] = await Promise.all([
    pricesVisible(db, category.id),
    db
      .select({
        id: serviceReviews.id,
        rating: serviceReviews.rating,
        comment: serviceReviews.comment,
        createdAt: serviceReviews.createdAt,
        name: profiles.displayName,
      })
      .from(serviceReviews)
      .leftJoin(profiles, eq(profiles.userId, serviceReviews.reviewerUserId))
      .where(
        and(
          eq(serviceReviews.professionalProfileId, lawyer.userId),
          eq(serviceReviews.status, "published"),
        ),
      )
      .orderBy(desc(serviceReviews.createdAt))
      .limit(20),
    account
      ? db.query.marketplaceFavorites.findFirst({
          where: and(
            eq(marketplaceFavorites.userId, account.user.id),
            eq(marketplaceFavorites.serviceId, serviceId),
          ),
        })
      : null,
    commercialSettings(db),
  ]);
  if (account?.user.id !== lawyer.userId) await countView(db, service.id);
  return {
    id: service.id,
    title: service.title,
    description: service.description,
    kind: service.kind,
    deliveryMode: service.deliveryMode,
    city: service.city,
    state: service.state,
    estimatedDuration: service.estimatedDuration,
    imageMediaId: service.imageMediaId,
    priceHidden: !visible,
    pricingModel: visible ? service.pricingModel : "quote_required",
    priceCents: visible ? (service.basePriceCents ?? service.minPriceCents) : null,
    /** Compra direta só com preço fechado e fora da advocacia. */
    canBuyNow: visible && service.pricingModel === "fixed" && (service.basePriceCents ?? 0) > 0,
    category: { id: category.id, name: category.name, regulated: category.regulated },
    professional: {
      userId: lawyer.userId,
      name: lawyer.professionalName,
      headline: lawyer.marketplaceHeadline,
      description: lawyer.marketplaceDescription,
      oab: lawyer.oabNumber && lawyer.oabUf ? `OAB/${lawyer.oabUf} ${lawyer.oabNumber}` : null,
      verified: lawyer.oabVerificationStatus === "verified",
    },
    reviews: reviews.map(({ name, createdAt, ...item }) => ({
      ...item,
      // Só o primeiro nome: a avaliação é pública.
      author: name?.split(" ")[0] ?? "Cliente",
      createdAt: createdAt.toISOString(),
    })),
    averageRating: reviews.length
      ? reviews.reduce((sum, item) => sum + item.rating, 0) / reviews.length
      : null,
    favorite: Boolean(favorite),
    policy: settings.marketplacePolicy,
  };
}

export async function toggleFavorite(
  db: AppDatabase,
  account: SessionAccount,
  serviceId: string,
  on: boolean,
) {
  if (on) {
    await publicOffer(db, account, serviceId);
    await db
      .insert(marketplaceFavorites)
      .values({ userId: account.user.id, serviceId })
      .onConflictDoNothing();
  } else {
    await db
      .delete(marketplaceFavorites)
      .where(
        and(
          eq(marketplaceFavorites.userId, account.user.id),
          eq(marketplaceFavorites.serviceId, serviceId),
        ),
      );
  }
  return { favorite: on };
}

/** Perfil de quem vende. Nasce do cadastro de parceiro e só aparece com a OAB conferida. */
export async function sellerProfile(db: AppDatabase, account: SessionAccount) {
  const [profile, partner, services, perks] = await Promise.all([
    db.query.lawyerProfiles.findFirst({ where: eq(lawyerProfiles.userId, account.user.id) }),
    db.query.partnerAccounts.findFirst({ where: eq(partnerAccounts.userId, account.user.id) }),
    db.query.professionalServices.findMany({
      where: eq(professionalServices.professionalProfileId, account.user.id),
      orderBy: desc(professionalServices.createdAt),
    }),
    sellerPerks(db, account.user.id),
  ]);
  return {
    /** none: falta o cadastro de parceiro. */
    status: profile?.marketplaceEnabled
      ? profile.marketplaceStatus
      : partner || profile
        ? "draft"
        : "none",
    verified: profile?.oabVerificationStatus === "verified",
    headline: profile?.marketplaceHeadline ?? "",
    description: profile?.marketplaceDescription ?? "",
    ...perks,
    services: services.map((row) => ({
      id: row.id,
      categoryId: row.categoryId,
      title: row.title,
      description: row.description,
      kind: row.kind,
      deliveryMode: row.deliveryMode,
      pricingModel: row.pricingModel,
      basePriceCents: row.basePriceCents,
      estimatedDuration: row.estimatedDuration,
      city: row.city,
      state: row.state,
      imageMediaId: row.imageMediaId,
      hasFile: row.fileMediaId !== null,
      active: row.active,
      hiddenReason: row.hiddenReason,
      sponsored: row.sponsoredAt !== null,
    })),
  };
}

export async function saveSellerProfile(
  db: AppDatabase,
  account: SessionAccount,
  input: { headline: string; description: string; selling: boolean },
) {
  const me = account.user.id;
  const [profile, partner] = await Promise.all([
    db.query.lawyerProfiles.findFirst({ where: eq(lawyerProfiles.userId, me) }),
    db.query.partnerAccounts.findFirst({ where: eq(partnerAccounts.userId, me) }),
  ]);
  if (!profile && !partner) {
    throw new AppError("CONFLICT", "Faça primeiro o cadastro de parceiro, com a sua OAB.");
  }
  if (profile?.marketplaceStatus === "suspended") {
    throw new AppError("AUTHORIZATION_ERROR", "Seu perfil foi suspenso. Fale com o atendimento.");
  }
  const verified = profile?.oabVerificationStatus === "verified" || partner?.status === "approved";
  const values = {
    marketplaceHeadline: input.headline || null,
    marketplaceDescription: input.description || null,
    marketplaceEnabled: input.selling,
    marketplaceStatus: input.selling ? (verified ? "active" : "pending") : "draft",
    ...(verified ? { oabVerificationStatus: "verified" as const } : {}),
    updatedAt: new Date(),
  };
  await db
    .insert(lawyerProfiles)
    .values({
      userId: me,
      professionalName: partner?.professionalName ?? account.user.displayName,
      oabNumber: partner?.oabNumber ?? null,
      oabUf: partner?.oabState ?? null,
      ...values,
    })
    .onConflictDoUpdate({ target: lawyerProfiles.userId, set: values });
  return sellerProfile(db, account);
}
