import { Controller, Get, Post, Delete, Patch, Body, Param, ParseUUIDPipe } from '@nestjs/common'
import { ApiTags, ApiBearerAuth } from '@nestjs/swagger'
import { ApiKeysService } from './api-keys.service'
import { Roles } from '../../common/decorators/roles.decorator'
import { OrgId } from '../../common/decorators/org-id.decorator'

@ApiTags('API Keys')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('api-keys')
export class ApiKeysController {
  constructor(private keys: ApiKeysService) {}
  @Get() list(@OrgId() orgId: string) { return this.keys.list(orgId) }
  @Post() create(@OrgId() orgId: string, @Body() b: any) { return this.keys.create(orgId, b?.name, b?.expiresAt) }
  @Patch(':id/revoke') revoke(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.keys.revoke(orgId, id) }
  @Delete(':id') delete(@OrgId() orgId: string, @Param('id', ParseUUIDPipe) id: string) { return this.keys.delete(orgId, id) }
}
