import { Injectable, ServiceUnavailableException } from "@nestjs/common";
import { InjectConnection } from "@nestjs/mongoose";
import { Connection } from "mongoose";
import nodemailer from "nodemailer";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { clientReviewMailAllowed } from "../client-review";

@Injectable()
export class VerificationMailService {
  constructor(@InjectConnection() private db: Connection) {}
  isolated() {
    return (
      process.env.QA_DATASET === "true" &&
      process.env.NODE_ENV !== "production" &&
      ["127.0.0.1", "localhost"].includes(this.db.host)
    );
  }
  assertConfigured() {
    if(!clientReviewMailAllowed())throw new ServiceUnavailableException('Email delivery is awaiting approval for client review.');
    if (process.env.OTP_MAIL_TRANSPORT === "isolated-test") {
      if (!this.isolated())
        throw new ServiceUnavailableException(
          "Test email transport is restricted to the isolated database.",
        );
      return;
    }
    if (
      !process.env.SMTP_HOST ||
      !process.env.SMTP_USER ||
      !process.env.SMTP_APP_PASSWORD ||
      !process.env.SMTP_FROM_EMAIL
    )
      throw new ServiceUnavailableException(
        "Email verification is not configured yet. Please contact Customer Care.",
      );
    if (
      !["true", "false"].includes(process.env.SMTP_SECURE || "") ||
      !Number.isInteger(Number(process.env.SMTP_PORT)) ||
      Number(process.env.SMTP_PORT) < 1
    )
      throw new ServiceUnavailableException(
        "Email verification is temporarily unavailable.",
      );
  }
  template(code: string, minutes: number) {
    return {
      subject: "Your SHENERIO verification code",
      text: `SHENERIO LONDON\n\nYour verification code is: ${code}\n\nThis code expires in ${minutes} minutes. Never share it with anyone, including support staff. If you did not request this code, you can ignore this email.\n\nAdvanced skincare. Refined by design.`,
      html: `<div style="background:#fbf8f2;padding:40px 20px;color:#332d27;font-family:Arial,sans-serif"><div style="max-width:480px;margin:auto"><p style="font-family:Georgia,serif;font-size:28px;letter-spacing:5px">SHENERIO</p><p style="font-size:10px;letter-spacing:4px">LONDON</p><h1 style="font-family:Georgia,serif;font-size:29px;font-weight:400;margin-top:42px">Verify your email.</h1><p style="font-size:15px;line-height:1.8">Your verification code is:</p><p style="font-size:32px;letter-spacing:8px;padding:24px;background:#fff;border:1px solid #e7ddd1;border-radius:12px">${code}</p><p style="font-size:13px;line-height:1.8">This code expires in ${minutes} minutes. Never share it with anyone, including support staff. If you did not request this code, you can ignore this email.</p><p style="font-size:11px;margin-top:35px">Advanced skincare. Refined by design.</p></div></div>`,
    };
  }
  async send(email: string, code: string, minutes: number, challenge: string) {
    return this.deliver(email,this.template(code,minutes),challenge);
  }
  async sendPasswordReset(email:string,url:string,minutes:number,deliveryId:string){
    const safe=url.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
    return this.deliver(email,{
      subject:'Reset your SHENERIO password',
      text:`SHENERIO LONDON\n\nReset your password using this secure link:\n${url}\n\nThis link expires in ${minutes} minutes and can be used once. Use only the most recent reset email. If you did not request this, ignore this email. Your password has not changed.\n\nAdvanced skincare. Refined by design.`,
      html:`<div style="background:#fbf8f2;padding:40px 20px;color:#332d27;font-family:Arial,sans-serif"><div style="max-width:480px;margin:auto"><p style="font-family:Georgia,serif;font-size:28px;letter-spacing:5px">SHENERIO</p><p style="font-size:10px;letter-spacing:4px">LONDON</p><h1 style="font-family:Georgia,serif;font-size:29px;font-weight:400;margin-top:42px">A fresh start.</h1><p style="font-size:15px;line-height:1.8">Choose a new password using your secure link.</p><p style="margin:30px 0"><a href="${safe}" style="display:inline-block;background:#38302a;color:#fff;text-decoration:none;padding:16px 24px;border-radius:9px">Reset your password</a></p><p style="font-size:13px;line-height:1.8">This link expires in ${minutes} minutes and can be used once. Use only the most recent reset email. If you did not request this, ignore this email. Your password has not changed.</p><p style="font-size:11px;margin-top:35px">Advanced skincare. Refined by design.</p></div></div>`
    },deliveryId);
  }
  async sendStaffInvitation(email: string, url: string, hours: number, deliveryId: string) {
    const safe = url.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
    return this.deliver(email, {
      subject: 'Set up your SHENERIO staff account',
      text: 'An owner has requested staff access for this address. Choose your password using this one-time link within ' + hours + ' hours:\n' + url + '\n\nThe next sign-in requires an email verification code. If you weren’t expecting this email, contact your store owner.',
      html: '<div lang="en" style="max-width:480px;margin:auto;background:#fbf8f2;padding:32px;color:#332d27;font:16px/1.6 Arial,sans-serif"><h1 style="font:28px Georgia,serif">Set up your SHENERIO staff account</h1><p>An owner has requested staff access for this address. The link expires in ' + hours + ' hours and can be used once.</p><p><a style="display:inline-block;background:#38272e;color:white;padding:12px 20px;border-radius:8px" href="' + safe + '">Choose your password</a></p><p>Your next sign-in also requires an email verification code. If you weren’t expecting this email, contact your store owner.</p></div>',
    }, deliveryId);
  }
  async deliver(email:string,content:{subject:string;text:string;html:string},challenge:string){
    this.assertConfigured();
    if (process.env.OTP_MAIL_TRANSPORT === "isolated-test") {
      const transport = nodemailer.createTransport({
        streamTransport: true,
        buffer: true,
        newline: "unix",
      });
      const message = await transport.sendMail({
        from: "SHENERIO London <test@example.invalid>",
        to: email,
        ...content,
      });
      const directory = resolve(__dirname, "../../../tmp/auth-test-mail");
      await mkdir(directory, { recursive: true });
      await writeFile(
        resolve(
          directory,
          createHash("sha256").update(challenge).digest("hex") + ".eml",
        ),
        message.message,
        { mode: 0o600 },
      );
      return;
    }
    const secure = process.env.SMTP_SECURE === "true";
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT),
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
      greetingTimeout: 10000,
      socketTimeout: 15000,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
    try {
      const result = await transport.sendMail({
        from: {
          name: process.env.SMTP_FROM_NAME || "SHENERIO London",
          address: process.env.SMTP_FROM_EMAIL!,
        },
        to: email,
        ...content,
      });
      if (!result.accepted?.length) throw Error("not accepted");
    } catch {
      throw new ServiceUnavailableException(
        "Your email could not be sent. Please try again later.",
      );
    } finally {
      transport.close();
    }
  }
}
