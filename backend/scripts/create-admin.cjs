require("dotenv").config();
const mongoose = require("mongoose"),
  bcrypt = require("bcrypt");
(async () => {
  const email = process.env.INITIAL_ADMIN_EMAIL,
    password = process.env.INITIAL_ADMIN_PASSWORD;
  if (!email || !password || password.length < 16)
    throw Error(
      "Set INITIAL_ADMIN_EMAIL and a password of at least 16 characters in the local environment.",
    );
  let dbName="shenario";
  if(process.env.NODE_ENV==='production'){
    const {assertProductionConfiguration,assertProductionRelease}=require('../dist/production-configuration.js');
    assertProductionConfiguration(process.env);
    assertProductionRelease(process.env);
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||/\.(?:invalid|test|example|local)$/i.test(email)||Buffer.byteLength(password)>72)
      throw Error('Production requires the approved owner email and a supported password.');
    dbName='shenerio_production';
  }else if(process.env.SHENERIO_CLIENT_REVIEW==="true"){
    const {assertClientReviewConfiguration,clientReviewDatabase}=require("../dist/client-review.js");
    assertClientReviewConfiguration(process.env);
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||/\.(?:invalid|test|example|local)$/i.test(email)||Buffer.byteLength(password)>72)
      throw Error("Client review requires the owner's actual email and a supported password.");
    dbName=clientReviewDatabase;
  }else if(process.env.SHENERIO_HOSTED_TEST==="true"){
    const {assertHostedTestConfiguration,hostedTestDatabase}=require("../dist/hosted-test.js");
    assertHostedTestConfiguration(process.env);
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||/\.(?:invalid|test|example|local)$/i.test(email)||Buffer.byteLength(password)>72)
      throw Error("The hosted test store requires a real owner mailbox for sign-in codes and a supported password.");
    dbName=hostedTestDatabase;
  }
  await mongoose.connect(process.env.MONGODB_URI, { dbName });
  const users = mongoose.connection.collection("users");
  if (await users.findOne({ role: { $in: ["ADMIN", "SUPER_ADMIN"] } }))
    throw Error("Initial administrator already exists. Use staff management.");
  if (await users.findOne({ email: email.toLowerCase() }))
    throw Error("Email already belongs to an existing account.");
  await users.insertOne({
    email: email.toLowerCase(),
    password: await bcrypt.hash(password, 12),
    name: "Store administrator",
    role: "SUPER_ADMIN",
    createdAt: new Date(),
  });
  console.log(
    "Initial administrator created. Remove setup credentials from your environment.",
  );
})()
  .catch(() => {
    console.error(
      "Administrator setup failed. Check local configuration or existing administrator.",
    );
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
