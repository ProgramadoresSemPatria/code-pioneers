import { Module } from '@nestjs/common';
import { SessionModule } from './common/auth/session.module';
import { ThrottleModule } from './common/throttle.module';
import { PrismaModule } from './prisma/prisma.module';
import { ContentModule } from './content/content.module';
import { HealthController } from './health/health.controller';
import { AuthModule } from './auth/auth.module';
import { TrailsModule } from './trails/trails.module';
import { EnrollmentsModule } from './enrollments/enrollments.module';
import { LessonsModule } from './lessons/lessons.module';
import { AssessmentsModule } from './assessments/assessments.module';
import { FinalizeModule } from './finalize/finalize.module';
import { IntegrityModule } from './integrity/integrity.module';
import { VerifyModule } from './verify/verify.module';
import { CertificatesModule } from './certificates/certificates.module';
import { AdminModule } from './admin/admin.module';
import { CspReportModule } from './csp-report/csp-report.module';

@Module({
  imports: [
    PrismaModule,
    SessionModule,
    ThrottleModule,
    ContentModule,
    AuthModule,
    TrailsModule,
    EnrollmentsModule,
    LessonsModule,
    AssessmentsModule,
    FinalizeModule,
    IntegrityModule,
    VerifyModule,
    CertificatesModule,
    AdminModule,
    CspReportModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
