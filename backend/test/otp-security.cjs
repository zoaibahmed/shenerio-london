const assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  fs = require("node:fs"),
  path = require("node:path"),
  m = require("mongoose");
const base = process.env.QA_API_URL || "http://localhost:4001/api/v1",
  uri = process.env.MONGODB_URI;
const hash = (s) => crypto.createHash("sha256").update(s).digest("hex");
async function call(url, body, token, method = "POST") {
  const r = await fetch(base + url, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json() };
}
const codeFor = (c) => {
  const raw = fs.readFileSync(
    path.resolve(
      __dirname,
      "../../tmp/auth-test-mail",
      hash(c.challengeId) + ".eml",
    ),
    "utf8",
  );
  return raw.match(/Your verification code is: (\d{6})/)[1];
};
(async () => {
  assert.ok(uri?.startsWith("mongodb://127.0.0.1"));
  assert.equal(
    (await fetch(base + "/health").then((r) => r.json())).isolatedTest,
    true,
  );
  await m.connect(uri);
  const users = [];
  async function begin() {
    const email = "security-" + crypto.randomUUID() + "@example.invalid",
      password = crypto.randomBytes(18).toString("hex"),
      r = await call("/auth/register", {
        email,
        password,
        name: "Synthetic security QA",
      });
    assert.equal(r.status, 201);
    assert.ok(r.body.challengeId);
    assert.equal(r.body.access_token, undefined);
    users.push(email);
    return { email, password, challenge: r.body, code: codeFor(r.body) };
  }
  try {
    const first = await begin(),
      record = await m.connection
        .collection("otp_challenges")
        .findOne({ tokenHash: hash(first.challenge.challengeId) });
    assert.equal(record.code, undefined);
    assert.equal(record.codeHash.length, 64);
    assert.equal((await call("/users/me", null, undefined, "GET")).status, 401);
    const wrong = first.code === "000000" ? "111111" : "000000";
    assert.equal(
      (
        await call("/auth/otp/verify", {
          challengeId: first.challenge.challengeId,
          code: wrong,
        })
      ).status,
      400,
    );
    const verified = await call("/auth/otp/verify", {
      challengeId: first.challenge.challengeId,
      code: first.code,
    });
    assert.ok(verified.body.access_token);
    assert.equal(
      (
        await call("/auth/otp/verify", {
          challengeId: first.challenge.challengeId,
          code: first.code,
        })
      ).status,
      400,
    );
    const profile = await call(
      "/users/me",
      null,
      verified.body.access_token,
      "GET",
    );
    assert.equal(profile.body.email, first.email);
    assert.ok(profile.body.emailVerifiedAt);
    const locked = await begin();
    for (let i = 0; i < 5; i++)
      assert.equal(
        (
          await call("/auth/otp/verify", {
            challengeId: locked.challenge.challengeId,
            code: locked.code === "000000" ? "111111" : "000000",
          })
        ).status,
        400,
      );
    assert.equal(
      (
        await call("/auth/otp/verify", {
          challengeId: locked.challenge.challengeId,
          code: locked.code,
        })
      ).status,
      400,
    );
    const expired = await begin();
    await m.connection
      .collection("otp_challenges")
      .updateOne(
        { tokenHash: hash(expired.challenge.challengeId) },
        { $set: { expiresAt: new Date(Date.now() - 60000) } },
      );
    assert.equal(
      (
        await call("/auth/otp/verify", {
          challengeId: expired.challenge.challengeId,
          code: expired.code,
        })
      ).status,
      400,
    );
    const resend = await begin();
    assert.equal(
      (
        await call("/auth/otp/resend", {
          challengeId: resend.challenge.challengeId,
        })
      ).status,
      429,
    );
    const resendRecord = await m.connection
      .collection("otp_challenges")
      .findOne({ tokenHash: hash(resend.challenge.challengeId) });
    await m.connection
      .collection("otp_controls")
      .updateOne(
        { _id: resendRecord.key },
        { $set: { nextAllowedAt: new Date(0) } },
      );
    assert.equal(
      (
        await call("/auth/otp/resend", {
          challengeId: resend.challenge.challengeId,
        })
      ).status,
      201,
    );
    assert.equal(
      (
        await call("/auth/otp/verify", {
          challengeId: resend.challenge.challengeId,
          code: resend.code,
        })
      ).status,
      400,
    );
    assert.ok(
      (
        await call("/auth/otp/verify", {
          challengeId: resend.challenge.challengeId,
          code: codeFor(resend.challenge),
        })
      ).body.access_token,
    );
    const concurrent = await begin();
    const attempts = await Promise.all([
      call("/auth/otp/verify", {
        challengeId: concurrent.challenge.challengeId,
        code: concurrent.code,
      }),
      call("/auth/otp/verify", {
        challengeId: concurrent.challenge.challengeId,
        code: concurrent.code,
      }),
    ]);
    assert.deepEqual(attempts.map((r) => r.status).sort(), [201, 400]);
    assert.equal(
      (await call("/admin/analytics", null, verified.body.access_token, "GET"))
        .status,
      403,
    );
    await call("/auth/logout", {}, verified.body.access_token);
    assert.equal(
      (await call("/users/me", null, verified.body.access_token, "GET")).status,
      401,
    );
    const u = await m.connection
        .collection("users")
        .findOne({ email: first.email }),
      legacy = crypto.randomBytes(32).toString("hex");
    await m.connection
      .collection("sessions")
      .insertOne({
        token: hash(legacy),
        userId: String(u._id),
        expiresAt: new Date(Date.now() + 60000),
      });
    assert.equal((await call("/users/me", null, legacy, "GET")).status, 401);
    assert.equal(
      (
        await call("/auth/login", {
          email: "missing@example.invalid",
          password: "incorrect password",
        })
      ).status,
      (
        await call("/auth/login", {
          email: first.email,
          password: "incorrect password",
        })
      ).status,
    );
    assert.equal(
      (
        await call("/auth/register", {
          email: "role@example.invalid",
          password: "secure password 12345",
          role: "SUPER_ADMIN",
        })
      ).status,
      400,
    );
    const duplicate = await call("/auth/register", {
      email: first.email,
      password: "wrong registered password",
    });
    assert.equal(duplicate.status, 201);
    assert.ok(duplicate.body.challengeId);
    assert.equal(fs.existsSync(path.resolve(__dirname,"../../tmp/auth-test-mail",hash(duplicate.body.challengeId)+".eml")), false);
    assert.equal((await call("/auth/otp/verify",{challengeId:duplicate.body.challengeId,code:"000000"})).status,400);
    assert.equal(
      (
        await m.connection
          .collection("users")
          .find({ email: first.email })
          .toArray()
      ).length,
      1,
    );
    const resetCase=await begin();await call('/auth/password-reset/request',{email:resetCase.email});const resetToken=await require('./reset-mail-helper.cjs').resetToken(m.connection,resetCase.email);assert.equal((await call('/auth/password-reset/confirm',{token:resetToken,password:'new synthetic password 12345'})).status,201);assert.equal((await call('/auth/otp/verify',{challengeId:resetCase.challenge.challengeId,code:resetCase.code})).status,400);assert.equal((await call('/auth/otp/resend',{challengeId:resetCase.challenge.challengeId})).status,400);
    const {
      VerificationMailService,
    } = require("../dist/auth/verification-mail.service");
    process.env.QA_DATASET = "true";
    process.env.NODE_ENV = "development";
    process.env.OTP_MAIL_TRANSPORT = "isolated-test";
    assert.throws(() =>
      new VerificationMailService({ host: "atlas.invalid" }).assertConfigured(),
    );
    process.env.OTP_MAIL_TRANSPORT = "smtp";
    Object.assign(process.env, {
      SMTP_HOST: "127.0.0.1",
      SMTP_PORT: "1",
      SMTP_SECURE: "false",
      SMTP_USER: "synthetic",
      SMTP_APP_PASSWORD: "synthetic",
      SMTP_FROM_EMAIL: "test@example.invalid",
    });
    await assert.rejects(
      () =>
        new VerificationMailService(m.connection).send(
          "test@example.invalid",
          "123456",
          10,
          "synthetic",
        ),
      /could not be sent/,
    );
    console.log(
      "PASS OTP challenge-only credentials, hash storage, correct/incorrect/expired/reused/locked/resend codes, concurrent single consumption, email verification, roles, logout/legacy rejection, enumeration responses, isolated-transport guard and SMTP failure",
    );
  } finally {
    for (const email of users) {
      const u = await m.connection.collection("users").findOne({ email });
      if (u) {
        await m.connection
          .collection("sessions")
          .deleteMany({ userId: String(u._id) });
        await m.connection.collection("users").deleteOne({ _id: u._id });
      }
    }
    await m.disconnect();
  }
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
