import { Controller, Headers, HttpCode, Param, Post, RawBodyRequest, Redirect, Req } from '@nestjs/common';
import type { Request } from 'express';
import { marketCode } from './markets';
import { ProviderPaymentEvents } from './payments.service';
import { Sslcommerz, sslcommerzTest } from './sslcommerz.service';

@Controller('payment-events')
export class PaymentEventsController {
  constructor(private readonly payments: ProviderPaymentEvents, private readonly sslcommerz: Sslcommerz) {}

  @Post('BD/sslcommerz/test')
  @HttpCode(200)
  notifySslcommerz(@Req() request: RawBodyRequest<Request>) {
    return this.payments.accept('BD', sslcommerzTest, request.rawBody);
  }

  @Post('BD/sslcommerz/test/return')
  @Redirect(undefined, 303)
  returnFromSslcommerz() {
    return { url: this.sslcommerz.returnUrl() };
  }

  @Post('GB/stripe/test')
  @HttpCode(200)
  verifyStripe(@Req() request:RawBodyRequest<Request>,@Headers('stripe-signature') signature?:string){
    return this.payments.accept('GB','stripe_test',request.rawBody,signature);
  }

  @Post(':market/:provider')
  @HttpCode(200)
  accept(@Param('market') market: string, @Param('provider') provider: string, @Req() request: RawBodyRequest<Request>, @Headers('x-payment-signature') signature?: string, @Headers('stripe-signature') stripeSignature?:string) {
    return this.payments.accept(marketCode(market), provider, request.rawBody, provider==='stripe'?stripeSignature:signature);
  }
}
