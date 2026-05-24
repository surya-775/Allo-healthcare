import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  console.log("🌱 Seeding database...");

  // Clean tables safely
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE "Reservation", "Inventory", "Product", "Warehouse"
    RESTART IDENTITY CASCADE;
  `);

  // Create warehouses
  const [chennai, mumbai, delhi] = await Promise.all([
    prisma.warehouse.create({
      data: {
        id: crypto.randomUUID(),
        name: "Chennai Hub",
        location: "Chennai, TN",
      },
    }),

    prisma.warehouse.create({
      data: {
        id: crypto.randomUUID(),
        name: "Mumbai Central",
        location: "Mumbai, MH",
      },
    }),

    prisma.warehouse.create({
      data: {
        id: crypto.randomUUID(),
        name: "Delhi North",
        location: "Delhi, DL",
      },
    }),
  ]);

  
  const [iphone, macbook, airpods, ipad, watch] =
    await Promise.all([
      prisma.product.create({
        data: {
          id: crypto.randomUUID(),
          name: "iPhone 16 Pro",
          description: "256GB - Desert Titanium",
          imageUrl:
            "/images/SAPPIP16PM256GDTUNLC_l.webp",
        },
      }),

      prisma.product.create({
        data: {
          id: crypto.randomUUID(),
          name: 'MacBook Pro 14"',
          description:
            "M4 Pro - 24GB RAM - 512GB SSD",
          imageUrl:
            "/images/111902_mbp14-silver2.png",
        },
      }),

      prisma.product.create({
        data: {
          id: crypto.randomUUID(),
          name: "AirPods Pro 2",
          description:
            "USB-C - Active Noise Cancellation",
          imageUrl:
            "/images/111851_sp880-airpods-Pro-2nd-gen.png",
        },
      }),

      prisma.product.create({
        data: {
          id: crypto.randomUUID(),
          name: "iPad Air M2",
          description:
            '11" - WiFi - 128GB - Blue',
          imageUrl:
            "/images/ipad-air-11-inch-m2.png",
        },
      }),

      prisma.product.create({
        data: {
          id: crypto.randomUUID(),
          name: "Apple Watch Ultra 2",
          description:
            "49mm Titanium - Ocean Band",
          imageUrl:
            "/images/shopping.webp",
        },
      }),
    ]);

  // Inventory
  const inventoryData = [
    // iPhone
    {
      id: crypto.randomUUID(),
      productId: iphone.id,
      warehouseId: chennai.id,
      totalUnits: 3,
      reservedUnits: 0,
    },
    {
      id: crypto.randomUUID(),
      productId: iphone.id,
      warehouseId: mumbai.id,
      totalUnits: 1,
      reservedUnits: 0,
    },
    {
      id: crypto.randomUUID(),
      productId: iphone.id,
      warehouseId: delhi.id,
      totalUnits: 5,
      reservedUnits: 0,
    },

    // MacBook
    {
      id: crypto.randomUUID(),
      productId: macbook.id,
      warehouseId: chennai.id,
      totalUnits: 2,
      reservedUnits: 0,
    },
    {
      id: crypto.randomUUID(),
      productId: macbook.id,
      warehouseId: mumbai.id,
      totalUnits: 4,
      reservedUnits: 0,
    },

    // AirPods
    {
      id: crypto.randomUUID(),
      productId: airpods.id,
      warehouseId: chennai.id,
      totalUnits: 8,
      reservedUnits: 0,
    },
    {
      id: crypto.randomUUID(),
      productId: airpods.id,
      warehouseId: delhi.id,
      totalUnits: 2,
      reservedUnits: 0,
    },
    {
      id: crypto.randomUUID(),
      productId: airpods.id,
      warehouseId: mumbai.id,
      totalUnits: 1,
      reservedUnits: 0,
    },

    // iPad
    {
      id: crypto.randomUUID(),
      productId: ipad.id,
      warehouseId: mumbai.id,
      totalUnits: 3,
      reservedUnits: 0,
    },
    {
      id: crypto.randomUUID(),
      productId: ipad.id,
      warehouseId: delhi.id,
      totalUnits: 6,
      reservedUnits: 0,
    },

    // Watch
    {
      id: crypto.randomUUID(),
      productId: watch.id,
      warehouseId: chennai.id,
      totalUnits: 1,
      reservedUnits: 0,
    },
    {
      id: crypto.randomUUID(),
      productId: watch.id,
      warehouseId: delhi.id,
      totalUnits: 2,
      reservedUnits: 0,
    },
  ];

  await prisma.inventory.createMany({
    data: inventoryData,
  });

  console.log("✅ Seed complete!");
  console.log(
    `Inserted 5 products, 3 warehouses, and ${inventoryData.length} inventory rows`
  );
}

main()
  .catch((e) => {
    console.error("❌ Seed failed:");
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });