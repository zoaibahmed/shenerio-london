import { OtpService } from "./otp.service";
import { VerificationMailService } from "./verification-mail.service";
import { StaffInvitations } from './staff-invitations.service';
import { Global, Module } from "@nestjs/common";
import { UsersModule } from "../users/users.module";
import { AuthService } from "./auth.service";
import { SessionsService } from "./sessions.service";
import { JwtAuthGuard } from "./jwt-auth.guard";
import { AuthController } from "./auth.controller";
import { RecoveryController } from "./recovery.controller";
import { PasswordRecoveryService } from "./password-recovery.service";
import { StaffController } from "./staff.controller";
import { OwnerConfirmation } from "./owner-confirmation.service";
@Global()
@Module({
  imports: [UsersModule],
  providers: [AuthService, SessionsService, JwtAuthGuard, OtpService, VerificationMailService, PasswordRecoveryService, OwnerConfirmation, StaffInvitations],
  controllers: [AuthController, RecoveryController, StaffController],
  exports: [AuthService, SessionsService, JwtAuthGuard, UsersModule, OtpService, OwnerConfirmation, VerificationMailService],
})
export class AuthModule {}
