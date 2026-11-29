import { Global, Module } from '@nestjs/common'
import { GatewayModule } from '../../gateway/gateway.module'
import { OrchestrationService } from './orchestration.service'
import { OrchestrationController } from './orchestration.controller'

@Global()
@Module({ imports: [GatewayModule], providers: [OrchestrationService], controllers: [OrchestrationController], exports: [OrchestrationService] })
export class OrchestrationModule {}
