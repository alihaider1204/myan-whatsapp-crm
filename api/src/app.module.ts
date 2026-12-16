import { Module } from '@nestjs/common'
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core'
import { ConfigModule, ConfigService } from '@nestjs/config'
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler'
import { EventEmitterModule } from '@nestjs/event-emitter'
import { ScheduleModule } from '@nestjs/schedule'
import { BullModule } from '@nestjs/bullmq'
import { PrismaModule } from './prisma/prisma.module'
import { EmailModule } from './modules/email/email.module'
import { OutboundWebhookModule } from './modules/webhooks/outbound-webhook.module'
import { AuthModule } from './modules/auth/auth.module'
import { UsersModule } from './modules/users/users.module'
import { OrgsModule } from './modules/orgs/orgs.module'
import { WhatsappModule } from './modules/whatsapp/whatsapp.module'
import { MetaMessagingModule } from './modules/meta-messaging/meta-messaging.module'
import { ConversationsModule } from './modules/conversations/conversations.module'
import { MessagesModule } from './modules/messages/messages.module'
import { ContactsModule } from './modules/contacts/contacts.module'
import { TemplatesModule } from './modules/templates/templates.module'
import { CampaignsModule } from './modules/campaigns/campaigns.module'
import { ChatbotModule } from './modules/chatbot/chatbot.module'
import { CrmModule } from './modules/crm/crm.module'
import { AnalyticsModule } from './modules/analytics/analytics.module'
import { NotificationsModule } from './modules/notifications/notifications.module'
import { BillingModule } from './modules/billing/billing.module'
import { IntegrationsModule } from './modules/integrations/integrations.module'
import { ApiKeysModule } from './modules/api-keys/api-keys.module'
import { MediaModule } from './modules/media/media.module'
import { AiModule } from './modules/ai/ai.module'
import { GatewayModule } from './gateway/gateway.module'
import { HealthModule } from './health/health.module'
import { WebhooksModule } from './modules/webhooks/webhooks.module'
import { LabelsModule } from './modules/labels/labels.module'
import { AssignmentModule } from './modules/assignment/assignment.module'
import { AutomationModule } from './modules/automation/automation.module'
import { SequencesModule } from './modules/sequences/sequences.module'
import { EventsModule } from './modules/events/events.module'
import { OrchestrationModule } from './modules/orchestration/orchestration.module'
import { PublishingModule } from './modules/publishing/publishing.module'
import { QuotationsModule } from './modules/quotations/quotations.module'
import { LeadSheetsModule } from './modules/lead-sheets/lead-sheets.module'
import { MailboxModule } from './modules/mailbox/mailbox.module'
import { HrModule } from './modules/hr/hr.module'
import { RecruitmentModule } from './modules/recruitment/recruitment.module'
import { CommercialInvoicesModule } from './modules/commercial-invoices/commercial-invoices.module'
import { ServiceModule } from './modules/service/service.module'
import { InventoryModule } from './modules/inventory/inventory.module'
import { ProcurementModule } from './modules/procurement/procurement.module'
import { PlatformPowerModule } from './modules/platform-power/platform-power.module'
import { JwtAuthGuard } from './common/guards/jwt-auth.guard'
import { RolesGuard } from './common/guards/roles.guard'
import { SubscriptionGuard } from './common/guards/subscription.guard'
import { AuditInterceptor } from './common/interceptors/audit.interceptor'

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: ['.env', '../.env.local'] }),

    // Default: 120 requests/minute per IP. Sensitive routes override this with @Throttle.
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        throttlers: [{ ttl: 60_000, limit: Number(config.get('THROTTLE_LIMIT', 120)) || 120 }],
        skipIf: () => config.get('NODE_ENV') !== 'production' && config.get('DISABLE_THROTTLE_FOR_QA') === 'true',
      }),
    }),

    EventEmitterModule.forRoot({ wildcard: true }),

    ScheduleModule.forRoot(),

    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const redisUrl = config.get<string>('REDIS_URL')
        if (redisUrl) {
          const parsed = new URL(redisUrl)
          return {
            connection: {
              host: parsed.hostname,
              port: Number(parsed.port || 6379),
              username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
              password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
              tls: parsed.protocol === 'rediss:' || config.get('REDIS_TLS') === 'true' ? {} : undefined,
            },
            defaultJobOptions: {
              removeOnComplete: 1000,
              removeOnFail: 5000,
            },
          }
        }
        return {
          connection: {
            host: config.get('REDIS_HOST', 'localhost'),
            port: Number(config.get('REDIS_PORT', 6379)),
            password: config.get('REDIS_PASSWORD') || undefined,
            tls: config.get('REDIS_TLS') === 'true' ? {} : undefined,
          },
          defaultJobOptions: {
            removeOnComplete: 1000,
            removeOnFail: 5000,
          },
        }
      },
    }),

    PrismaModule,
    OrchestrationModule,
    PublishingModule,
    EmailModule,
    OutboundWebhookModule,
    GatewayModule,
    HealthModule,
    AuthModule,
    UsersModule,
    OrgsModule,
    WhatsappModule,
    MetaMessagingModule,
    WebhooksModule,
    ConversationsModule,
    MessagesModule,
    ContactsModule,
    TemplatesModule,
    CampaignsModule,
    ChatbotModule,
    CrmModule,
    AnalyticsModule,
    NotificationsModule,
    BillingModule,
    IntegrationsModule,
    ApiKeysModule,
    MediaModule,
    AiModule,
    LabelsModule,
    AssignmentModule,
    AutomationModule,
    SequencesModule,
    EventsModule,
    QuotationsModule,
    LeadSheetsModule,
    MailboxModule,
    HrModule,
    RecruitmentModule,
    CommercialInvoicesModule,
    ServiceModule,
    InventoryModule,
    ProcurementModule,
    PlatformPowerModule,
  ],
  providers: [
    // Order matters: rate limit → authenticate → authorise role → check subscription
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: SubscriptionGuard },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
})
export class AppModule {}
