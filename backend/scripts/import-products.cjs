async function importProducts(connection) {
  for (const p of [
    {
      legacyId: "serum",
      slug: "lumiclear-target-serum",
      name: "Lumiclear Target Serum",
      sku: "SH-LUM-SERUM",
      pricePence: 2490,
      image: "/assets/serum-main.jpeg",
    },
    {
      legacyId: "cream",
      slug: "lumiclear-radiance-cream",
      name: "Lumiclear Radiance Cream",
      sku: "SH-LUM-CREAM",
      pricePence: 2990,
      image: "/assets/cream-main.jpeg",
    },
  ])
    await connection
      .collection("products")
      .updateOne(
        { slug: p.slug },
        {
          $setOnInsert: {
            ...p,
            status: "published",
            stock: 0,
            reserved: 0,
            createdAt: new Date(),
          },
        },
        { upsert: true },
      );
}
module.exports = { importProducts };
if (require.main === module) {
  require("dotenv").config();
  const m = require("mongoose");
  (async () => {
    let dbName = "shenario";
    if (process.env.SHENERIO_HOSTED_TEST === "true") {
      const { assertHostedTestConfiguration, hostedTestDatabase } = require("../dist/hosted-test.js");
      assertHostedTestConfiguration(process.env);
      dbName = hostedTestDatabase;
    }
    await m.connect(process.env.MONGODB_URI, { dbName });
    await importProducts(m.connection);
    console.log("Official products imported with zero stock.");
  })()
  .catch(() => {
    console.error("Import failed");
    process.exitCode = 1;
  })
  .finally(() => m.disconnect());
}
