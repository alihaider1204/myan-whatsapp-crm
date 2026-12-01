import { Controller, Get, Post, Delete, Body, Param, NotFoundException } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { ConfigService } from '@nestjs/config'
import { MailboxService } from './mailbox.service'
import { ConnectMailboxDto, SimulateInboundEmailDto } from './dto/mailbox.dto'
import { Roles } from '../../common/decorators/roles.decorator'
import { OrgId } from '../../common/decorators/org-id.decorator'

@ApiTags('Mailbox')
@ApiBearerAuth()
@Controller('mailbox')
export class MailboxController {
  constructor(private mailbox: MailboxService, private config: ConfigService) {}

  @Get()
  @Roles('MANAGER')
  listMailboxes(@OrgId() orgId: string) {
    return this.mailbox.listMailboxes(orgId)
  }

  @Post()
  @Roles('ADMIN')
  connectMailbox(@OrgId() orgId: string, @Body() dto: ConnectMailboxDto) {
    return this.mailbox.connectMailbox(orgId, dto)
  }

  @Delete(':id')
  @Roles('ADMIN')
  deleteMailbox(@OrgId() orgId: string, @Param('id') id: string) {
    return this.mailbox.deleteMailbox(orgId, id)
  }

  @Post(':id/sync')
  @Roles('MANAGER')
  syncMailbox(@OrgId() orgId: string, @Param('id') id: string) {
    return this.mailbox.syncMailbox(orgId, id)
  }

  @Post('simulate-inbound')
  @Roles('ADMIN')
  simulateInbound(@OrgId() orgId: string, @Body() dto: SimulateInboundEmailDto) {
    const allowed = this.config.get('NODE_ENV') !== 'production' || this.config.get('ALLOW_DEV_SIMULATE') === 'true'
    if (!allowed) throw new NotFoundException()
    return this.mailbox.simulateInbound(orgId, dto)
  }
}
