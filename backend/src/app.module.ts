import { APP_INTERCEPTOR } from "@nestjs/core";
import { TelemetryInterceptor } from "./commerce/telemetry.interceptor";
import { SupportController } from "./support/support.controller";
import { SupportTicketsController } from "./support/support-tickets.controller";
import { CommerceModule } from "./commerce/commerce.module";
import { HealthController } from "./health.controller";
import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { MongooseModule } from "@nestjs/mongoose";

import { AuthModule } from "./auth/auth.module";
import { UsersModule } from "./users/users.module";
import { assertClientReviewConfiguration, clientReviewDatabase, clientReviewEnabled } from "./client-review";
import { assertProductionConfiguration, assertProductionRelease } from './production-configuration';
import { assertHostedTestConfiguration, hostedTestDatabase, hostedTestEnabled } from './hosted-test';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: [".env"],
      validate: (env: Record<string, string>) => {
        if (!env.MONGODB_URI || !env.MONGODB_URI.startsWith("mongodb"))
          throw new Error("MONGODB_URI is required");
        if (!env.JWT_SECRET || env.JWT_SECRET.length < 32)
          throw new Error("JWT_SECRET must have at least 32 characters");
        if (env.GUEST_ORDER_SECRET && env.GUEST_ORDER_SECRET.length < 32)
          throw new Error("GUEST_ORDER_SECRET must have at least 32 characters");
        assertClientReviewConfiguration(env);
        assertProductionConfiguration(env);
        assertProductionRelease(env);
        assertHostedTestConfiguration(env);
        return env;
      },
    }),
    MongooseModule.forRootAsync({
      useFactory: () => {
        const uri = process.env.MONGODB_URI;
        if (!uri || !/^mongodb(\+srv)?:\/\//.test(uri)) {
          throw new Error(
            "Configure MONGODB_URI with a MongoDB Atlas connection in the untracked backend environment.",
          );
        }
        return { uri, dbName: clientReviewEnabled() ? clientReviewDatabase : hostedTestEnabled() ? hostedTestDatabase : process.env.NODE_ENV==='production'?'shenerio_production':'shenario', serverSelectionTimeoutMS: 10000 };
      },
    }),
    // Future feature modules will be added here
    AuthModule,
    CommerceModule,
    UsersModule,
  ],
  controllers: [HealthController, SupportController, SupportTicketsController],
  providers: [{ provide: APP_INTERCEPTOR, useClass: TelemetryInterceptor }],
})
export class AppModule {}
