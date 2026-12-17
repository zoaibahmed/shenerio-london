import { getConnectionToken } from "@nestjs/mongoose";
import "reflect-metadata";
import { ApiErrorsFilter } from "./api-errors.filter";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module";
import { ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { localOwnerLoginEnabled } from "./auth/local-owner-login";
import { clientReviewEnabled } from "./client-review";
import { browserSessionMiddleware, cookieSessions, loopbackAddress } from './auth/browser-session';
import { hostedTestEnabled } from "./hosted-test";

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  const configService = app.get(ConfigService);
  if (process.env.STRIPE_LOOPBACK_HTTPS_PROXY==='true') app.getHttpAdapter().getInstance().set('trust proxy',loopbackAddress);
  app.useGlobalFilters(new ApiErrorsFilter(app.get(getConnectionToken())));

  // Global pipes
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }),
  );

  // Security middlewares
  app.use(helmet());
  app.use('/api/v1/auth', (_request: unknown, response: { setHeader: (name: string, value: string) => void }, next: () => void) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  if(!cookieSessions())app.enableCors({
    origin: configService.get("FRONTEND_ORIGIN") || "http://localhost:3000",
    credentials: true,
  });
  app.use(browserSessionMiddleware);
  app.use(
    "/api/v1/guest-orders",
    rateLimit({ windowMs:60_000, max:30, message:{message:"Too many order lookups. Please wait before trying again."} }),
  );
  app.use(
    "/api/v1/auth",
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: Number(configService.get("AUTH_RATE_LIMIT_MAX") || 30),
      message: {
        message: "Too many sign-in attempts. Please wait before trying again.",
      },
    }),
  );
  app.setGlobalPrefix("api/v1");
  app.use(
    rateLimit({
      windowMs: 60 * 1000,
      max: Number(configService.get("RATE_LIMIT_MAX") || 300),
    }),
  );

  if(process.env.NODE_ENV!=='production'){
    const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle("SHENERIO Commerce API")
      .setVersion("1.0")
      .addBearerAuth()
      .build(),
  );
    SwaggerModule.setup("api/docs", app, document);
  }
  app.enableShutdownHooks();
  const port = configService.get<number>("PORT") || 4000;
  const loopbackOnly = hostedTestEnabled()
    // Hosted test: bind to loopback behind a local HTTPS proxy (VPS); otherwise the Cloudflare gateway secret is verified.
    ? configService.get("STRIPE_LOOPBACK_HTTPS_PROXY") === "true"
    : clientReviewEnabled() || localOwnerLoginEnabled() || configService.get("QA_DATASET") === "true" || configService.get("STRIPE_LOOPBACK_HTTPS_PROXY") === "true";
  if (loopbackOnly) await app.listen(port, "127.0.0.1");
  else await app.listen(port);
  console.log(`🚀 Backend listening on http://localhost:${port}`);
}
bootstrap();
