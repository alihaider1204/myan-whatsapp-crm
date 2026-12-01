import { Controller, Get, Post, Delete, Body, Param } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import { WhatsappService } from './whatsapp.service'
import { QrSessionService } from './qr-session.service'
import { ConnectWhatsappAccountDto, StartQrPairingDto } from './dto/whatsapp.dto'
import { Roles } from '../../common/decorators/roles.decorator'
import { OrgId } from '../../common/decorators/org-id.decorator'

@ApiTags('WhatsApp')
@ApiBearerAuth()
@Controller('whatsapp')
export class WhatsappController {
  constructor(private whatsapp: WhatsappService, private qrSessions: QrSessionService) {}

  @Get('accounts')
  getAccounts(@OrgId() orgId: string) {
    return this.whatsapp.getAccounts(orgId)
  }

  @Get('setup-info')
  @Roles('ADMIN')
  setupInfo() {
    return this.whatsapp.getSetupInfo()
  }

  @Post('accounts')
  @Roles('ADMIN')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  connectAccount(@OrgId() orgId: string, @Body() body: ConnectWhatsappAccountDto) {
    return this.whatsapp.connectAccount(orgId, body)
  }

  @Post('accounts/:id/refresh')
  @Roles('ADMIN')
  refreshAccount(@OrgId() orgId: string, @Param('id') id: string) {
    return this.whatsapp.refreshAccount(orgId, id)
  }

  @Delete('accounts/:id')
  @Roles('ADMIN')
  disconnectAccount(@OrgId() orgId: string, @Param('id') id: string) {
    return this.whatsapp.disconnectAccount(orgId, id)
  }

  @Post('qr/start')
  @Roles('ADMIN')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  startQrPairing(@OrgId() orgId: string, @Body() body: StartQrPairingDto) {
    return this.qrSessions.startPairing(orgId, body?.displayName)
  }

  @Get('qr/status')
  @Roles('ADMIN')
  getQrStatus(@OrgId() orgId: string) {
    return this.qrSessions.getStatus(orgId)
  }

  @Post('qr/disconnect')
  @Roles('ADMIN')
  disconnectQr(@OrgId() orgId: string) {
    return this.qrSessions.disconnect(orgId)
  }
}
