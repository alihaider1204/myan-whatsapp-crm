import { Module } from '@nestjs/common'
import { OrgsController } from './orgs.controller'
import { OrgsService } from './orgs.service'
import { GatewayModule } from '../../gateway/gateway.module'

@Module({
  imports: [GatewayModule],
  controllers: [OrgsController],
  providers: [OrgsService],
  exports: [OrgsService],
})
export class OrgsModule {}
