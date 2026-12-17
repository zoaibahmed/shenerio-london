require("dotenv").config();
const m = require("mongoose"),
  bcrypt = require("bcrypt"),
  nodemailer = require("nodemailer"),
  crypto = require("node:crypto");
(async () => {
  if (process.env.NODE_ENV === "production") {
    const {assertProductionConfiguration,assertProductionRelease}=require("../dist/production-configuration");
    assertProductionConfiguration(process.env);
    assertProductionRelease(process.env);
  }
  const email = process.env.RECOVERY_ADMIN_EMAIL;
  if (!email)
    throw Error("Set RECOVERY_ADMIN_EMAIL privately in the environment.");
  if (
    !process.env.SMTP_HOST ||
    !process.env.SMTP_USER ||
    !process.env.SMTP_APP_PASSWORD ||
    !process.env.SMTP_FROM_EMAIL
  )
    throw Error(
      "Configure SMTP first. Recovery does not bypass email verification.",
    );
  const secure = process.env.SMTP_SECURE === "true",
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure,
      requireTLS: !secure,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_APP_PASSWORD,
      },
      tls: { minVersion: "TLSv1.2", rejectUnauthorized: true },
      logger: false,
      debug: false,
      connectionTimeout: 10000,
    });
  await transport.verify();
  transport.close();
  const dbName = process.env.NODE_ENV === "production" ? "shenerio_production"
    : process.env.SHENERIO_CLIENT_REVIEW === "true" ? "shenerio_client_review" : "shenario";
  await m.connect(process.env.MONGODB_URI, { dbName });
  const user = await m.connection
    .collection("users")
    .findOne({
      email: email.trim().toLowerCase(),
      role: { $in: ["SUPER_ADMIN", "ADMIN"] },
    });
  if (!user) throw Error("Authorised administrator not found.");
  const replacementEmail = process.env.RECOVERY_ADMIN_NEW_EMAIL?.trim().toLowerCase();
  const replacementPassword = process.env.RECOVERY_ADMIN_NEW_PASSWORD;
  if (replacementEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replacementEmail)) throw Error("Provide a verified replacement email.");
  if (replacementPassword && (replacementPassword.length < 16 || Buffer.byteLength(replacementPassword,"utf8") > 72)) throw Error("Provide a strong replacement password.");
  const password = replacementPassword ? await bcrypt.hash(replacementPassword,12) : undefined;
  const session = await m.startSession();
  try { await session.withTransaction(async () => {
  const id = String(user._id),
    key = crypto
      .createHmac("sha256", process.env.OTP_SECRET || process.env.JWT_SECRET)
      .update("email:" + user.email)
      .digest("hex");
  await m.connection.collection("users").updateOne({_id:user._id,role:user.role},{
    $inc:{accessRevision:1},
    ...(replacementEmail||password?{$set:{...(replacementEmail?{email:replacementEmail}:{}),...(password?{password,passwordChangedAt:new Date()}:{} )},$unset:{emailVerifiedAt:""}}:{}),
  },{session});
  await m.connection
    .collection("otp_challenges")
    .updateMany(
      {
        userId: id,
        status: { $in: ["sent", "pending", "locked", "delivery_failed"] },
      },
      { $set: { status: "cancelled" }, $unset:{codeHash:""} }, {session},
    );
  await m.connection.collection("otp_controls").deleteOne({ _id: key },{session});
  await m.connection.collection("sessions").deleteMany({ userId: id },{session});
  await m.connection.collection("staff_presence").deleteOne({ staffId: id },{session});
  await m.connection
    .collection("auth_audit")
    .insertOne({
      action: "operator_auth_recovery",
      actor: id,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 30 * 86400000),
    },{session});
  }); } finally { await session.endSession(); }
  console.log(
    "SMTP connection verified; stale challenges and sessions revoked. Sign in through the website and complete a fresh email code. No OTP bypass was enabled.",
  );
})()
  .catch(() => {
    console.error(
      "Recovery could not complete. Check the private SMTP settings, database access and administrator email. No OTP bypass was enabled.",
    );
    process.exitCode = 1;
  })
  .finally(() => m.disconnect());
