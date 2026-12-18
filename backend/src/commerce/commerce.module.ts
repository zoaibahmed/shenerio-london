import { ReturnPolicyController } from './return-policy.controller';
import { BagService } from "./bag.service";
import {EditorialController,PublicEditorialController} from './editorial.controller';
import { OrderManagementService } from "./order-management.service";
import { CheckoutPolicyService } from "./checkout-policy.service";
import { CheckoutSettingsController } from "./checkout-settings.controller";
import { OrderManagementController } from "./order-management.controller";
import { AnalyticsController } from "./analytics.controller";
import { CustomerAssetsController } from "./customer-assets.controller";
import { MongooseModule } from "@nestjs/mongoose";
import { ProductSchema } from "./product.schema";
import { ProviderPaymentEvents, SandboxPaymentAdapter } from "./payments.service";
import { PaymentEventsController } from './payment-events.controller';
import { UploadsController } from "./uploads.controller";
import {
  ManagementController,
  PublishedContentController,
  CustomerSubmissionController,
} from "./management.controller";
import { CheckoutController } from "./checkout.controller";
import { Module } from "@nestjs/common";
import { CommerceController, AdminController } from "./commerce.controller";
import { CommerceService } from "./commerce.service";
import { StoreSettingsController } from './store-settings.controller';
import { StoreSettingsService } from './store-settings.service';
import { ReturnsController } from './returns.controller';
import { OrderNotifications } from './order-notifications.service';
import { CheckoutAccessGuard } from './checkout-access.guard';
import { StorePolicyController } from './store-policy.controller';
import { MarketController } from './market.controller';
import { MarketService } from './market.service';
import { StripeSettings } from './stripe-settings.service';
import { StripeSettingsController } from './stripe-settings.controller';
import { VERIFIED_PAYMENT_PROVIDERS } from './payments.service';
import { FinanceController } from './finance.controller';
import { FinanceService } from './finance.service';
import { Sslcommerz } from './sslcommerz.service';
import { SslcommerzController } from './sslcommerz.controller';
@Module({
  imports: [
    MongooseModule.forFeature([{ name: "Product", schema: ProductSchema }]),
  ],
  controllers: [ReturnPolicyController, 
    EditorialController,
    PublicEditorialController,
    OrderManagementController,
    CheckoutSettingsController,
    AnalyticsController,
    CommerceController,
    AdminController,
    CheckoutController,
    ManagementController,
    PublishedContentController,
    CustomerSubmissionController,
    UploadsController,
    CustomerAssetsController,
    StoreSettingsController,
    ReturnsController,
    StorePolicyController,
    MarketController,
    PaymentEventsController,
    StripeSettingsController,
    SslcommerzController,
    FinanceController,
  ],
  providers: [CommerceService, SandboxPaymentAdapter, ProviderPaymentEvents, BagService, OrderManagementService, CheckoutPolicyService, StoreSettingsService, OrderNotifications, CheckoutAccessGuard, MarketService,
    FinanceService,StripeSettings,Sslcommerz,{provide:VERIFIED_PAYMENT_PROVIDERS,
      useFactory:(stripe:StripeSettings,sslcommerz:Sslcommerz)=>[stripe.provider(),stripe.provider('test'),sslcommerz.testProvider()],
      inject:[StripeSettings,Sslcommerz]}],
})
export class CommerceModule {}
