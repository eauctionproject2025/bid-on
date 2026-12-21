import bcrypt from "bcryptjs";
import { prisma } from "./prisma";

/**
 * Academic demo seed, run only when SEED_DEMO=true.
 * Idempotent: upserts categories + demo accounts, and ensures at least
 * one live auction exists so a fresh database is presentable immediately.
 * Disable SEED_DEMO (or rotate demo passwords) before any real launch.
 */
export async function seedDemoIfEnabled(): Promise<void> {
  if (process.env.SEED_DEMO !== "true") return;

  const categories = [
    { name: "Electronics", slug: "electronics" },
    { name: "Fashion", slug: "fashion" },
    { name: "Home & Living", slug: "home-living" },
    { name: "Vehicles", slug: "vehicles" },
    { name: "Art & Collectibles", slug: "art-collectibles" },
    { name: "Sports", slug: "sports" },
    { name: "Books", slug: "books" },
    { name: "Others", slug: "others" },
  ];
  for (const c of categories) {
    await prisma.category.upsert({
      where: { slug: c.slug },
      update: { name: c.name },
      create: c,
    });
  }

  const passwordHash = await bcrypt.hash(
    process.env.DEMO_PASSWORD || "Password1",
    12
  );
  const verifiedProfile = {
    kycStatus: "approved" as const,
    kycDocumentType: "nid",
    kycDocumentNumber: "1234567890",
    kycSubmittedAt: new Date(),
    kycReviewedAt: new Date(),
    bankStatus: "approved" as const,
    bankName: "Demo Bank",
    bankAccountNumber: "0123456789",
    bankBranch: "Gulshan",
    bankSubmittedAt: new Date(),
    bankReviewedAt: new Date(),
  };

  await prisma.user.upsert({
    where: { email: "admin@bidon.local" },
    update: {},
    create: {
      name: "Admin",
      email: "admin@bidon.local",
      passwordHash,
      role: "admin",
      verified: true,
    },
  });
  const seller = await prisma.user.upsert({
    where: { email: "seller@bidon.local" },
    update: {
      ...verifiedProfile,
      kycFullName: "Demo Seller",
      bankAccountName: "Demo Seller",
    },
    create: {
      name: "Demo Seller",
      email: "seller@bidon.local",
      passwordHash,
      role: "seller",
      verified: true,
      ...verifiedProfile,
      kycFullName: "Demo Seller",
      bankAccountName: "Demo Seller",
    },
  });
  await prisma.user.upsert({
    where: { email: "buyer@bidon.local" },
    update: {
      ...verifiedProfile,
      kycFullName: "Demo Buyer",
      bankAccountName: "Demo Buyer",
    },
    create: {
      name: "Demo Buyer",
      email: "buyer@bidon.local",
      passwordHash,
      role: "buyer",
      verified: true,
      ...verifiedProfile,
      kycFullName: "Demo Buyer",
      bankAccountName: "Demo Buyer",
    },
  });

  const liveCount = await prisma.auction.count({
    where: { status: "live", endsAt: { gt: new Date() } },
  });
  if (liveCount === 0) {
    const electronics = await prisma.category.findUniqueOrThrow({
      where: { slug: "electronics" },
    });
    const fashion = await prisma.category.findUniqueOrThrow({
      where: { slug: "fashion" },
    });
    await prisma.auction.createMany({
      data: [
        {
          sellerId: seller.id,
          categoryId: electronics.id,
          title: "Vintage Mechanical Watch",
          description:
            "A classic mechanical watch in excellent condition. Perfect for collectors. Starting bid open now.",
          images: [
            "https://images.unsplash.com/photo-1524592094714-0f0654e20314?w=800",
          ],
          startPrice: 5000,
          reservePrice: 8000,
          maxPriceCap: 100000,
          minBidIncrement: 100,
          currentBid: 0,
          status: "live",
          startsAt: new Date(),
          endsAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
        {
          sellerId: seller.id,
          categoryId: electronics.id,
          title: "Wireless Noise-Cancelling Headphones",
          description:
            "Premium over-ear headphones with active noise cancellation and 30-hour battery life.",
          images: [
            "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=800",
          ],
          startPrice: 2500,
          minBidIncrement: 50,
          currentBid: 0,
          status: "live",
          startsAt: new Date(),
          endsAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
        },
        {
          sellerId: seller.id,
          categoryId: fashion.id,
          title: "Handcrafted Leather Bag",
          description:
            "Full-grain leather bag, handcrafted in Bangladesh. Admin-approved demo lot.",
          images: [
            "https://images.unsplash.com/photo-1548036328-c9fa89d128fa?w=800",
          ],
          startPrice: 3500,
          minBidIncrement: 100,
          currentBid: 0,
          status: "live",
          startsAt: new Date(),
          endsAt: new Date(Date.now() + 6 * 24 * 60 * 60 * 1000),
        },
      ],
    });
  }
  console.log("Demo seed complete (SEED_DEMO=true).");
}
