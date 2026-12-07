import { Inject, Injectable } from '@nestjs/common';
import { newId } from '@vop/shared';
import { PrismaService } from '../prisma/prisma.service';
import { EMAIL_PROVIDER, type EmailProvider } from '../providers/contracts';
import { PinoLoggerService } from '../common/logging/logger.service';
import { BrandingService } from '../branding/branding.service';

/**
 * In-app + email notifications. Templated, and deliberately free of sensitive data (no PAN/bank
 * in the body). Email is best-effort via the EmailProvider; a failure never blocks the action.
 */
@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(EMAIL_PROVIDER) private readonly email: EmailProvider,
    private readonly logger: PinoLoggerService,
    private readonly branding: BrandingService,
  ) {}

  async notify(userId: string, type: string, message: string, link?: string): Promise<void> {
    await this.prisma.notification.create({
      data: { id: newId(), userId, type, message, link: link ?? null },
    });
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });
    if (user?.email) {
      try {
        // In the client's brand: logo, colours, sender name and their domain for the link.
        const brand = await this.branding.get();
        await this.email.send({
          from: await this.branding.sender(),
          to: user.email,
          subject: `${brand.appName}: ${message.length > 80 ? `${message.slice(0, 77)}…` : message}`,
          html: await this.branding.emailHtml({ heading: brand.appName, message, link }),
          text: message,
        });
      } catch (err) {
        this.logger.warn(
          `notification email failed: ${(err as Error).message}`,
          'NotificationsService',
        );
      }
    }
  }

  list(userId: string) {
    return this.prisma.notification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }

  async markRead(userId: string, id: string): Promise<{ ok: true }> {
    await this.prisma.notification.updateMany({ where: { id, userId }, data: { read: true } });
    return { ok: true };
  }
}
